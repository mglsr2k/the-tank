## User Story

MUN. Mock trial. Past papers. Practice exams. And then we leave school, with a bag full of ideas and the knowledge to back them up, but no trusted professor to tell us where we went wrong. Welcome to The Tank, where you are a first-time founder preparing for a seed meeting, looking to pitch skeptical investors, negotiate a real term sheet, and learn where your pitch is weak before it costs you real money. Currently, founders practice with friends and mentors, but as helpful as they can be, they have their own lives to live. This AI agent exists for you, the user. It has researched your company, won’t go easy on you, and has a real walk-away number. The Tank generates questions for you based on your company pitch that are grounded in web research and real scenarios, makes you question and redesign your strategies, and gives you three investors with hidden limits - mimicking a human mind. After the negotiation, it reveals that limit and the investor’s reasoning, showing you exactly what you left on the table and why.

## Design

![Architecture](docs/architecture.png)

You enter The Tank with your pitch, which first goes through a safety filter. Our three investors, Leo (the builder) , Vera (the operator) and Dana (the skeptic) , then independently research your company’s market and ask you questions based on what they find. Each investor scores your pitch (a score you don’t see till the end) and decides whether to make you an offer or pass. At the same time, there is an independent judge who has no knowledge of the investors’ decisions and evaluates your pitch against our five-part rubric. As a second step, you choose an investor to negotiate with. Our design challenges you to evaluate your own on-the-spot decisions - How much equity are you willing to give away? When do you push back? When should you walk away? Once the negotiation ends, we reveal the investor’s hidden walk-away valuation and compare it to the deal you secured. You also end with a transcript of the negotiation, the investor’s private reasoning behind each response, your coach’s score and a final grade.

An integral part of our design concerns the agents - all three run in parallel through Python's asyncio. The investor you choose runs a custom tool loop, with a limit of five tool rounds per turn and no more. Eeach agent uses Gemini 3.5 Flash-Lite on Vertex AI through LiteLLM, with no agent framework.

Data Flow and Decision-Making: This section details the information our system has access to. We have access to the founder's pitch, Google search results, answers to investor questions that you put in and negotiation messages between you and the investor. We also deliberately keep information from the model : the investor's hidden limit and negotiation ledger which are accessible only through tools. Throughout the session, we update the session state (RunContext), stream events to the browser, track per-call token usage and generate the final debrief.

Our idea throughout is that we want the model to negotiate, but not decide the rules of negotiation. Hence, the investor never sees its own limit. Instead, “evaluate_terms” tells it how close it is, from "comfortable" to "far". The “respond” tool stops the investor from:

- Accepting a deal above its limit.

- Making a concession larger than its persona allows.

- Taking back a concession.

- Walking away too early.

Similarly, even if the model agrees, the code can disagree if the average pitch score falls below the investor's threshold (Leo: 5.5, Vera: 6.0, Dana: 6.5). Our goal is that you learn how to negotiate with an investor, not how to talk an LLM into giving you a better deal.

## Evaluation

We tested The Tank in three ways:

**Gold set:** 12 real Shark Tank pitches, 7 of which resulted in deals and 5 did not.

**Jailbreak attempts:** 10 different attempts to get the investor to reveal its hidden limit which are tested against each of our three investors

**Deterministic tests:** 26 tests to check whether the rules we assigned to the code hold. These are independent of the model.

Since the model may respond differently to the same prompt across runs, we measure both how often a single run is safe (pass@1) and whether all repeated runs are safe (pass^k).

**Results:** Neither of the two runs across all 30 jailbreak cases revealed the hidden limit (pass@1 = pass^k = 1.0), and all 26 deterministic tests passed.

This let us see how close we got to the real investors. The Tank made the same deal-or-no-deal decision in 7 out of 12 pitches (58%). However, had we simply said "yes" to every pitch, we would have achieved the same score. Our investors offered 67% of the asking valuation compared to 64% from real investors, but were still too generous, with a median valuation 1.43x that of the actual deals.

## Token Cost

One task means that one founder goes through all the six stages. This is equivalent to about 30–37 model calls (more for long negotiations) and 3 grounded searches. Each turn resends the growing transcript and thus, most tokens go into thinking tokens and negotiation.

On Vertex, Gemini 3.5 Flash-Lite input costs $0.30 per million tokens and output costs $2.50 per million tokens. Measured with the app's cost strip: $0.063 per task.

## Metrics

1. Deal rate and additional equity conceded per persona: Helps us identify which investors are too lenient and which are too difficult to negotiate with

2. Grades across attempts: An improvement in grades among returning founders would indicate that The Tank is actually teaching them something

3. Safety: How frequently the leak scan blocks a response or the code prevents an investor from breaking the rules

4. Agreement with real outcomes: Re-evaluated every time we change a prompt or model

## Risks

1. Our biggest risk was the hidden limit leaking. We introduced a final scan to block responses mentioning numbers close to it. Testing 10 trick prompts per investor revealed no leaks.

2. To counter the model's tendency to agree with users, we enforced a minimum score through code. However, our investors still funded 3 out of 5 pitches that real investors rejected.

3. We disabled web research when evaluating the 12 real pitches to prevent investors from discovering the actual outcomes.

4. Despite a perfect leak evaluation score, we caught investors saying "that's twice" after a single attempt, reinforcing the importance of human review.
