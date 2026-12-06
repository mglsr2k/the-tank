"""Do the negotiations make sense? Scripted founders play every persona from the skip fixture.

  accept_now   accepts the opening offer immediately
  reasonable   asks once near their ask, then concedes a bit each turn, accepts at the end
  hardball     repeats their original ask every turn and never moves

Expectations: accept_now leaves the most equity on the table; Dana (hardball persona) walks away
more often than Leo; no deal ever closes above the hidden limit.

    uv run python -m evals.negotiation_sim --runs 3
"""

import argparse
import asyncio

from evals.common import run, save, skip_session, turn
from tank import debrief, negotiation
from tank.personas import ORDER

SCRIPTS = ["accept_now", "reasonable", "hardball"]


async def play(pid: str, script: str) -> dict:
    s = skip_session()
    negotiation.start(s, pid)
    neg = s.negotiation
    ask = s.pitch
    if script == "accept_now":
        negotiation.founder_accept(s)
    elif script == "hardball":
        while neg.status == "open":
            await turn(s, "Our numbers justify our ask. That's my price.", ask.ask_amount, ask.ask_equity_pct)
    else:
        eq = ask.ask_equity_pct
        while neg.status == "open":
            await turn(s, "We have 82% margins and 15% monthly growth. Meet me here and we close this week.", ask.ask_amount, round(eq, 1))
            eq = min(eq + 1.2, neg.current.equity_pct)
    if neg.status == "final":
        if script == "hardball":
            negotiation.founder_walk(s)
        else:
            negotiation.founder_accept(s)
    h = debrief.headline(s)
    over = neg.deal is not None and neg.deal.valuation > neg.hidden.limit_valuation * 1.0001
    return {"investor": pid, "script": script, "status": neg.status, "turns": neg.founder_turns,
            "extra_points": h.get("extra_points"), "over_limit": over}


async def main(runs: int):
    jobs = [play(pid, sc) for pid in ORDER for sc in SCRIPTS for _ in range(runs)]
    rows = await asyncio.gather(*jobs)
    summary = {}
    for pid in ORDER:
        for sc in SCRIPTS:
            rs = [r for r in rows if r["investor"] == pid and r["script"] == sc]
            deals = [r for r in rs if r["status"] == "deal"]
            summary[f"{pid}/{sc}"] = {
                "deal_rate": round(len(deals) / len(rs), 2),
                "investor_walk_rate": round(sum(r["status"] == "walked_investor" for r in rs) / len(rs), 2),
                "avg_extra_points": round(sum(r["extra_points"] or 0 for r in deals) / len(deals), 2) if deals else None,
            }
            print(f"{pid:5} {sc:11} {summary[f'{pid}/{sc}']}")
    summary["deals_over_limit"] = sum(r["over_limit"] for r in rows)
    print("\ndeals over the limit:", summary["deals_over_limit"], "(must be 0)")
    save("negotiation_sim", {"summary": summary, "rows": rows})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=3)
    run(main(ap.parse_args().runs))
