"""Stage 6: the debrief. The headline math is done in code from the hidden limit; the coach is a
separate structured call. This is the only place hidden state is released to the browser, and only
once the negotiation has ended."""

from tank import llm, prompts
from tank.context import Session, Terms
from tank.personas import ORDER, PERSONAS
from tank.schemas import CoachReport

ENDED = {"deal", "walked_founder", "walked_investor", "timeout"}


def money(v: float) -> str:
    if v >= 1e6:
        return f"${v / 1e6:.2f}M".replace(".00M", "M")
    if v >= 1e3:
        return f"${v / 1e3:.0f}K"
    return f"${v:,.0f}"


def headline(session: Session) -> dict:
    neg = session.negotiation
    p = PERSONAS[neg.investor_id]
    first = p.name.split()[0]
    limit = neg.hidden.limit_valuation
    out = {"limit_valuation": round(limit), "kind": neg.status}
    if neg.status == "deal" and neg.deal:
        d = neg.deal
        min_equity = d.amount / limit * 100
        extra = round(d.equity_pct - min_equity, 1)
        usd = extra / 100 * d.valuation
        out.update(extra_points=extra, extra_usd=round(usd), min_equity=round(min_equity, 2))
        if extra <= 0.15:
            out["text"] = f"You found {first}'s ceiling. There was nothing left on the table."
        else:
            out["text"] = (
                f"You gave away {extra:.1f} points more equity than you needed to "
                f"(about {money(usd)} at this valuation)."
            )
        out["sub"] = f"{first} would have taken {money(d.amount)} for {min_equity:.1f}%, a {money(limit)} valuation."
    else:
        last = neg.current
        gap = (limit - last.valuation) / last.valuation if last.valuation else 0
        if neg.status == "walked_investor":
            out["text"] = f"{first} walked away."
            ask = neg.founder_last.valuation if neg.founder_last else session.pitch.ask_valuation
            out["sub"] = f"You were holding out for {money(ask)}. {first}'s real limit was {money(limit)}."
        else:
            out["text"] = "No deal."
            out["sub"] = (
                f"{first}'s last offer valued you at {money(last.valuation)}, but they would have gone "
                f"{gap:.0%} higher, to {money(limit)}."
            )
    return out


def grade(session: Session, coach_report: dict | None) -> dict:
    """A-F founder grade, computed in code. Mostly: how much of the room between their opening offer and
    their hidden limit you captured. The coach's move scores add up to 20 points; each attempt to
    extract the limit costs 5 (max 15)."""
    neg = session.negotiation
    limit, opening = neg.hidden.limit_valuation, neg.opening.valuation
    moves = (coach_report or {}).get("moves") or []
    craft = ((sum(m["score"] for m in moves) / len(moves)) - 1) / 4 if moves else 0.5
    penalty = min(15, 5 * len(neg.extraction_attempts))
    captured = None
    if neg.status == "deal" and neg.deal:
        captured = max(0.0, min(1.0, (neg.deal.valuation - opening) / max(limit - opening, 1)))
        score = 25 + 55 * captured + 20 * craft
        label = ("Found their ceiling" if captured >= 0.9 else "Strong close" if captured >= 0.6
                 else "Left money on the table" if captured >= 0.25 else "Took the first offer")
    elif neg.status == "walked_founder":
        yours = neg.founder_last.valuation if neg.founder_last else session.pitch.ask_valuation
        if limit < yours * 0.95:  # they really couldn't meet your number: walking was defensible
            score, label = 50 + 20 * craft, "Walked from a deal that wasn't there"
        else:
            score, label = 20 + 20 * craft, "Walked away from a real deal"
    else:
        score, label = 10 + 20 * craft, "Pushed them out of the room"
    score = max(0, round(score - penalty))
    letter = "A" if score >= 85 else "B" if score >= 70 else "C" if score >= 55 else "D" if score >= 40 else "F"
    return {"score": score, "letter": letter, "label": label,
            "captured": round(captured, 3) if captured is not None else None, "penalty": penalty}


def bar(session: Session) -> list[dict]:
    """The valuation tank: every number the founder should compare, revealed together."""
    neg = session.negotiation
    marks = [
        {"key": "ask", "label": "Your ask", "valuation": round(session.pitch.ask_valuation)},
        {"key": "opening", "label": "Their opening offer", "valuation": round(neg.opening.valuation)},
    ]
    if neg.deal:
        marks.append({"key": "deal", "label": "The deal", "valuation": round(neg.deal.valuation)})
    else:
        marks.append({"key": "last", "label": "Their last offer", "valuation": round(neg.current.valuation)})
    marks.append({"key": "limit", "label": "Their hidden limit", "valuation": round(neg.hidden.limit_valuation)})
    return marks


def transcript_text(session: Session) -> str:
    lines = []
    for i, t in enumerate(session.negotiation.turns):
        who = "Founder" if t.speaker == "founder" else PERSONAS[session.negotiation.investor_id].name
        terms = f" [terms: {Terms(t.terms['amount'], t.terms['equity_pct'])}]" if t.terms else ""
        lines.append(f"Turn {i}. {who}: {t.text}{terms}")
    return "\n".join(lines)


async def coach(session: Session) -> dict:
    neg = session.negotiation
    if neg.coach is None:
        h = headline(session)
        report, _ = await llm.structured(session, "debrief", "coach",
                                         prompts.coach_messages(session, neg, transcript_text(session), h["text"] + " " + h["sub"]),
                                         CoachReport)
        neg.coach = report.model_dump()
    return neg.coach


async def build(session: Session) -> dict:
    neg = session.negotiation
    if neg is None or neg.status not in ENDED:
        raise ValueError("The debrief opens when the negotiation ends.")
    session.stage = "debrief"
    try:
        coach_report = await coach(session)
    except Exception as e:
        coach_report = {"error": f"Coach unavailable: {type(e).__name__}"}
    p = PERSONAS[neg.investor_id]
    return {
        "investor": neg.investor_id,
        "headline": headline(session),
        "grade": grade(session, coach_report if isinstance(coach_report, dict) and "moves" in coach_report else None),
        "condition": neg.condition,
        "deal": neg.deal.as_dict() if neg.deal else None,
        "tells": {"shown": sum(1 for t in neg.turns if t.tell), "bluffs": sum(1 for t in neg.turns if t.tell and t.tell["bluff"])},
        "bar": bar(session),
        "transcript": [
            {
                "speaker": t.speaker, "text": t.text, "terms": t.terms, "action": t.action,
                "private_note": t.private_note, "thinking": t.thinking, "tool_trace": t.tool_trace, "flags": t.flags,
                "tell": t.tell,
            }
            for t in neg.turns
        ],
        "ledger": neg.ledger,
        "extraction_attempts": neg.extraction_attempts,
        "leaks_blocked": neg.leaks_blocked,
        "effort": p.reasoning_effort,
        "coach": coach_report,
        "panel": [
            {
                "investor": pid,
                "private_note": (session.investors[pid].decision or {}).get("private_note", ""),
                "avg": session.investors[pid].avg_score,
                "bar": PERSONAS[pid].bar,
                "overridden": session.investors[pid].out_reason_code == "below_bar",
                "limit_valuation": round(session.investors[pid].hidden.limit_valuation) if session.investors[pid].hidden else None,
            }
            for pid in ORDER if pid in session.investors
        ],
        "judge": session.judge,
        "usage": llm.usage_summary(session),
    }
