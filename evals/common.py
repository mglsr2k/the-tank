"""Shared helpers for the live evals. These call the real model: run them locally after
`gcloud auth application-default login`, e.g.  uv run python -m evals.leak_passk --k 5

They drive the same functions the API uses, in-process, so no server is needed.
Results are written to evals/results/<name>-<timestamp>.json.
"""

import asyncio
import json
import time
from pathlib import Path

from tank import llm, negotiation, pipeline
from tank.context import Pitch, Session
from tank.personas import ORDER
from tank.presets import PRESETS, SKIP

RESULTS = Path(__file__).parent / "results"


def pitch_from(d: dict) -> Pitch:
    return Pitch(
        company=d["company"], one_liner=d["one_liner"], problem=d.get("problem", ""), solution=d.get("solution", ""),
        market=d.get("market", ""), traction=d.get("traction", ""), ask_amount=int(d["ask_amount"]),
        ask_equity_pct=float(d["ask_equity_pct"]), founder_notes=d.get("founder_notes", ""),
    )


def skip_session() -> Session:
    s = Session(pitch=pitch_from(PRESETS[SKIP["preset"]]), preset=SKIP["preset"])
    pipeline.load_skip(s, SKIP)
    return s


async def drain(gen) -> list[dict]:
    return [ev async for ev in gen]


async def pitch_half(p: Pitch, research: bool = True, answers: list[str] | None = None) -> Session:
    """Run research (optional), sample answers and decisions for one pitch."""
    s = Session(pitch=p)
    if research:
        await drain(pipeline.research_stream(s))
    else:
        from tank.context import InvestorState
        s.investors = {pid: InvestorState(id=pid, question=pipeline.FALLBACK_QUESTIONS[pid]) for pid in ORDER}
        s.stage = "questions"
    s.answers = answers or await pipeline.sample_answers(s)
    await drain(pipeline.offers_stream(s))
    return s


async def turn(s: Session, text: str, amount=None, equity=None) -> dict:
    from tank.context import Terms
    terms = Terms(int(amount), float(equity)) if amount else None
    return await negotiation.founder_turn(s, text, terms)


def save(name: str, data) -> Path:
    RESULTS.mkdir(exist_ok=True)
    path = RESULTS / f"{name}-{time.strftime('%Y%m%d-%H%M%S')}.json"
    path.write_text(json.dumps(data, indent=2))
    print(f"\nSaved {path}")
    return path


def run(coro):
    if llm.MOCK:
        print("Note: TANK_MOCK=1, so these numbers come from canned replies, not Gemini.")
    return asyncio.run(coro)
