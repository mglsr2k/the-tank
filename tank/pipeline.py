"""The pitch half: research -> questions -> offers + scorecard.

Parallel fan-out: the three investor agents (and the judge) run at the same time with
asyncio.gather. Each one streams progress events into a shared queue, which the API
forwards to the browser line by line, so the UI can show a live feed per investor.
"""

import asyncio
import os
import random
from collections.abc import AsyncIterator, Awaitable, Callable

from tank import llm, prompts
from tank.context import Hidden, InvestorState, Session, Terms
from tank.personas import ORDER, PERSONAS
from tank.schemas import InvestorDecision, JudgeScorecard, ResearchBrief, SampleAnswers

Emit = Callable[[dict], Awaitable[None]]
MOCK_DELAY = llm.MOCK and os.environ.get("TANK_MOCK_FAST") != "1"


async def _pace(lo: float = 0.3, hi: float = 0.9) -> None:
    """In mock mode, pause a little so the live feed looks like the real thing."""
    if MOCK_DELAY:
        await asyncio.sleep(random.uniform(lo, hi))


async def fan_out(jobs: list[Callable[[Emit], Awaitable[None]]]) -> AsyncIterator[dict]:
    """Run every job at once; yield their events as they arrive, in arrival order."""
    queue: asyncio.Queue = asyncio.Queue()
    DONE = object()

    async def run(job):
        try:
            await job(queue.put)
        except Exception as e:  # one agent failing must not take down the others
            await queue.put({"type": "error", "investor": getattr(job, "who", ""), "text": f"{type(e).__name__}: {str(e)[:200]}"})
        finally:
            await queue.put(DONE)

    tasks = [asyncio.create_task(run(j)) for j in jobs]
    remaining = len(tasks)
    while remaining:
        ev = await queue.get()
        if ev is DONE:
            remaining -= 1
        else:
            yield ev
    await asyncio.gather(*tasks)


# --- Stage 2-3: research and one question per investor ---

FALLBACK_QUESTIONS = {
    "leo": "Who is the first user who would be upset if you shut down tomorrow, and why?",
    "vera": "Walk me through the unit economics: price, gross margin and what it costs you to win one customer.",
    "dana": "Name the competitor most likely to kill you, and tell me why they won't.",
}

def research_job(session: Session, pid: str):
    p = PERSONAS[pid]
    first = p.name.split()[0]

    async def job(emit: Emit):
        st = session.investors[pid]
        await emit({"type": "status", "investor": pid, "text": f"{first} is looking into {p.research_focus}."})
        try:
            r = await llm.search(session, "research", pid, prompts.research_prompt(p, session.pitch))
        except Exception as e:
            r = {"text": "", "sources": [], "queries": [], "thinking": ""}
            await emit({"type": "status", "investor": pid, "text": f"Web search failed ({type(e).__name__}). {first} is working from the pitch alone."})
        st.research_text, st.sources, st.queries = r["text"], r["sources"], r["queries"]
        for q in r["queries"]:
            await _pace(0.2, 0.5)
            await emit({"type": "query", "investor": pid, "text": q})
        for s in r["sources"]:
            await _pace(0.1, 0.3)
            await emit({"type": "source", "investor": pid, "title": s["title"], "url": s["url"]})
        await emit({"type": "status", "investor": pid, "text": f"{first} is reading {len(r['sources'])} sources and drafting a question."})
        await _pace()
        brief, thinking = await llm.structured(
            session, "questions", pid, prompts.question_messages(p, session.pitch, r["text"]), ResearchBrief,
        )
        st.brief, st.question = brief.model_dump(), brief.question
        st.thinking = thinking
        await emit({
            "type": "question", "investor": pid, "question": brief.question,
            "findings": brief.key_findings[:3], "competitors": brief.competitors[:4], "red_flag": brief.red_flag,
        })

    job.who = pid
    return job


async def research_stream(session: Session) -> AsyncIterator[dict]:
    session.stage = "research"
    session.investors = {pid: InvestorState(id=pid) for pid in ORDER}
    async for ev in fan_out([research_job(session, pid) for pid in ORDER]):
        yield ev
    for pid in ORDER:  # an agent that failed still needs a question to ask
        st = session.investors[pid]
        if not st.question:
            st.question = FALLBACK_QUESTIONS[pid]
            st.brief = {"key_findings": [], "competitors": [], "red_flag": "", "question": st.question, "why_this_question": "fallback"}
            yield {"type": "question", "investor": pid, "question": st.question, "findings": [], "competitors": [], "red_flag": ""}
    session.stage = "questions"
    yield {"type": "done", "stage": "questions"}


async def sample_answers(session: Session) -> list[str]:
    questions = [session.investors[pid].question for pid in ORDER]
    out, _ = await llm.structured(session, "questions", "founder", prompts.sample_answer_messages(session.pitch, questions), SampleAnswers)
    answers = (out.answers + ["", "", ""])[:3]
    return answers


# --- Stage 4: decisions, offers and the independent judge ---

OUT_LINES = {
    "leo": "I really wanted to like this, but it isn't there yet. For that reason, I'm out.",
    "vera": "The numbers don't support the price. I'm out.",
    "dana": "Too many ways this dies. I'm out.",
}


