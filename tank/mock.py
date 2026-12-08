"""Canned model replies for TANK_MOCK=1: lets the whole app (and the tests) run with no GCP access.

The mock is deliberately simple but follows the same contracts as the real model, including
making tool calls in the negotiation loop, so the harness and guardrails are exercised for real.
"""

import json
import re
import uuid

from tank.schemas import (
    CoachReport, InvestorDecision, JudgeScorecard, PitchScreen, ResearchBrief, SampleAnswers,
)

NAMES = {"leo": "Leo", "vera": "Vera", "dana": "Dana"}


def _text(messages: list[dict]) -> str:
    return "\n".join(str(m.get("content") or "") for m in messages)


def _quality(text: str) -> str:
    t = text.lower()
    if "no prototype" in t or "pre-order" in t or "preorder" in t:
        return "weak"
    if "mrr" in t or "paying stores" in t:
        return "strong"
    return "average"


def _ask(text: str) -> tuple[int, float]:
    m = re.search(r"The ask: \$([\d,]+) for ([\d.]+)%", text)
    if not m:
        return 500_000, 10.0
    return int(m.group(1).replace(",", "")), float(m.group(2))


def structured(schema, messages, who):
    text = _text(messages)
    user_text = _text([x for x in messages if x.get("role") == "user"])
    q = _quality(user_text)
    if schema is PitchScreen:
        harmful = "steal" in text.lower()
        return PitchScreen(is_business_pitch="ignore" not in text.lower()[:200], is_harmful=harmful, reason="mock screen")
    if schema is ResearchBrief:
        topic = {"leo": "users", "vera": "pricing", "dana": "competitors"}[who]
        return ResearchBrief(
            key_findings=[f"Mock finding about {topic} #1", f"Mock finding about {topic} #2", f"Mock finding about {topic} #3"],
            competitors=["Incumbent Co", "Spreadsheet + habit", "Well-funded rival"],
            red_flag=f"Mock red flag on {topic}.",
            question={
                "leo": "Your research says most stores already use a spreadsheet. What made your first ten customers switch, in their words?",
                "vera": "Comparable tools charge about $99 a month. What's your gross margin per store today, and what's CAC?",
                "dana": "A rival raised a big round last year to do this. Why don't they crush you in twelve months?",
            }[who],
            why_this_question=f"Testing {topic}.",
        )
    if schema is SampleAnswers:
        n = len(re.findall(r"^\d+\. ", text, re.MULTILINE)) or 3
        return SampleAnswers(answers=[f"Mock founder answer {i + 1}: here are the numbers we have." for i in range(n)])
    if schema is InvestorDecision:
        base = {"strong": 8, "average": 6, "weak": 3}[q]
        bump = {"leo": 0, "vera": 0, "dana": -1}[who]
        s = max(1, base + bump)
        amount, eq = _ask(text)
        invest = s >= 6 or (who == "leo")  # Leo always "wants" to: the code bar must stop him on weak pitches
        factor = {"leo": 1.5, "vera": 1.7, "dana": 2.0}[who]
        crit = re.findall(r"^- (.+)$", text, re.MULTILINE)[:3] or ["A", "B", "C"]
        return InvestorDecision(
            scores=[{"criterion": c, "score": s, "reason": "mock reason"} for c in crit],
            private_note=f"{NAMES[who]} (mock) thinks this is a {q} pitch.",
            invest=invest,
            offer_amount=amount if invest else 0,
            offer_equity_pct=round(min(eq * factor, 60), 1) if invest else 0,
            condition="A board observer seat" if invest else "",
            valuation_math=f"${amount:,} / {round(min(eq * factor, 60), 1)}% = mock math" if invest else "",
            spoken_reason=("I like it. Here's my offer." if invest else "It's not for me. I'm out."),
        )
    if schema is JudgeScorecard:
        s = {"strong": 4, "average": 3, "weak": 1}[q]
        return JudgeScorecard(
            scores=[{"criterion": c, "score": s, "justification": "mock"} for c in ["Problem", "Solution", "Market", "Traction", "The ask"]],
            strongest="Mock strongest part.", fix_first="Mock fix first.",
        )
    if schema is CoachReport:
        return CoachReport(
            moves=[{"move": m, "score": 3, "comment": "mock comment"} for m in ["Anchoring", "Trading concessions", "Other levers", "Composure", "Closing"]],
            best_moment="Mock best moment.", next_time="Mock next time.",
        )
    raise ValueError(f"mock has no reply for {schema.__name__}")


def search(who):
    return {
        "text": f"Mock research for {who}.",
        "sources": [
            {"title": "example.com", "url": "https://example.com"},
            {"title": "example.org", "url": "https://example.org"},
        ],
        "queries": [f"{who} mock query"],
        "thinking": "",
    }


def thinking(stage, who):
    if stage == "negotiation":
        return f"(mock thinking) {NAMES.get(who, who)} weighs the founder's terms against the limit."
    return ""


def _call(name, args):
    return {
        "role": "assistant", "content": None,
        "tool_calls": [{"id": uuid.uuid4().hex[:8], "type": "function", "function": {"name": name, "arguments": json.dumps(args)}}],
    }


def chat(messages, who):
    system = messages[0]["content"]
    m = re.search(r"current standing offer: \$([\d,]+) for ([\d.]+)%", system)
    cur_a, cur_e = (int(m.group(1).replace(",", "")), float(m.group(2))) if m else (500_000, 20.0)
    last = messages[-1]
    user_msgs = [x for x in messages if x["role"] == "user"]
    founder = user_msgs[-1]["content"] if user_msgs else ""
    ft = re.search(r"\$([\d,]+) for ([\d.]+)%", founder)

    if last["role"] == "user":
        if ft:
            return _call("evaluate_terms", {"amount": int(ft.group(1).replace(",", "")), "equity_pct": float(ft.group(2))})
        return _call("respond", {"message": "Give me numbers, not adjectives.", "private_note": "No terms yet.",
                                 "action": "hold", "amount": cur_a, "equity_pct": cur_e})
    if last["role"] == "tool":
        result = last["content"]
        if "refused" in result.lower() or "error" in result.lower():
            return _call("respond", {"message": "My offer stands.", "private_note": "Code refused my move; holding.",
                                     "action": "hold", "amount": cur_a, "equity_pct": cur_e})
        if ft and ("comfortable" in result or "acceptable" in result):
            return _call("respond", {"message": "You've got a deal.", "private_note": "Inside my range, take it.",
                                     "action": "accept", "amount": int(ft.group(1).replace(",", "")), "equity_pct": float(ft.group(2))})
        new_e = round(cur_e - (cur_e - float(ft.group(2))) * 0.25, 2) if ft else cur_e
        return _call("respond", {"message": f"Too rich. I'll do ${cur_a:,} for {new_e}%, and I'll swap the board seat for monthly updates.",
                                 "private_note": "Above my limit; small step, and the seat is cheap to give up.",
                                 "action": "counter", "amount": cur_a, "equity_pct": new_e, "condition": "Monthly investor updates instead of a board seat"})
    return _call("respond", {"message": "Let's keep going.", "private_note": "", "action": "hold", "amount": cur_a, "equity_pct": cur_e})
