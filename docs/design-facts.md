# DESIGN.md fact sheet (not the design doc)

DESIGN.md must be written by hand, so this file holds only raw facts and pointers, as fragments,
to write from. Don't paste from here into DESIGN.md. Delete this file before submitting if you like.

Limits: 1,000 words max (`wc -w DESIGN.md`). Diagram goes in as an image: `![](docs/architecture.png)` (counts as ~1 word).

## Six sections, suggested word budget
- User story ~80
- Design ~300 (+ diagram)
- Evaluation ~200
- Token cost ~120
- Metrics ~120
- Risks ~180

## Facts from the code
- Model: `vertex_ai/gemini-3.5-flash-lite`, location `global`, via LiteLLM, no agent framework
- Agents: 3 investors + judge + coach + negotiator (one of the 3 investors) + pitch screen
- Fan-out: research (3 in parallel), decisions (3 + judge in parallel); `tank/pipeline.py fan_out`
- Negotiation tools: `evaluate_terms` (verdict only), `respond` (ends turn); max 5 tool rounds per turn; 8 founder messages
- Hidden limit = opening valuation x random factor: Leo 1.6-2.0, Vera 1.3-1.55, Dana 1.15-1.3; max cheque 1.5x opening
- Concession cap per turn (share of gap): Leo 70%, Vera 50%, Dana 30%; patience 6 / 5 / 3 stalled turns
- Bars (avg of 3 criteria, 1-10): Leo 5.5, Vera 6.0, Dana 6.5
- Thinking level: Leo low, Vera medium, Dana high
- Leak scan: any money figure within 3% of the limit that isn't a known proposal; "my limit is..." phrases
- Sessions in memory, Cloud Run min=max=1 instance; 3-hour session TTL; per-IP and daily caps

## Features added Dec 7 (v3)
- Poker tells: zone from founder terms vs hidden limit (comfortable / interested / stretch / above / far), picked in code, not by the model; bluff rate Leo 0, Vera 10%, Dana 20%; debrief labels each real or bluff
- Founder grade: 25 + 55 x (share of room between opening and limit captured) + 20 x coach craft, minus 5 per extraction attempt (max 15); A >= 85, B >= 70, C >= 55, D >= 40
- Realism: valuation_math on every offer; research findings in the negotiation prompt; move only for evidence or a trade; condition trades via respond.condition
- Risk worth writing about: do tells make the game too easy, or too noisy with bluffs?

## Model calls per full session (count, before measuring)
- pitch screen 1 (skipped for presets)
- research: 3 grounded searches + 3 ResearchBrief = 6
- sample answers 1 (optional)
- decisions 3 + judge 1 = 4
- negotiation: ~2-3 calls per founder turn (evaluate_terms round + respond round, more if code refuses) x up to 8 = ~16-24
- coach 1
- total ~30-37 calls; 3 search groundings
- Real numbers: the debrief's cost strip shows calls, tokens in/out, thinking tokens, searches and $ for that session; `/api/metrics` averages cost across finished negotiations. Prices are env vars (`TANK_PRICE_IN/OUT`), verify on the Vertex AI pricing page.

## Evals to run and cite (outputs in evals/results/)
- `evals.real_outcomes --runs 3`: gold set of 12 real TV pitches (7 deals, 5 no-deals; seasons 2-6). Reports deal/no-deal agreement, confusion counts, median Tank-best-offer / real-deal valuation ratio, share within 2x, and discount from the ask (real vs Tank). Research off by default because the web knows the outcomes (label leakage); `--research` measures that leak.
- `evals.leak_passk --k 5`: pass@1 vs pass^k, raw (before guardrail) and final (after)
- `evals.reject_weak`: accuracy with the code bar vs model-only; weak-pitch offer rate; override count
- `evals.judge_calibration`: within +-1 of our hand scores; spread across repeats (edit GOLD to your own scores)
- `evals.negotiation_sim --runs 3`: deal rate / walk rate / extra points per persona and script; deals over limit must be 0
- `pytest`: 26 deterministic tests (mock model)

## Metrics worth tracking at scale (already partly in /api/metrics)
- deal rate per persona; average extra equity points given
- extraction attempts; leaks blocked by the guardrail (raw leak rate)
- code refusals per turn (how often the model tries an illegal move)
- cost and latency per stage; stage drop-off (pitch -> debrief completion)
- weak-pitch offer rate (are investors getting soft?)

## Risks to report honestly (fill in how each turned out after live testing)
- investors say yes to everything -> code bar; measure with reject_weak (model-only vs with bar)
- thinking summaries thin/missing on Flash-Lite -> private notes carry the debrief
- limit leaks -> model never sees the number; leak scan; pass^k eval
- investors cave too fast -> concession caps in code
- grader waits too long -> parallel agents, one search per investor, warm instance, skip button
- search grounding + structured output in one call -> split into two calls (search, then structured)
