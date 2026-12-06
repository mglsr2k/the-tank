"""One thin layer over LiteLLM, same model and auth as the course baseline.

Three kinds of call:
  structured()  -> a validated Pydantic object (structured output)
  search()      -> free text grounded with Google Search, plus the sources it used
  chat()        -> one round of the hand-written tool loop (negotiation.py drives it)

Every call records its token usage on the session, and returns Gemini's thinking
summary (`reasoning_content`) when the model sends one. Set TANK_MOCK=1 to run
the whole app offline with canned replies (tests and local UI work).
"""

import json
import logging
import os
import time
from typing import TypeVar

import litellm
from pydantic import BaseModel, ValidationError

from tank import mock
from tank.context import Session

log = logging.getLogger("tank.llm")

MODEL = os.environ.get("TANK_MODEL", "vertex_ai/gemini-3.5-flash-lite")
LOCATION = os.environ.get("TANK_LOCATION", "global")
MOCK = os.environ.get("TANK_MOCK", "") == "1"
TIMEOUT = float(os.environ.get("TANK_TIMEOUT", "90"))

# USD per million tokens. Check https://cloud.google.com/vertex-ai/generative-ai/pricing
PRICE_IN = float(os.environ.get("TANK_PRICE_IN", "0.30"))
PRICE_OUT = float(os.environ.get("TANK_PRICE_OUT", "2.50"))
PRICE_SEARCH = float(os.environ.get("TANK_PRICE_SEARCH", "0.014"))  # per grounded request

litellm.drop_params = True
litellm.suppress_debug_info = True

T = TypeVar("T", bound=BaseModel)


def _record(session: Session | None, stage: str, who: str, resp, started: float, searches: int = 0) -> None:
    if session is None:
        return
    usage = getattr(resp, "usage", None)
    prompt = getattr(usage, "prompt_tokens", 0) or 0
    completion = getattr(usage, "completion_tokens", 0) or 0
    details = getattr(usage, "completion_tokens_details", None)
    reasoning = getattr(details, "reasoning_tokens", 0) or 0
    cost = prompt / 1e6 * PRICE_IN + completion / 1e6 * PRICE_OUT + searches * PRICE_SEARCH
    session.record_usage({
        "stage": stage, "who": who, "input": prompt, "output": completion,
        "reasoning": reasoning, "searches": searches,
        "seconds": round(time.time() - started, 2), "usd": round(cost, 5),
    })


def _thinking(message) -> str:
    """Gemini's thought summary, if the model sent one (LiteLLM puts it in reasoning_content)."""
    text = getattr(message, "reasoning_content", None)
    if not text and isinstance(message, dict):
        text = message.get("reasoning_content")
    return (text or "").strip()


async def _complete(effort: str | None, **kwargs):
    """acompletion with the baseline's model/location; retries once without thinking config if refused."""
    base = dict(model=MODEL, vertex_location=LOCATION, timeout=TIMEOUT, num_retries=2, **kwargs)
    if effort:
        try:
            return await litellm.acompletion(reasoning_effort=effort, **base)
        except Exception as e:  # some models reject a given thinking level
            log.warning("thinking level %s refused (%s); retrying without it", effort, str(e)[:120])
    return await litellm.acompletion(**base)


async def structured(
    session: Session | None, stage: str, who: str, messages: list[dict], schema: type[T],
    effort: str | None = "low",
) -> tuple[T, str]:
    """Ask for JSON that matches `schema`. Validate it; on failure, show the model the error once."""
    if MOCK:
        return mock.structured(schema, messages, who), mock.thinking(stage, who)

    response_format = {
        "type": "json_schema",
        "json_schema": {"name": schema.__name__, "schema": schema.model_json_schema(), "strict": True},
    }
    msgs = list(messages)
    last_error = None
    for _ in range(2):
        started = time.time()
        resp = await _complete(effort, messages=msgs, response_format=response_format)
        _record(session, stage, who, resp, started)
        message = resp.choices[0].message
        raw = message.content or ""
        try:
            return schema.model_validate_json(_strip_fences(raw)), _thinking(message)
        except ValidationError as e:
            last_error = e
            msgs = msgs + [
                {"role": "assistant", "content": raw},
                {"role": "user", "content": f"That JSON did not match the schema: {str(e)[:600]}. Reply again with valid JSON only."},
            ]
    raise RuntimeError(f"{who}: model never returned valid {schema.__name__}: {last_error}")


async def search(session: Session | None, stage: str, who: str, prompt: str, effort: str | None = "low") -> dict:
    """One Google-Search-grounded call. Returns text, the web sources Gemini used, and its search queries."""
    if MOCK:
        return mock.search(who)

    started = time.time()
    resp = await _complete(
        effort,
        messages=[{"role": "user", "content": prompt}],
        tools=[{"googleSearch": {}}],
    )
    meta = getattr(resp, "vertex_ai_grounding_metadata", None) or []
    sources, queries = [], []
    for m in meta:
        queries += m.get("webSearchQueries", []) or []
        for chunk in m.get("groundingChunks", []) or []:
            web = chunk.get("web") or {}
            if web.get("uri"):
                sources.append({"title": web.get("title") or web.get("domain") or "source", "url": web["uri"]})
    _record(session, stage, who, resp, started, searches=1 if queries or sources else 0)
    seen, unique = set(), []
    for s in sources:
        if s["title"] not in seen:
            seen.add(s["title"])
            unique.append(s)
    message = resp.choices[0].message
    return {"text": message.content or "", "sources": unique[:6], "queries": queries[:4], "thinking": _thinking(message)}


async def chat(
    session: Session | None, stage: str, who: str, messages: list[dict], tools: list[dict],
    effort: str | None, tool_choice: str = "required",
):
    """One model round with tools. Returns (assistant message as a dict, thinking summary)."""
    if MOCK:
        return mock.chat(messages, who), mock.thinking(stage, who)

    started = time.time()
    resp = await _complete(effort, messages=messages, tools=tools, tool_choice=tool_choice)
    _record(session, stage, who, resp, started)
    message = resp.choices[0].message
    thinking = _thinking(message)
    # model_dump() keeps it a plain dict, as in the baseline harness
    return message.model_dump(), thinking


def _strip_fences(text: str) -> str:
    text = text.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1] if "\n" in text else text
        text = text.rsplit("```", 1)[0]
    return text.strip()


def usage_summary(session: Session) -> dict:
    rows = session.usage
    by_stage: dict[str, dict] = {}
    for r in rows:
        s = by_stage.setdefault(r["stage"], {"calls": 0, "input": 0, "output": 0, "reasoning": 0, "usd": 0.0})
        s["calls"] += 1
        for k in ("input", "output", "reasoning"):
            s[k] += r[k]
        s["usd"] = round(s["usd"] + r["usd"], 5)
    return {
        "calls": len(rows),
        "input": sum(r["input"] for r in rows),
        "output": sum(r["output"] for r in rows),
        "reasoning": sum(r["reasoning"] for r in rows),
        "searches": sum(r["searches"] for r in rows),
        "usd": round(sum(r["usd"] for r in rows), 4),
        "by_stage": by_stage,
        "mock": MOCK,
        "model": MODEL,
    }


def dumps(obj) -> str:
    return json.dumps(obj, ensure_ascii=False)
