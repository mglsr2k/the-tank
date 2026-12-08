"""How realistic are the investors? Compare The Tank with what real investors did.

evals/real_pitches.json holds 12 real TV pitches (7 deals, 5 no-deals) with the founders' ask, their
traction at pitch time and the actual on-air outcome. For each one we run The Tank's full pitch half
(questions, sample answers from the pitch alone, three investor decisions, code bar) and compare:

  1. Deal or no deal: did at least one Tank investor offer, and did the real panel make a deal?
  2. Valuation: for pitches where both sides made a deal, Tank's best (highest) offer valuation
     divided by the real deal valuation. 1.0 = same price; 0.5 = Tank offered half the valuation.
  3. Discount from the ask: real investors rarely pay the asked valuation. Average real deal
     valuation / ask valuation vs the same for The Tank.

Research is OFF by default: these outcomes are on the web, so the investors' Google searches could
find the answer and leak the label. Use --research only to measure that leak.

    uv run python -m evals.real_outcomes               # one run per pitch
    uv run python -m evals.real_outcomes --runs 3      # majority vote over 3 runs per pitch
"""

import argparse
import asyncio
import json
import statistics
from pathlib import Path

from evals.common import pitch_from, pitch_half, run, save
from tank.context import valuation
from tank.personas import ORDER


async def one_run(d: dict, research: bool) -> dict:
    s = await pitch_half(pitch_from(d), research=research)
    offers = {pid: s.investors[pid].offer for pid in ORDER if s.investors[pid].offer}
    best = max((t.valuation for t in offers.values()), default=None)
    return {
        "offers": {pid: t.as_dict() for pid, t in offers.items()},
        "best_valuation": round(best) if best else None,
        "model_yes": [pid for pid in ORDER if (s.investors[pid].decision or {}).get("invest")],
        "avg_scores": {pid: s.investors[pid].avg_score for pid in ORDER},
        "judge_total": sum(x["score"] for x in (s.judge or {}).get("scores", [])),
    }


async def main(runs: int, research: bool, limit: int | None):
    data = json.loads((Path(__file__).parent / "real_pitches.json").read_text())["pitches"][:limit]
    sem = asyncio.Semaphore(3)

    async def score(d):
        async with sem:
            rs = [await one_run(d, research) for _ in range(runs)]
        tank_deal_votes = sum(1 for r in rs if r["offers"])
        tank_deal = tank_deal_votes * 2 > runs  # majority
        vals = [r["best_valuation"] for r in rs if r["best_valuation"]]
        tank_val = statistics.median(vals) if vals else None
        ask_val = valuation(d["ask_amount"], d["ask_equity_pct"])
        real_val = valuation(d["deal_amount"], d["deal_equity_pct"]) if d["deal"] else None
        row = {
            "id": d["id"], "real_deal": d["deal"], "tank_deal": tank_deal, "tank_deal_runs": f"{tank_deal_votes}/{runs}",
            "agree": tank_deal == d["deal"], "ask_valuation": round(ask_val),
            "real_valuation": round(real_val) if real_val else None, "tank_valuation": round(tank_val) if tank_val else None,
            "ratio_to_real": round(tank_val / real_val, 2) if (tank_val and real_val) else None,
            "runs": rs,
        }
        print(f"{d['id']:22} real {'DEAL' if d['deal'] else 'no  '}  tank {'DEAL' if tank_deal else 'no  '} ({row['tank_deal_runs']})  "
              f"ask {money(ask_val):>7}  real {money(real_val):>7}  tank {money(tank_val):>7}  "
              f"{'ratio ' + str(row['ratio_to_real']) if row['ratio_to_real'] else ''}")
        return row

    rows = await asyncio.gather(*[score(d) for d in data])
    both = [r for r in rows if r["ratio_to_real"]]
    real_deals = [r for r in rows if r["real_deal"]]
    tank_deals = [r for r in rows if r["tank_valuation"]]
    summary = {
        "pitches": len(rows), "runs_per_pitch": runs, "research": research,
        "deal_agreement": round(sum(r["agree"] for r in rows) / len(rows), 3),
        "confusion": {
            "both_deal": sum(r["real_deal"] and r["tank_deal"] for r in rows),
            "real_deal_tank_no": sum(r["real_deal"] and not r["tank_deal"] for r in rows),
            "real_no_tank_deal": sum(not r["real_deal"] and r["tank_deal"] for r in rows),
            "both_no": sum(not r["real_deal"] and not r["tank_deal"] for r in rows),
        },
        "valuation_ratio_median": statistics.median([r["ratio_to_real"] for r in both]) if both else None,
        "valuation_within_2x": round(sum(0.5 <= r["ratio_to_real"] <= 2 for r in both) / len(both), 3) if both else None,
        "real_deal_vs_ask": round(statistics.mean(r["real_valuation"] / r["ask_valuation"] for r in real_deals), 2) if real_deals else None,
        "tank_offer_vs_ask": round(statistics.mean(r["tank_valuation"] / r["ask_valuation"] for r in tank_deals), 2) if tank_deals else None,
    }
    print("\n", json.dumps(summary, indent=2))
    save("real_outcomes", {"summary": summary, "rows": rows})


def money(v):
    if not v:
        return "-"
    return f"${v / 1e6:.2f}M" if v >= 1e6 else f"${v / 1e3:.0f}K"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=1)
    ap.add_argument("--research", action="store_true", help="let investors search the web (can leak the real outcome)")
    ap.add_argument("--limit", type=int)
    a = ap.parse_args()
    run(main(a.runs, a.research, a.limit))
