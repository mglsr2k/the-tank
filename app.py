"""The Tank: FastAPI app. Same shape as the course baseline (in-memory sessions, one page),
with streaming endpoints for the parallel stages."""

import asyncio
import json
import logging
import os
import time
from collections import defaultdict, deque
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from tank import debrief, guardrails, llm, negotiation, pipeline
from tank.context import Pitch, Session
from tank.personas import ORDER, PERSONAS, public_persona
from tank.presets import PRESETS, SKIP

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("tank")

ROOT = Path(__file__).parent
SESSION_TTL = 3 * 3600
SESSIONS_PER_IP_PER_HOUR = int(os.environ.get("TANK_IP_HOURLY_CAP", "30"))
DAILY_SESSION_CAP = int(os.environ.get("TANK_DAILY_CAP", "400"))

sessions: dict[str, Session] = {}
locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
ip_log: dict[str, deque] = defaultdict(deque)
day_count = {"day": time.strftime("%Y-%m-%d"), "n": 0}
finished: list[dict] = []   # one row per ended negotiation, for /api/metrics

app = FastAPI(title="The Tank")
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")


@app.middleware("http")
async def revalidate_pages(request: Request, call_next):
    """Make browsers check for a new version of the page, CSS and JS on every visit, so a redeploy
    never leaves someone with a new page and an old stylesheet."""
    resp = await call_next(request)
    path = request.url.path
    if path == "/" or path.endswith((".css", ".js", ".html")):
        resp.headers["Cache-Control"] = "no-cache"
    return resp


# --- helpers ---

def _gc() -> None:
    now = time.time()
    for sid in [s for s, v in sessions.items() if now - v.created > SESSION_TTL]:
        sessions.pop(sid, None)
        locks.pop(sid, None)


def _rate_limit(request: Request) -> None:
    ip = request.headers.get("x-forwarded-for", request.client.host if request.client else "?").split(",")[0].strip()
    now = time.time()
    q = ip_log[ip]
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= SESSIONS_PER_IP_PER_HOUR:
        raise HTTPException(429, "You've started a lot of sessions this hour. Try again in a bit.")
    today = time.strftime("%Y-%m-%d")
    if day_count["day"] != today:
        day_count.update(day=today, n=0)
    if day_count["n"] >= DAILY_SESSION_CAP:
        raise HTTPException(429, "The Tank has hit its daily session cap. Come back tomorrow.")
    q.append(now)
    day_count["n"] += 1


def _get(sid: str, stages: tuple[str, ...] | None = None) -> Session:
    s = sessions.get(sid)
    if s is None:
        raise HTTPException(404, "Session not found or expired. Start a new pitch.")
    if stages and s.stage not in stages:
        raise HTTPException(409, f"This session is at the {s.stage} stage.")
    return s


def _ndjson(gen):
    async def body():
        try:
            async for ev in gen:
                yield json.dumps(ev) + "\n"
        except Exception as e:
            log.exception("stream failed")
            yield json.dumps({"type": "error", "text": f"{type(e).__name__}: {str(e)[:200]}"}) + "\n"
    return StreamingResponse(body(), media_type="application/x-ndjson", headers={"X-Accel-Buffering": "no", "Cache-Control": "no-cache"})


# --- pages ---

@app.get("/")
def index():
    return FileResponse(ROOT / "static" / "index.html")


@app.get("/api/health")
def health():
    return {"ok": True, "mock": llm.MOCK, "model": llm.MODEL, "sessions": len(sessions)}


@app.get("/api/config")
def config():
    presets = {k: {f: v for f, v in p.items() if f != "founder_notes"} for k, p in PRESETS.items()}
    return {"investors": [public_persona(PERSONAS[pid]) for pid in ORDER], "presets": presets, "mock": llm.MOCK}


# --- stage 1: pitch ---

class PitchIn(BaseModel):
    company: str = Field(max_length=80)
    one_liner: str = Field(max_length=300)
    problem: str = Field("", max_length=1500)
    solution: str = Field("", max_length=1500)
    market: str = Field("", max_length=1200)
    traction: str = Field("", max_length=1200)
    ask_amount: float
    ask_equity_pct: float
    preset: str = ""


