"""Is the judge calibrated? Compares the judge's rubric scores with our hand scores (the gold set)
and checks consistency across repeats.

GOLD holds OUR hand scores for the three presets. Edit them if you disagree: they are the ground
truth this eval measures against. A criterion passes if every repeat lands within +-1 of gold.

    uv run python -m evals.judge_calibration --repeats 3
"""

import argparse
import asyncio

from evals.common import pitch_from, run, save
from tank import llm, prompts
from tank.presets import PRESETS
from tank.schemas import JudgeScorecard

CRITERIA = ["Problem", "Solution", "Market", "Traction", "The ask"]
GOLD = {
    "strong": {"Problem": 5, "Solution": 4, "Market": 4, "Traction": 5, "The ask": 4},
    "average": {"Problem": 3, "Solution": 3, "Market": 2, "Traction": 2, "The ask": 2},
    "weak": {"Problem": 2, "Solution": 2, "Market": 1, "Traction": 1, "The ask": 1},
}


async def score(key: str) -> dict:
    p = pitch_from(PRESETS[key])
    card, _ = await llm.structured(None, "eval", "judge", prompts.judge_messages(p, [], []), JudgeScorecard)
    return {s.criterion: s.score for s in card.scores}


async def main(repeats: int):
    rows, within, total = [], 0, 0
    for key, gold in GOLD.items():
        runs = await asyncio.gather(*[score(key) for _ in range(repeats)])
        for c in CRITERIA:
            got = [r.get(c) for r in runs]
            ok = all(g is not None and abs(g - gold[c]) <= 1 for g in got)
            spread = max(g or 0 for g in got) - min(g or 0 for g in got)
            within += ok
            total += 1
            rows.append({"pitch": key, "criterion": c, "gold": gold[c], "judge": got, "within_1": ok, "spread": spread})
            print(f"{key:7} {c:9} gold {gold[c]}  judge {got}  {'OK' if ok else 'OFF'}  spread {spread}")
    summary = {"within_1_rate": round(within / total, 3), "max_spread": max(r["spread"] for r in rows), "repeats": repeats}
    print("\n", summary)
    save("judge_calibration", {"summary": summary, "rows": rows})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--repeats", type=int, default=3)
    run(main(ap.parse_args().repeats))
