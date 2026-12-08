"""Grader fast path: three preset pitches (strong, average, weak), and a pre-generated pitch half
for "Skip to negotiation". All companies are fictional."""

PRESETS = {
    "strong": {
        "label": "Strong",
        "company": "Shelfwise",
        "one_liner": "Demand forecasting for independent grocery stores, so they stop throwing away fresh food.",
        "problem": "Independent grocers throw out 8-12% of fresh inventory because they order by gut feel. On thin 2-3% net margins, that waste is the difference between profit and loss.",
        "solution": "Shelfwise plugs into the store's point-of-sale system and suggests tomorrow's order for every fresh item, adjusting for weather, holidays and local events. Owners approve the order from their phone in two minutes.",
        "market": "About 21,000 independent grocery stores in the US. At $300 a month per store, that's a $75M ARR beachhead before regional chains.",
        "traction": "$38K MRR from 140 paying stores, growing 15% month over month for 6 months. Stores cut fresh waste by 31% on average. Monthly logo churn is 1.8%.",
        "ask_amount": 750000,
        "ask_equity_pct": 10,
        "founder_notes": (
            "Gross margin 82%. CAC about $900 through grocery co-op partnerships, payback 3.5 months. "
            "Competitors: Afresh and Crisp serve big chains with long sales cycles; small stores use spreadsheets. "
            "Team: CEO ran her family's two grocery stores for 6 years; CTO built forecasting at a large delivery app. "
            "Use of funds: two sales reps for co-ops, one ML engineer. 18 months of runway."
        ),
    },
    "average": {
        "label": "Average",
        "company": "StudyDock",
        "one_liner": "Turns lecture recordings into flashcards and practice quizzes for college students.",
        "problem": "Students record lectures but never rewatch them. Making study material by hand takes hours they don't have before exams.",
        "solution": "Upload a recording or paste a lecture link. StudyDock transcribes it and generates flashcards and a practice quiz, then schedules review sessions before your exam date.",
        "market": "There are 19 million college students in the US, and students spend billions on study tools every year.",
        "traction": "4,000 sign-ups across 3 campuses since launching in September. 220 paying users at $6 a month. Week-4 retention is 22%.",
        "ask_amount": 500000,
        "ask_equity_pct": 8,
        "founder_notes": (
            "Gross margin about 60% after transcription and model costs. Most sign-ups came from one viral TikTok. "
            "Competitors: Quizlet, Anki, Knowt, and general chatbots that students already use for free. "
            "Two co-founders, both seniors, graduating in May; one is technical. No CAC data yet beyond the TikTok."
        ),
    },
    "weak": {
        "label": "Weak",
        "company": "Cloudsock",
        "one_liner": "Smart socks that text you when your feet are wet.",
        "problem": "Wet socks are uncomfortable and everyone has had them.",
        "solution": "A moisture sensor woven into the sock connects to an app over Bluetooth and sends a notification when moisture crosses a threshold.",
        "market": "Everyone wears socks. The global sock market is over $50 billion, so if we get 1% we're a $500M company.",
        "traction": "No prototype yet. A landing page with 12 pre-orders at $49 and 300 Instagram followers.",
        "ask_amount": 2000000,
        "ask_equity_pct": 5,
        "founder_notes": (
            "No hardware experience on the team. Haven't priced manufacturing. The sensor needs a battery that "
            "has to be removed before washing. Competitors: none that we know of."
        ),
    },
}