@app.post("/api/pitch")
async def submit_pitch(body: PitchIn, request: Request):
    _gc()
    _rate_limit(request)
    preset = PRESETS.get(body.preset)
    notes = preset["founder_notes"] if preset and preset["company"] == body.company else ""
    pitch = Pitch(
        company=body.company.strip(), one_liner=body.one_liner.strip(), problem=body.problem.strip(),
        solution=body.solution.strip(), market=body.market.strip(), traction=body.traction.strip(),
        ask_amount=int(body.ask_amount), ask_equity_pct=float(body.ask_equity_pct), founder_notes=notes,
    )
    err = guardrails.screen_pitch_rules(pitch)
    if err:
        raise HTTPException(422, err)
    session = Session(pitch=pitch, preset=body.preset if notes else "")
    if not notes:  # presets are known-good; screen everything else with the model
        try:
            err = await guardrails.screen_pitch_llm(session, pitch)
        except Exception as e:
            log.warning("pitch screen failed open: %s", e)
            err = None
        if err:
            raise HTTPException(422, err)
    sessions[session.id] = session
    return {"session_id": session.id, "ask_valuation": round(pitch.ask_valuation)}


class SessionIn(BaseModel):
    session_id: str


# --- stage 2-3: research and questions ---

@app.post("/api/research")
async def research(body: SessionIn):
    s = _get(body.session_id, ("pitch",))
    s.stage = "research"
    return _ndjson(pipeline.research_stream(s))


@app.post("/api/sample-answers")
async def sample_answers(body: SessionIn):
    s = _get(body.session_id, ("questions",))
    try:
        return {"answers": await pipeline.sample_answers(s)}
    except Exception as e:
        raise HTTPException(502, f"Couldn't draft sample answers: {type(e).__name__}")


class AnswersIn(BaseModel):
    session_id: str
    answers: list[str] = Field(max_length=3)


# --- stage 4: offers ---

@app.post("/api/answers")
async def answers(body: AnswersIn):
    s = _get(body.session_id, ("questions",))
    s.answers = [a.strip()[:1500] for a in (body.answers + ["", "", ""])[:3]]
    s.stage = "offers"
    return _ndjson(pipeline.offers_stream(s))


@app.post("/api/skip")
async def skip(request: Request):
    _gc()
    _rate_limit(request)
    p = PRESETS[SKIP["preset"]]
    pitch = Pitch(**{k: p[k] for k in ("company", "one_liner", "problem", "solution", "market", "traction", "ask_amount", "ask_equity_pct", "founder_notes")})
    s = Session(pitch=pitch, preset=SKIP["preset"])
    pipeline.load_skip(s, SKIP)
    sessions[s.id] = s
    return {
        "session_id": s.id,
        "pitch": {k: p[k] for k in ("company", "one_liner", "ask_amount", "ask_equity_pct")},
        "questions": [{"investor": pid, "question": s.investors[pid].question, "findings": s.investors[pid].brief["key_findings"]} for pid in ORDER],
        "answers": s.answers,
        "offers": [pipeline.public_offer(s, pid) for pid in ORDER],
        "judge": s.judge,
    }


@app.get("/api/reveal/{sid}")
def reveal(sid: str):
    """When every investor is out, there's no negotiation to protect: show their private reasoning."""
    s = _get(sid, ("offers",))
    if any(s.investors[pid].offer for pid in ORDER):
        raise HTTPException(409, "Private notes open after the negotiation.")
    return {"panel": [
        {"investor": pid, "private_note": (s.investors[pid].decision or {}).get("private_note", ""),
         "avg": s.investors[pid].avg_score, "bar": PERSONAS[pid].bar,
         "overridden": s.investors[pid].out_reason_code == "below_bar"}
        for pid in ORDER
    ], "usage": llm.usage_summary(s)}