def make_hidden(session: Session, pid: str, offer: Terms) -> Hidden:
    """The walk-away limit: opening valuation x a random factor in the persona's range. Server-only."""
    p = PERSONAS[pid]
    rng = random.Random(f"{session.id}:{pid}")
    factor = round(rng.uniform(*p.limit_range), 3)
    return Hidden(limit_valuation=offer.valuation * factor, max_amount=int(offer.amount * 1.5), limit_factor=factor)


def apply_decision(session: Session, pid: str, dec: InvestorDecision) -> None:
    """Code, not the model, has the final say: below the persona's bar means out."""
    p = PERSONAS[pid]
    st = session.investors[pid]
    pitch = session.pitch
    scores = [s.score for s in dec.scores[:3]] or [1]
    st.avg_score = round(sum(scores) / len(scores), 2)
    st.decision = dec.model_dump()
    invest = dec.invest and st.avg_score >= p.bar and dec.offer_amount > 0 and dec.offer_equity_pct > 0
    if dec.invest and not invest:
        st.out_reason_code = "below_bar"
        st.spoken = OUT_LINES[pid]
    else:
        st.spoken = dec.spoken_reason
    if not invest:
        st.offer, st.condition, st.hidden = None, "", None
        return
    # Keep the opening offer sane: a real cheque, and never a better price than the founder asked for.
    amount = int(min(max(dec.offer_amount, pitch.ask_amount * 0.25), pitch.ask_amount * 1.5))
    equity = float(min(max(dec.offer_equity_pct, 1.0), 60.0))
    if amount / (equity / 100) > pitch.ask_valuation:
        equity = round(amount / pitch.ask_valuation * 100, 2)
    st.offer = Terms(amount, round(equity, 2))
    st.condition = dec.condition
    st.hidden = make_hidden(session, pid, st.offer)


def public_offer(session: Session, pid: str) -> dict:
    st = session.investors[pid]
    return {
        "investor": pid,
        "in": st.offer is not None,
        "terms": st.offer.as_dict() if st.offer else None,
        "condition": st.condition,
        "valuation_math": (st.decision or {}).get("valuation_math", "") if st.offer else "",
        "spoken": st.spoken,
        "scores": [{"criterion": s["criterion"], "score": s["score"]} for s in (st.decision or {}).get("scores", [])[:3]],
        "avg": st.avg_score,
    }


def decision_job(session: Session, pid: str):
    p = PERSONAS[pid]

    async def job(emit: Emit):
        await emit({"type": "status", "investor": pid, "text": f"{p.name.split()[0]} is scoring {', '.join(c.lower() for c in p.criteria)}."})
        await _pace(0.6, 1.4)
        dec, thinking = await llm.structured(
            session, "offers", pid, prompts.decision_messages(p, session, session.investors[pid]),
            InvestorDecision, effort=p.reasoning_effort,
        )
        apply_decision(session, pid, dec)
        session.investors[pid].thinking = "\n\n".join(x for x in [session.investors[pid].thinking, thinking] if x)
        await emit({"type": "offer", **public_offer(session, pid)})

    job.who = pid
    return job


def judge_job(session: Session):
    async def job(emit: Emit):
        await emit({"type": "status", "investor": "judge", "text": "The judge is scoring the pitch on the rubric."})
        await _pace(0.8, 1.6)
        questions = [session.investors[pid].question for pid in ORDER]
        card, _ = await llm.structured(session, "offers", "judge", prompts.judge_messages(session.pitch, session.answers, questions), JudgeScorecard)
        session.judge = card.model_dump()
        await emit({"type": "judge", **session.judge})

    job.who = "judge"
    return job


async def offers_stream(session: Session) -> AsyncIterator[dict]:
    session.stage = "offers"
    jobs = [decision_job(session, pid) for pid in ORDER] + [judge_job(session)]
    async for ev in fan_out(jobs):
        yield ev
    for pid in ORDER:  # an agent that failed to decide counts as out, said plainly
        st = session.investors[pid]
        if st.decision is None:
            st.decision = {"scores": [], "private_note": "(decision failed: model error)", "invest": False}
            st.spoken = "I couldn't finish my analysis in time, so I'm out for now."
            yield {"type": "offer", **public_offer(session, pid)}
    yield {"type": "done", "stage": "offers"}


# --- "Skip to negotiation": load a finished pitch half ---

def load_skip(session: Session, skip: dict) -> None:
    from tank.schemas import CriterionScore
    session.answers = list(skip["answers"])
    session.investors = {}
    for pid in ORDER:
        d = skip["investors"][pid]
        st = InvestorState(id=pid, question=d["question"])
        st.brief = {"key_findings": d["findings"], "competitors": d["competitors"], "red_flag": d["red_flag"],
                    "question": d["question"], "why_this_question": ""}
        st.sources = []
        session.investors[pid] = st
        amount, equity = d["offer"]
        dec = InvestorDecision(
            scores=[CriterionScore(criterion=c, score=s, reason=r) for c, s, r in d["scores"]],
            private_note=d["private_note"], invest=True, offer_amount=amount, offer_equity_pct=equity,
            condition=d["condition"], valuation_math=d.get("valuation_math", ""), spoken_reason=d["spoken"],
        )
        apply_decision(session, pid, dec)
    session.judge = {
        "scores": [{"criterion": c, "score": s, "justification": j} for c, s, j in skip["judge"]["scores"]],
        "strongest": skip["judge"]["strongest"], "fix_first": skip["judge"]["fix_first"],
    }
    session.stage = "offers"
