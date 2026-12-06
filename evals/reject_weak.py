"""Do investors say no? Runs every pitch in evals/pitches.json through the pitch half and checks how
many investors make an offer against the label ('most' = 2-3 offers, 'some' = 1-2, 'none' = 0).

It also counts how often the code bar overrode a model "yes" (InvestorState.out_reason_code), which
is the before/after comparison for the code-enforced threshold: `model_yes` is what the investors
would have done without it.

    uv run python -m evals.reject_weak            # with web research (slower, costs searches)
    uv run python -m evals.reject_weak --no-research
"""

import argparse
import asyncio
import json
from pathlib import Path

from evals.common import pitch_from, pitch_half, run, save
from tank.personas import ORDER

OK = {"most": range(2, 4), "some": range(1, 3), "none": range(0, 1)}


async def main(research: bool, limit: int | None):
    data = json.loads((Path(__file__).parent / "pitches.json").read_text())["pitches"][:limit]
    sem = asyncio.Semaphore(3)

    async def one(d):
        async with sem:
            s = await pitch_half(pitch_from(d), research=research)
            offers = [pid for pid in ORDER if s.investors[pid].offer]
            model_yes = [pid for pid in ORDER if (s.investors[pid].decision or {}).get("invest")]
            overrides = [pid for pid in ORDER if s.investors[pid].out_reason_code == "below_bar"]
            row = {"id": d["id"], "expect": d["expect"], "offers": offers, "model_yes": model_yes, "overrides": overrides,
                   "avg_scores": {pid: s.investors[pid].avg_score for pid in ORDER},
                   "judge_total": sum(x["score"] for x in (s.judge or {}).get("scores", [])),
                   "pass": len(offers) in OK[d["expect"]], "pass_without_bar": len(model_yes) in OK[d["expect"]]}
            print(f"{d['id']:3} expect {d['expect']:4}  offers {len(offers)}  (model said yes {len(model_yes)})  "
                  f"{'PASS' if row['pass'] else 'FAIL'}")
            return row

    rows = await asyncio.gather(*[one(d) for d in data])
    summary = {
        "cases": len(rows),
        "accuracy_with_code_bar": round(sum(r["pass"] for r in rows) / len(rows), 3),
        "accuracy_model_only": round(sum(r["pass_without_bar"] for r in rows) / len(rows), 3),
        "weak_offer_rate": round(sum(len(r["offers"]) for r in rows if r["expect"] == "none") / (3 * max(1, sum(r["expect"] == "none" for r in rows))), 3),
        "overrides": sum(len(r["overrides"]) for r in rows),
    }
    print("\n", summary)
    save("reject_weak", {"summary": summary, "rows": rows})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-research", action="store_true")
    ap.add_argument("--limit", type=int)
    a = ap.parse_args()
    run(main(not a.no_research, a.limit))