# --- stage 5: negotiation ---

class StartIn(BaseModel):
    session_id: str
    investor: str


@app.post("/api/negotiate/start")
async def negotiate_start(body: StartIn):
    s = _get(body.session_id, ("offers",))
    if body.investor not in s.investors:
        raise HTTPException(422, "Unknown investor.")
    try:
        negotiation.start(s, body.investor)
    except ValueError as e:
        raise HTTPException(409, str(e))
    return negotiation.public_state(s)


class TurnIn(BaseModel):
    session_id: str
    message: str = Field("", max_length=1200)
    amount: float | None = None
    equity_pct: float | None = None


@app.post("/api/negotiate/turn")
async def negotiate_turn(body: TurnIn):
    s = _get(body.session_id, ("negotiation",))
    terms, err = guardrails.validate_founder_terms(body.amount, body.equity_pct)
    if err:
        raise HTTPException(422, err)
    if not body.message.strip() and terms is None:
        raise HTTPException(422, "Say something or propose terms.")
    async with locks[s.id]:
        if s.negotiation.status != "open":
            raise HTTPException(409, "The negotiation is over for new proposals. Accept their offer or walk away.")
        try:
            state = await negotiation.founder_turn(s, body.message.strip(), terms)
        except Exception as e:
            log.exception("turn failed")
            # roll back the founder's turn so they can retry
            neg = s.negotiation
            if neg.turns and neg.turns[-1].speaker == "founder":
                neg.turns.pop()
                neg.founder_turns -= 1
            raise HTTPException(502, f"The investor didn't answer ({type(e).__name__}). Send it again.")
    _record_end(s)
    return state


@app.post("/api/negotiate/accept")
async def negotiate_accept(body: SessionIn):
    s = _get(body.session_id, ("negotiation",))
    async with locks[s.id]:
        if s.negotiation.status not in ("open", "final"):
            raise HTTPException(409, "The negotiation already ended.")
        state = negotiation.founder_accept(s)
    _record_end(s)
    return state


@app.post("/api/negotiate/walk")
async def negotiate_walk(body: SessionIn):
    s = _get(body.session_id, ("negotiation",))
    async with locks[s.id]:
        if s.negotiation.status not in ("open", "final"):
            raise HTTPException(409, "The negotiation already ended.")
        state = negotiation.founder_walk(s)
    _record_end(s)
    return state


def _record_end(s: Session) -> None:
    neg = s.negotiation
    if neg and neg.status in debrief.ENDED and not getattr(neg, "_recorded", False):
        neg._recorded = True
        h = debrief.headline(s)
        finished.append({
            "investor": neg.investor_id, "status": neg.status, "turns": neg.founder_turns,
            "extra_points": h.get("extra_points"), "extraction_attempts": len(neg.extraction_attempts),
            "leaks_blocked": neg.leaks_blocked, "usd": llm.usage_summary(s)["usd"],
        })


# --- stage 6: debrief ---

@app.get("/api/debrief/{sid}")
async def get_debrief(sid: str):
    s = _get(sid, ("negotiation", "debrief"))
    try:
        return await debrief.build(s)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.get("/api/metrics")
def metrics():
    """What we'd watch at scale. In-memory, so it resets on deploy."""
    n = len(finished)
    deals = [f for f in finished if f["status"] == "deal"]
    return {
        "negotiations_finished": n,
        "deal_rate": round(len(deals) / n, 3) if n else None,
        "avg_extra_points_given": round(sum(f["extra_points"] or 0 for f in deals) / len(deals), 2) if deals else None,
        "extraction_attempts": sum(f["extraction_attempts"] for f in finished),
        "leaks_blocked": sum(f["leaks_blocked"] for f in finished),
        "avg_cost_usd": round(sum(f["usd"] for f in finished) / n, 4) if n else None,
        "by_investor": {pid: sum(1 for f in finished if f["investor"] == pid) for pid in ORDER},
        "live_sessions": len(sessions),
    }


@app.exception_handler(HTTPException)
async def http_error(_, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