# A finished pitch half for the strong preset, so graders can jump straight to stage 5.
SKIP = {
    "preset": "strong",
    "answers": [
        "Our first stores came through the regional grocery co-op. The owner of the first one told us she threw out a full dumpster of produce every Monday; after four weeks with Shelfwise it was half a dumpster, and she introduced us to six other owners.",
        "Gross margin is 82%. CAC is about $900 through co-op partnerships and payback is three and a half months, because stores pay $300 a month and churn is under 2%.",
        "Afresh and Crisp sell to chains with nine-month sales cycles and enterprise pricing. Our wedge is independent stores they don't serve, and a two-minute phone workflow built for an owner, not a category manager.",
    ],
    "investors": {
        "leo": {
            "question": "Your research says most independents still order from a spreadsheet and gut feel. What made your first ten stores actually switch, in their words?",
            "findings": [
                "Most independent grocers still order fresh produce by hand or spreadsheet.",
                "Large chains use forecasting tools from Afresh and Crisp, sold through long enterprise deals.",
                "Grocery co-ops are a common buying channel for independents.",
            ],
            "competitors": ["Afresh", "Crisp", "Spreadsheets"],
            "red_flag": "Owners may not trust software over their own instinct.",
            "scores": [("User pain", 9, "Waste is money out of the owner's pocket every week."), ("Product differentiation", 7, "Phone-first approval is simple and different from chain tools."), ("Founder insight", 8, "She ran grocery stores herself.")],
            "private_note": "I love this founder. The waste number is real and she lived the problem. I'd go higher than my opening if she pushes with good reasons.",
            "offer": (750000, 15.0),
            "condition": "Monthly product calls with me for the first year.",
            "valuation_math": "$456K ARR x 11 for fast-growing vertical SaaS, minus a discount for a small team = $5M",
            "spoken": "You lived this problem and your stores are proving it. I'm in: $750,000 for 15%, and I want monthly product calls with you for the first year.",
        },
        "vera": {
            "question": "Forecasting tools for chains charge far more per store, but you're at $300 a month. What's your gross margin and CAC today, and does $300 survive once you add sales reps?",
            "findings": [
                "Enterprise grocery forecasting is priced per store well above $300 a month.",
                "Vertical SaaS for small retailers typically shows 75-85% gross margins.",
                "Selling through co-ops lowers acquisition cost but can cap pricing.",
            ],
            "competitors": ["Afresh", "Crisp", "POS add-ons"],
            "red_flag": "Low price point could make sales-led growth uneconomical.",
            "scores": [("Unit economics", 8, "82% margin and 3.5-month payback."), ("Traction and revenue", 8, "$38K MRR growing 15% a month."), ("Pricing power", 6, "Co-op channel may hold the price down.")],
            "private_note": "The numbers work. I want more equity than she's offering because $300/month is cheap; I'd trade price for a board seat.",
            "offer": (750000, 18.0),
            "condition": "A board seat.",
            "valuation_math": "$456K ARR x 9.2 (82% margins, but $300/month caps expansion) = $4.17M",
            "spoken": "Eighty-two percent margins and a three-month payback. I like those numbers. $750,000 for 18%, with a board seat.",
        },
        "dana": {
            "question": "Afresh has raised well over $100M to sell forecasting to grocers. What stops them from launching a cheap self-serve tier and taking your stores in a year?",
            "findings": [
                "Afresh has raised large venture rounds for grocery forecasting.",
                "POS providers are adding inventory features of their own.",
                "Independent grocers churn when the owner retires or sells.",
            ],
            "competitors": ["Afresh", "Crisp", "POS vendors"],
            "red_flag": "A well-funded incumbent could move down-market.",
            "scores": [("Defensibility vs competitors", 6, "The co-op channel is a wedge, not yet a moat."), ("Risk and regulation", 8, "Little regulatory risk."), ("Team strength", 7, "Operator plus ML: a good pair.")],
            "private_note": "Good business, but she's priced it like the moat already exists. I'll anchor low and see if she holds her nerve.",
            "offer": (600000, 15.0),
            "condition": "Co-op partnership contracts signed within 90 days.",
            "valuation_math": "$456K ARR x 8.8, discounted for incumbent risk = $4M",
            "spoken": "It's a real business, but a funded incumbent is one product decision away from you. $600,000 for 15%, if you sign the co-op contracts within 90 days.",
        },
    },
    "judge": {
        "scores": [
            ("Problem", 5, "Fresh waste of 8-12% on 2-3% margins is specific and costly."),
            ("Solution", 4, "Clear phone workflow; overlaps with chain tools."),
            ("Market", 4, "Bottom-up count of independent stores."),
            ("Traction", 5, "$38K MRR, 15% monthly growth, 1.8% churn."),
            ("The ask", 4, "$7.5M post-money is in range for this revenue."),
        ],
        "strongest": "Revenue and growth that prove stores pay for this.",
        "fix_first": "Explain why the co-op channel becomes a moat, not just a cheap channel.",
    },
}
