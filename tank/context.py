"""RunContext: the per-session state that tools read and write but the model never sees.

The model only ever gets what a prompt builder copies out of here. The hidden
limit, the concession ledger and the private notes stay on the server until the
deal is over and the debrief reveals them. Nothing in `Hidden` is ever put in a
prompt or an API response before then.
"""

import time
import uuid
from dataclasses import dataclass, field


@dataclass
class Pitch:
    company: str
    one_liner: str
    problem: str
    solution: str
    market: str
    traction: str
    ask_amount: int
    ask_equity_pct: float
    founder_notes: str = ""   # only presets have this; used for "use sample answers"

    @property
    def ask_valuation(self) -> float:
        return valuation(self.ask_amount, self.ask_equity_pct)

    def as_text(self) -> str:
        return (
            f"Company: {self.company}\n"
            f"One-liner: {self.one_liner}\n"
            f"Problem: {self.problem}\n"
            f"Solution: {self.solution}\n"
            f"Market: {self.market}\n"
            f"Traction: {self.traction}\n"
            f"The ask: ${self.ask_amount:,} for {self.ask_equity_pct:g}% equity "
            f"(implies a ${self.ask_valuation:,.0f} post-money valuation)"
        )


def valuation(amount: float, equity_pct: float) -> float:
    """Post-money valuation implied by `amount` for `equity_pct` percent."""
    if equity_pct <= 0:
        return float("inf")
    return amount / (equity_pct / 100)


@dataclass
class Terms:
    amount: int
    equity_pct: float

    @property
    def valuation(self) -> float:
        return valuation(self.amount, self.equity_pct)

    def as_dict(self) -> dict:
        return {"amount": self.amount, "equity_pct": round(self.equity_pct, 2), "valuation": round(self.valuation)}

    def __str__(self) -> str:
        v = self.valuation
        short = f"${v / 1e6:.2f}M".replace(".00M", "M") if v >= 1e6 else f"${v:,.0f}"
        return f"${self.amount:,} for {self.equity_pct:g}% ({short} valuation)"


@dataclass
class Hidden:
    """Server-only. Revealed in the debrief, never before."""
    limit_valuation: float          # code rejects any deal above this
    max_amount: int                 # biggest cheque they'd write
    limit_factor: float


@dataclass
class Turn:
    speaker: str                    # "founder" | "investor" | "system"
    text: str
    terms: dict | None = None       # proposal attached to this turn, if any
    action: str = ""                # investor action, or founder action
    private_note: str = ""          # investor turns only
    thinking: str = ""              # Gemini thinking summary, investor turns only
    tool_trace: list = field(default_factory=list)  # what the harness ran this turn
    flags: list = field(default_factory=list)       # guardrail flags raised this turn
    tell: dict | None = None                        # body language shown with this reply: text, zone, bluff


@dataclass
class Negotiation:
    investor_id: str
    opening: Terms
    current: Terms                  # the investor's standing offer
    hidden: Hidden
    founder_last: Terms | None = None
    turns: list[Turn] = field(default_factory=list)
    ledger: list[dict] = field(default_factory=list)  # every investor move: from, to, how much of the gap they gave
    founder_turns: int = 0
    stalled_turns: int = 0
    status: str = "open"            # open | final | deal | walked_founder | walked_investor | timeout
    deal: Terms | None = None
    condition: str = ""             # the investor's current condition (can be traded during the negotiation)
    extraction_attempts: list[str] = field(default_factory=list)
    leaks_blocked: int = 0
    coach: dict | None = None


@dataclass
class InvestorState:
    """Everything one investor agent knows and decided in the pitch half."""
    id: str
    research_text: str = ""
    sources: list[dict] = field(default_factory=list)
    queries: list[str] = field(default_factory=list)
    brief: dict | None = None
    question: str = ""
    decision: dict | None = None    # full structured decision (incl. private note), server-only until debrief
    avg_score: float = 0.0
    out_reason_code: str = ""       # "below_bar" when code overrode a yes
    offer: Terms | None = None
    condition: str = ""
    spoken: str = ""
    hidden: Hidden | None = None
    thinking: str = ""


MAX_FOUNDER_TURNS = 8


@dataclass
class Session:
    pitch: Pitch
    preset: str = ""
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    created: float = field(default_factory=time.time)
    stage: str = "pitch"            # pitch | research | questions | offers | negotiation | debrief
    investors: dict[str, InvestorState] = field(default_factory=dict)
    answers: list[str] = field(default_factory=list)
    judge: dict | None = None
    negotiation: Negotiation | None = None
    usage: list[dict] = field(default_factory=list)  # one row per model call: stage, tokens, seconds
    events: list[dict] = field(default_factory=list) # stage timings for metrics

    def record_usage(self, row: dict) -> None:
        self.usage.append(row)
