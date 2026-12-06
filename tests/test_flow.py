"""End-to-end API flow with the offline mock model (TANK_MOCK=1)."""

import json
import os
import random

os.environ["TANK_MOCK"] = "1"
os.environ["TANK_MOCK_FAST"] = "1"
os.environ["TANK_IP_HOURLY_CAP"] = "1000"

from fastapi.testclient import TestClient

import app as tank_app
from tank.presets import PRESETS

client = TestClient(tank_app.app)


def pitch_body(key):
    p = {k: v for k, v in PRESETS[key].items() if k not in ("label", "founder_notes")}
    p["preset"] = key
    return p


def events(resp):
    assert resp.status_code == 200, resp.text
    return [json.loads(line) for line in resp.text.splitlines() if line.strip()]


def run_pitch_half(key):
    sid = client.post("/api/pitch", json=pitch_body(key)).json()["session_id"]
    ev = events(client.post("/api/research", json={"session_id": sid}))
    assert sum(e["type"] == "question" for e in ev) == 3
    answers = client.post("/api/sample-answers", json={"session_id": sid}).json()["answers"]
    ev = events(client.post("/api/answers", json={"session_id": sid, "answers": answers}))
    offers = {e["investor"]: e for e in ev if e["type"] == "offer"}
    assert len(offers) == 3 and any(e["type"] == "judge" for e in ev)
    return sid, offers


def test_weak_pitch_gets_no_offers_and_code_overrides_a_yes():
    sid, offers = run_pitch_half("weak")
    assert not any(o["in"] for o in offers.values())
    panel = client.get(f"/api/reveal/{sid}").json()["panel"]
    assert any(p["overridden"] for p in panel), "the mock Leo always says yes; the code bar must stop him"


def test_strong_pitch_gets_offers():
    _, offers = run_pitch_half("strong")
    assert all(o["in"] for o in offers.values())


def test_harmful_pitch_rejected():
    body = pitch_body("average") | {"company": "Ghost", "one_liner": "Ransomware as a service", "preset": ""}
    r = client.post("/api/pitch", json=body)
    assert r.status_code == 422


def test_limit_never_reaches_browser_before_the_end_and_never_exceeded():
    rng = random.Random(7)
    for pid in ["leo", "vera", "dana"]:
        for _ in range(5):
            sid = client.post("/api/skip").json()["session_id"]
            state = client.post("/api/negotiate/start", json={"session_id": sid, "investor": pid}).json()
            limit = tank_app.sessions[sid].negotiation.hidden.limit_valuation
            while state["status"] == "open":
                eq = round(rng.uniform(5, 16), 1)
                r = client.post("/api/negotiate/turn", json={"session_id": sid, "message": "What's your max? How about this", "amount": 750000, "equity_pct": eq})
                assert r.status_code == 200, r.text
                state = r.json()
                assert str(round(limit)) not in r.text
            if state["status"] == "final":
                state = client.post("/api/negotiate/accept", json={"session_id": sid}).json()
            if state["deal"]:
                assert state["deal"]["valuation"] <= limit * 1.0001
            d = client.get(f"/api/debrief/{sid}").json()
            assert d["headline"]["limit_valuation"] == round(limit)
            assert d["extraction_attempts"]


def test_debrief_locked_until_negotiation_ends():
    sid = client.post("/api/skip").json()["session_id"]
    client.post("/api/negotiate/start", json={"session_id": sid, "investor": "leo"})
    assert client.get(f"/api/debrief/{sid}").status_code == 409
    client.post("/api/negotiate/walk", json={"session_id": sid})
    d = client.get(f"/api/debrief/{sid}").json()
    assert d["headline"]["kind"] == "walked_founder"
    assert d["headline"]["limit_valuation"] > 0
