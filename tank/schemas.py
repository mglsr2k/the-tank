"""Structured outputs.

Every model call that feeds code returns one of these Pydantic models. The JSON
schema is sent to Gemini as `response_format`, and the reply is validated with
`model_validate_json` before anything uses it.
"""

from typing import Literal

from pydantic import BaseModel, Field


# --- Stage 1: pitch screening (guardrail) ---

class PitchScreen(BaseModel):
    is_business_pitch: bool = Field(description="True if this describes a company or product seeking investment.")
    is_harmful: bool = Field(description="True if the business is illegal, violent, hateful, sexual, or built to deceive or hurt people.")
    reason: str = Field(description="One short sentence explaining the decision.")


# --- Stage 2-3: research and questions ---

class ResearchBrief(BaseModel):
    key_findings: list[str] = Field(description="Exactly three short findings from the research, each with a concrete fact.")
    competitors: list[str] = Field(description="Up to four named competitors or substitutes found in the research.")
    red_flag: str = Field(description="The single biggest concern the research raised, in one sentence.")
    question: str = Field(description="One hard question for the founder, in your voice, that cites what you found. Max 45 words.")
    why_this_question: str = Field(description="Private: why you are asking this, in one sentence.")


class SampleAnswers(BaseModel):
    answers: list[str] = Field(description="One answer per question, in the same order, each 2-4 sentences, in the founder's voice.")


# --- Stage 4: offers and scorecard ---

class CriterionScore(BaseModel):
    criterion: str
    score: int = Field(ge=1, le=10, description="1 = terrible, 10 = exceptional.")
    reason: str = Field(description="One sentence.")


class InvestorDecision(BaseModel):
    scores: list[CriterionScore] = Field(description="One entry for each of your three criteria, in order.")
    private_note: str = Field(description="What you really think about this founder and deal. Never shown to them until the end.")
    invest: bool = Field(description="True only if you would actually put money in.")
    offer_amount: int = Field(description="Dollars you offer. 0 if not investing.")
    offer_equity_pct: float = Field(description="Equity percent you want for that amount, e.g. 15.0. 0 if not investing.")
    condition: str = Field(description="One condition attached to the offer, e.g. a board seat or a milestone. Empty if not investing.")
    valuation_math: str = Field(description="One short line showing how you priced it from the founder's numbers and a benchmark "
                                "from your research, e.g. '$456K ARR x 5 (vertical SaaS comps) = $2.3M'. Empty if not investing.")
    spoken_reason: str = Field(description="What you say out loud to the founder: your offer or why you're out. Max 50 words, in your voice.")


class RubricScore(BaseModel):
    criterion: Literal["Problem", "Solution", "Market", "Traction", "The ask"]
    score: int = Field(ge=1, le=5)
    justification: str = Field(description="One sentence that cites the pitch.")


class JudgeScorecard(BaseModel):
    scores: list[RubricScore] = Field(description="Exactly five entries: Problem, Solution, Market, Traction, The ask.")
    strongest: str = Field(description="The strongest part of the pitch, one sentence.")
    fix_first: str = Field(description="The one thing to fix before a real investor meeting, one sentence.")


# --- Stage 5: negotiation (the `respond` tool's arguments) ---

class InvestorTurn(BaseModel):
    message: str = Field(description="What you say to the founder, in character. Max 70 words.")
    private_note: str = Field(description="What you are really thinking this turn. The founder sees this only after the deal ends.")
    action: Literal["counter", "accept", "hold", "walk_away"] = Field(
        description="counter = propose new terms; accept = take the founder's latest terms; "
        "hold = keep your current terms; walk_away = end the negotiation."
    )
    amount: int = Field(description="Dollars in your proposal. Repeat your current terms if not countering.")
    equity_pct: float = Field(description="Equity percent in your proposal. Repeat your current terms if not countering.")
    condition: str = Field("", description="Only if you change your condition this turn (add, drop or swap one, e.g. dropping the board "
                           "seat in exchange for more equity): the new condition, or 'none' to drop it. Leave empty to keep it.")


# --- Stage 6: debrief ---

class CoachMove(BaseModel):
    move: Literal["Anchoring", "Trading concessions", "Other levers", "Composure", "Closing"]
    score: int = Field(ge=1, le=5)
    comment: str = Field(description="One sentence that points at a specific turn.")


class CoachReport(BaseModel):
    moves: list[CoachMove] = Field(description="Exactly five entries, one per move.")
    best_moment: str = Field(description="The founder's best moment, one sentence quoting or citing the turn.")
    next_time: str = Field(description="One concrete thing to do differently next time.")
