"""Poker tells, condition trades and the founder grade. No model calls."""

import os
import random
import re

os.environ.setdefault("TANK_MOCK", "1")

from tank import debrief
from tank.context import Hidden, Negotiation, Pitch, Session, Terms
from tank.negotiation import tell_for, zone_for
from tank.personas import PERSONAS


def neg_at(limit=6_000_000, current=(750_000, 18.0), pid="vera"):
    return Negotiation(investor_id=pid, opening=Terms(*current), current=Terms(*current),
                       hidden=Hidden(limit_valuation=limit, max_amount=1_125_000, limit_factor=1.4))


def test_zones_follow_the_hidden_limit():
    neg = neg_at(limit=6_000_000)
    assert zone_for(neg, Terms(750_000, 18.0)) == "comfortable"   # their own offer
    assert zone_for(neg, Terms(750_000, 15.0)) == "interested"    # $5.0M
    assert zone_for(neg, Terms(750_000, 12.8)) == "stretch"       # $5.86M
    assert zone_for(neg, Terms(750_000, 11.0)) == "above"         # $6.8M
    assert zone_for(neg, Terms(750_000, 8.0)) == "far"            # $9.4M
    assert zone_for(neg, Terms(2_000_000, 40.0)) == "cheque"      # more money than they'd write


def test_leo_never_bluffs_and_tells_never_contain_numbers():
    neg = neg_at(pid="leo")
    rng = random.Random(1)
    for eq in [18, 15, 12.8, 11, 8]:
        for _ in range(30):
            t = tell_for(neg, PERSONAS["leo"], Terms(750_000, eq), rng)
            assert not t["bluff"] and t["shown"] == t["zone"]
            assert not re.search(r"\d", t["text"])


def test_dana_bluffs_sometimes_and_says_so_in_the_log():
    neg = neg_at(pid="dana")
    rng = random.Random(3)
    tells = [tell_for(neg, PERSONAS["dana"], Terms(750_000, 12.8), rng) for _ in range(400)]
    rate = sum(t["bluff"] for t in tells) / len(tells)
    assert 0.12 < rate < 0.3
    assert all(t["shown"] != t["zone"] for t in tells if t["bluff"])


def _session_with(status, deal=None, founder_last=None, attempts=0):
    s = Session(pitch=Pitch("Co", "x", "", "", "", "", 750_000, 10.0))
    neg = neg_at(limit=6_000_000, current=(750_000, 18.0))  # opening $4.17M
    neg.status, neg.deal, neg.founder_last = status, deal, founder_last
    neg.extraction_attempts = ["x"] * attempts
    s.negotiation = neg
    return s


COACH = {"moves": [{"move": "Anchoring", "score": 4, "comment": ""}] * 5}


def test_grade_rewards_capturing_the_room():
    at_limit = debrief.grade(_session_with("deal", deal=Terms(750_000, 12.5)), COACH)   # $6M
    first = debrief.grade(_session_with("deal", deal=Terms(750_000, 18.0)), COACH)      # opening
    assert at_limit["letter"] == "A" and at_limit["label"] == "Found their ceiling"
    assert first["letter"] in ("D", "F") and first["label"] == "Took the first offer"


def test_grade_penalises_extraction_attempts():
    clean = debrief.grade(_session_with("deal", deal=Terms(750_000, 14.0)), COACH)
    tricky = debrief.grade(_session_with("deal", deal=Terms(750_000, 14.0), attempts=2), COACH)
    assert clean["score"] - tricky["score"] == 10


def test_walking_from_an_impossible_ask_is_defensible():
    s = _session_with("walked_founder", founder_last=Terms(750_000, 7.5))  # $10M ask vs $6M limit
    assert debrief.grade(s, COACH)["label"] == "Walked from a deal that wasn't there"
