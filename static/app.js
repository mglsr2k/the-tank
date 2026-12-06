/* The Tank: one page, six stages. Vanilla JS, no build step. */

const S = {
  cfg: null, inv: {}, sid: null, stage: "pitch", preset: "", pitch: null,
  research: {}, offers: {}, judge: null, answers: ["", "", ""], neg: null, skipped: false,
};
const ORDER = ["leo", "vera", "dana"];
const $app = document.getElementById("app");

/* ---------- tiny helpers ---------- */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") {
      for (const [p, val] of Object.entries(v)) p.startsWith("--") ? el.style.setProperty(p, val) : (el.style[p] = val);
    }
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v; // only ever used with our own SVG strings
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const money = (v) => {
  if (v == null || !isFinite(v)) return "";
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2).replace(/\.?0+$/, "")}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2).replace(/\.?0+$/, "")}M`;
  if (v >= 1e3) return `$${Math.round(v / 1e3)}K`;
  return `$${Math.round(v)}`;
};
const pct = (e) => `${+(+e).toFixed(2)}%`;
const termsText = (t) => (t ? `${money(t.amount)} for ${pct(t.equity_pct)}` : "");
const first = (pid) => (S.inv[pid] ? S.inv[pid].name.split(" ")[0] : "The judge");
const color = (pid) => (S.inv[pid] ? S.inv[pid].color : "#0F2433");

function toast(msg, bad = true) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = "toast show" + (bad ? " bad" : "");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = "toast"), 5200);
}

async function api(path, body, method = body === undefined ? "GET" : "POST") {
  const r = await fetch(path, {
    method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data;
}

async function stream(path, body, onEvent) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${r.status})`);
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (line.trim()) onEvent(JSON.parse(line));
    }
  }
  if (buf.trim()) onEvent(JSON.parse(buf));
}

function setStage(stage) {
  S.stage = stage;
  const order = ["pitch", "research", "questions", "offers", "negotiation", "debrief"];
  const at = order.indexOf(stage);
  document.querySelectorAll("#rail li").forEach((li) => {
    const i = order.indexOf(li.dataset.stage);
    li.className = i < at ? "done" : i === at ? "now" : "";
    if (i === at) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
  });
}

/* ---------- porthole avatar ---------- */
function porthole(pid, size = 64) {
  const c = color(pid);
  const letter = S.inv[pid] ? S.inv[pid].name[0] : "J";
  let rivets = "";
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    rivets += `<circle cx="${32 + 26.5 * Math.cos(a)}" cy="${32 + 26.5 * Math.sin(a)}" r="1.7" fill="#0F2433" opacity=".55"/>`;
  }
  const svg = `<svg viewBox="0 0 64 64" aria-hidden="true">
    <defs><radialGradient id="g-${pid}-${size}" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="${c}" stop-opacity=".55"/><stop offset="1" stop-color="${c}"/></radialGradient></defs>
    <circle cx="32" cy="32" r="30.5" fill="#B3832F" stroke="#0F2433" stroke-width="2"/>
    ${rivets}
    <circle cx="32" cy="32" r="20.5" fill="url(#g-${pid}-${size})" stroke="#0F2433" stroke-width="2"/>
    <path d="M19 26 A14 14 0 0 1 30 18.5" stroke="#fff" stroke-opacity=".55" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    <text x="32" y="40.5" text-anchor="middle" font-family="Big Shoulders Display, Arial Narrow, sans-serif" font-weight="800" font-size="23" fill="#fff">${letter}</text>
  </svg>`;
  return h("div", { class: "porthole", style: { width: size + "px", height: size + "px" }, html: svg + `<div class="bubbles"><i></i><i></i><i></i></div>` });
}

function who(pid, sub) {
  const inv = S.inv[pid];
  return h("div", { class: "who" }, porthole(pid),
    h("div", {}, h("h3", {}, inv ? inv.name : "The judge"), h("div", { class: "title" }, sub ?? (inv ? inv.title : "Independent scorecard"))));
}

/* ---------- the valuation tank ---------- */
function renderGauge(host, { marks, water, reveal }) {
  let g = host.querySelector(".gauge");
  if (!g) {
    g = h("div", { class: "gauge" }, h("div", { class: "tank" }, h("div", { class: "water" }), h("div", { class: "gap" })), h("div", { class: "labels" }));
    host.append(g);
  }
  const tank = g.querySelector(".tank"), labels = g.querySelector(".labels");
  const vals = marks.filter((m) => reveal || m.key !== "limit").map((m) => m.valuation).concat(water ? [water.valuation] : []);
  const top = Math.max(...vals) * 1.14;
  const y = (v) => 3 + (v / top) * 92; // percent from the bottom

  const all = water ? [{ key: "water", label: water.label, valuation: water.valuation }, ...marks] : marks;
  // keep labels from overlapping: at least 11% apart, top-down if they run out of room
  const placed = all.map((m) => ({ ...m, y: y(m.valuation), ly: y(m.valuation) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < placed.length; i++) placed[i].ly = Math.max(placed[i].ly, placed[i - 1].ly + 11);
  for (let i = placed.length - 1; i >= 0; i--) {
    const cap = i === placed.length - 1 ? 97 : placed[i + 1].ly - 11;
    placed[i].ly = Math.min(placed[i].ly, cap);
  }

  const keep = new Set(all.map((m) => m.key));
  tank.querySelectorAll(".tick").forEach((t) => !keep.has(t.dataset.key) && t.remove());
  labels.querySelectorAll(".lab").forEach((t) => !keep.has(t.dataset.key) && t.remove());
  for (const m of placed) {
    if (m.key !== "water") {
      let t = tank.querySelector(`.tick[data-key="${m.key}"]`);
      if (!t) { t = h("div", { class: `tick k-${m.key}`, "data-key": m.key }); tank.append(t); }
      t.style.bottom = m.y + "%";
    }
    let l = labels.querySelector(`.lab[data-key="${m.key}"]`);
    if (!l) { l = h("div", { class: `lab k-${m.key}`, "data-key": m.key }); labels.append(l); }
    l.replaceChildren(h("b", {}, money(m.valuation)), m.label);
    l.style.bottom = m.ly + "%";
  }
  const w = tank.querySelector(".water");
  const gap = tank.querySelector(".gap");
  const limit = marks.find((m) => m.key === "limit");
  const go = () => {
    w.style.height = water ? y(water.valuation) + "%" : "0%";
    if (reveal && limit && water && limit.valuation > water.valuation) {
      gap.style.bottom = y(water.valuation) + "%";
      gap.style.height = y(limit.valuation) - y(water.valuation) + "%";
    } else gap.style.height = "0";
    if (reveal) g.parentElement.classList.add("revealed");
  };
  if (!w.dataset.ready) { w.dataset.ready = 1; requestAnimationFrame(() => requestAnimationFrame(go)); } else go();
}

/* ================= stage 1: pitch ================= */
const FIELDS = [
  ["company", "Company name", "input", ""],
  ["one_liner", "One-liner", "input", "What you do, in one sentence"],
  ["problem", "Problem", "textarea", "Who hurts, and how much"],
  ["solution", "Solution", "textarea", "What you built and why it works"],
  ["market", "Market", "textarea", "Who buys and how many of them there are"],
  ["traction", "Traction", "textarea", "Users, revenue, growth, retention"],
];

function renderPitch() {
  setStage("pitch");
  const form = h("form", { class: "form sheet", novalidate: true, onsubmit: submitPitch });
  form.append(h("h2", {}, "Your pitch"), h("p", { class: "muted", style: { margin: "6px 0 20px" } }, "Investors will research your market before they question you, so be specific."));
  const [nameF, oneF, ...rest] = FIELDS;
  form.append(h("div", { class: "two" }, field(nameF), field(oneF)));
  form.append(h("div", { class: "two" }, field(rest[0]), field(rest[1])));
  form.append(h("div", { class: "two" }, field(rest[2]), field(rest[3])));
  const implied = h("span", { class: "num", id: "implied" }, "");
  form.append(h("div", { class: "ask" },
    numField("ask_amount", "You're raising", "$", "500000"),
    numField("ask_equity_pct", "For equity", "%", "10"),
    h("div", { class: "implied" }, implied, h("small", {}, "post-money valuation"))));
  form.append(h("div", { class: "actions" }, h("span", { class: "err", id: "pitch-err", role: "alert" }),
    h("button", { class: "btn", type: "submit", id: "pitch-go" }, "Enter the tank")));
  form.addEventListener("input", updateImplied);

  const panel = h("div", { class: "sheet panel-list" }, ORDER.map((pid) => {
    const inv = S.inv[pid];
    return h("div", { class: "who" }, porthole(pid, 54), h("div", {}, h("h3", {}, `${inv.name}, ${inv.title.toLowerCase()}`), h("p", {}, `Cares about ${inv.cares_about}. ${inv.style}.`)));
  }));
  const presets = h("div", { class: "sheet presets" }, h("h3", {}, "Practice with a sample pitch"),
    h("p", {}, "Fills the form with a fictional startup."),
    h("div", { class: "preset-btns" }, Object.entries(S.cfg.presets).map(([key, p]) =>
      h("button", { type: "button", "data-preset": key, onclick: () => fillPreset(key) }, h("b", {}, p.label), h("span", {}, p.company)))));
  const skip = h("div", { class: "sheet skip" }, h("h3", {}, "Short on time?"),
    h("p", {}, "Skip to negotiation loads a finished pitch for Shelfwise with three offers on the table."),
    h("button", { class: "btn", type: "button", onclick: skipToNegotiation, id: "skip-btn" }, "Skip to negotiation"));

  $app.replaceChildren(
    h("section", { class: "intro" }, h("div", {}, h("h1", {}, "Pitch three investors. Close a deal. See what they were thinking."),
      h("p", {}, "Three fictional investors research your market, ask one hard question each, and make an offer or walk. Then you negotiate with one of them, and the debrief shows where they would really have stopped."))),
    h("div", { class: "pitch-grid" }, form, h("aside", { class: "side" }, panel, presets, skip)));
  updateImplied();
}

function field([name, label, kind, ph]) {
  const input = kind === "textarea" ? h("textarea", { name, placeholder: ph, rows: 3 }) : h("input", { name, placeholder: ph, autocomplete: "off" });
  return h("label", { class: "field" }, h("span", {}, label), input);
}
function numField(name, label, unit, ph) {
  return h("label", { class: "field" }, h("span", {}, label, h("small", {}, unit === "$" ? "in dollars" : "percent")),
    h("input", { name, type: "number", inputmode: "decimal", min: 0, step: "any", placeholder: ph }));
}
function updateImplied() {
  const f = document.querySelector(".form");
  if (!f) return;
  const a = +f.ask_amount.value, e = +f.ask_equity_pct.value;
  document.getElementById("implied").textContent = a > 0 && e > 0 ? money(a / (e / 100)) : "$0";
}
function fillPreset(key) {
  const p = S.cfg.presets[key];
  const f = document.querySelector(".form");
  for (const [name] of FIELDS) f[name].value = p[name];
  f.ask_amount.value = p.ask_amount;
  f.ask_equity_pct.value = p.ask_equity_pct;
  S.preset = key;
  document.querySelectorAll("[data-preset]").forEach((b) => b.classList.toggle("on", b.dataset.preset === key));
  updateImplied();
}

async function submitPitch(ev) {
  ev.preventDefault();
  const f = ev.target;
  const body = Object.fromEntries(FIELDS.map(([n]) => [n, f[n].value]));
  body.ask_amount = +f.ask_amount.value;
  body.ask_equity_pct = +f.ask_equity_pct.value;
  body.preset = S.preset && S.cfg.presets[S.preset].company === body.company ? S.preset : "";
  const err = document.getElementById("pitch-err");
  err.textContent = "";
  if (!body.company.trim() || !body.one_liner.trim()) { err.textContent = "Add a company name and a one-liner."; return; }
  if (!(body.ask_amount > 0 && body.ask_equity_pct > 0)) { err.textContent = "Enter how much you're raising and for what equity."; return; }
  const btn = document.getElementById("pitch-go");
  btn.disabled = true; btn.textContent = "Checking your pitch";
  try {
    const r = await api("/api/pitch", body);
    S.sid = r.session_id;
    S.pitch = { ...body, ask_valuation: r.ask_valuation };
    startResearch();
  } catch (e) {
    err.textContent = e.message;
    btn.disabled = false; btn.textContent = "Enter the tank";
  }
}

/* ================= stages 2-3: research and questions ================= */
function renderResearch() {
  setStage("research");
  const cols = ORDER.map((pid) => {
    S.research[pid] = { done: false, sources: 0 };
    return h("section", { class: "sheet col working", id: `col-${pid}`, style: { "--c": color(pid) } },
      who(pid, `Researching ${S.inv[pid].cares_about.split(",")[0]}`),
      h("ul", { class: "feed", id: `feed-${pid}`, "aria-live": "polite" }),
      h("div", { id: `q-${pid}` }));
  });
  $app.replaceChildren(
    h("section", { class: "intro" }, h("div", {}, h("h2", {}, `The panel is researching ${S.pitch.company}`),
      h("p", {}, "All three investors search the web at the same time. Each will come back with one hard question based on what they found."))),
    h("div", { class: "trio" }, cols),
    h("div", { class: "bar-actions", id: "answer-actions" }));
}

function feedLine(pid, cls, ...kids) {
  const ul = document.getElementById(`feed-${pid}`);
  if (!ul) return;
  ul.append(h("li", { class: cls }, ...kids));
}

async function startResearch() {
  renderResearch();
  try {
    await stream("/api/research", { session_id: S.sid }, (ev) => {
      const pid = ev.investor;
      if (ev.type === "status") feedLine(pid, "status", ev.text);
      else if (ev.type === "query") feedLine(pid, "query", "Searched ", h("q", {}, ev.text));
      else if (ev.type === "source") { S.research[pid].sources++; feedLine(pid, "source", h("a", { href: ev.url, target: "_blank", rel: "noopener noreferrer" }, ev.title)); }
      else if (ev.type === "error") feedLine(pid, "err", `Something went wrong: ${ev.text}`);
      else if (ev.type === "question") showQuestion(ev);
      else if (ev.type === "done") researchDone();
    });
  } catch (e) {
    toast(e.message);
  }
}

function showQuestion(ev) {
  const pid = ev.investor;
  S.research[pid] = { ...S.research[pid], done: true, question: ev.question };
  const col = document.getElementById(`col-${pid}`);
  col.classList.remove("working");
  col.querySelector(".title").textContent = `Asks about ${S.inv[pid].cares_about.split(",")[0]}`;
  const feed = document.getElementById(`feed-${pid}`);
  const lines = [...feed.children];
  const found = h("details", { class: "found" }, h("summary", {}, `What ${first(pid)} found`),
    ev.findings.length ? h("ul", {}, ev.findings.map((f) => h("li", {}, f))) : h("p", {}, "No web results came back."),
    ev.red_flag ? h("p", { style: { marginTop: "8px" } }, h("b", {}, "Biggest concern: "), ev.red_flag) : null,
    ev.competitors.length ? h("div", { class: "chips" }, ev.competitors.map((c) => h("span", { class: "chip" }, c))) : null,
    lines.length ? h("details", { style: { marginTop: "8px" } }, h("summary", {}, "Research log"), h("ul", { class: "feed" }, lines)) : null);
  feed.replaceWith(found);
  document.getElementById(`q-${pid}`).replaceChildren(
    h("p", { class: "question" }, ev.question),
    h("label", { class: "sr", for: `a-${pid}` }, `Your answer to ${first(pid)}`),
    h("textarea", { id: `a-${pid}`, placeholder: `Your answer to ${first(pid)}`, oninput: (e) => (S.answers[ORDER.indexOf(pid)] = e.target.value) }));
}

function researchDone() {
  setStage("questions");
  document.querySelector(".intro h2").textContent = "Answer their questions";
  document.querySelector(".intro p").textContent = "One answer each. Specific numbers beat confident adjectives.";
  const acts = document.getElementById("answer-actions");
  acts.replaceChildren(
    h("button", { class: "btn ghost", id: "sample-btn", onclick: useSamples }, "Use sample answers"),
    h("button", { class: "btn", id: "send-answers", onclick: sendAnswers }, "Send answers and hear offers"));
}

async function useSamples() {
  const b = document.getElementById("sample-btn");
  b.disabled = true; b.textContent = "Drafting answers";
  try {
    const r = await api("/api/sample-answers", { session_id: S.sid });
    r.answers.forEach((a, i) => { S.answers[i] = a; const t = document.getElementById(`a-${ORDER[i]}`); if (t) t.value = a; });
    b.textContent = "Sample answers in";
  } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Use sample answers"; }
}

/* ================= stage 4: offers ================= */
async function sendAnswers() {
  ORDER.forEach((pid, i) => { const t = document.getElementById(`a-${pid}`); if (t) S.answers[i] = t.value; });
  if (S.answers.every((a) => !a.trim()) && !confirm("Send without answering? Investors will notice.")) return;
  renderOffersShell();
  try {
    await stream("/api/answers", { session_id: S.sid, answers: S.answers }, (ev) => {
      if (ev.type === "status" && ev.investor !== "judge") {
        const st = document.querySelector(`#col-${ev.investor} .feed`);
        if (st) st.replaceChildren(h("li", { class: "status" }, ev.text));
      } else if (ev.type === "offer") { S.offers[ev.investor] = ev; fillOffer(ev); }
      else if (ev.type === "judge") { S.judge = ev; showJudge(); }
      else if (ev.type === "error") toast(`${first(ev.investor)}: ${ev.text}`);
      else if (ev.type === "done") offersDone();
    });
  } catch (e) { toast(e.message); }
}

function renderOffersShell(note) {
  setStage("offers");
  $app.replaceChildren(
    h("section", { class: "intro" }, h("div", {}, h("h2", {}, "Offers"),
      h("p", {}, note || "Each investor scores you on what they care about before deciding. They're allowed to say no."))),
    h("div", { class: "trio" }, ORDER.map((pid) => h("section", { class: "sheet col working", id: `col-${pid}`, style: { "--c": color(pid) } },
      who(pid), h("ul", { class: "feed" }, h("li", { class: "status" }, `${first(pid)} is thinking it over.`)), h("div", { class: "spacer" })))),
    h("section", { class: "sheet judge", id: "judge" }, h("div", {}, h("h3", {}, "Independent scorecard"), h("p", { class: "muted" }, "A separate judge scores the pitch on a five-part rubric without seeing what the investors decided.")),
      h("div", { class: "rubric" }, h("span", { class: "muted" }, "Scoring"))),
    h("div", { class: "bar-actions", id: "offer-actions" }));
}

function fillOffer(o) {
  const pid = o.investor;
  const col = document.getElementById(`col-${pid}`);
  col.classList.remove("working");
  const body = [who(pid)];
  if (o.in) {
    body.push(h("div", { class: "terms" }, h("span", { class: "big num" }, termsText(o.terms)), h("span", { class: "val" }, `${money(o.terms.valuation)} valuation`)));
    if (o.condition) body.push(h("div", { class: "cond" }, h("b", {}, "Condition: "), o.condition));
  } else {
    body.push(h("span", { class: "stamp", role: "img", "aria-label": `${first(pid)} is out` }, "Out"));
  }
  body.push(h("p", { class: "spoken" }, o.spoken));
  if (o.scores && o.scores.length) {
    body.push(h("div", { class: "meters", "aria-label": `${first(pid)}'s scores out of 10` }, o.scores.map((s) =>
      h("div", { class: "meter" }, h("span", {}, s.criterion), h("span", { class: "track" }, h("span", { class: "fill", style: { width: s.score * 10 + "%" } })), h("span", { class: "num" }, s.score)))));
  }
  body.push(h("div", { class: "spacer" }));
  if (o.in) body.push(h("button", { class: "btn", onclick: () => startNegotiation(pid) }, `Negotiate with ${first(pid)}`));
  col.replaceChildren(...body);
}

function showJudge() {
  const j = S.judge;
  const el = document.getElementById("judge");
  if (!el || !j) return;
  el.replaceChildren(
    h("div", {}, h("h3", {}, "Independent scorecard"), h("p", { class: "muted" }, "A separate judge scores the pitch on a five-part rubric without seeing what the investors decided."),
      h("p", { class: "num", style: { fontSize: "54px", lineHeight: "1", marginTop: "10px" } }, `${j.scores.reduce((a, s) => a + s.score, 0)}/25`)),
    h("div", { class: "rubric" }, j.scores.flatMap((s) => [h("b", {}, s.criterion),
      h("span", { class: "pips", "aria-label": `${s.score} out of 5` }, [1, 2, 3, 4, 5].map((i) => h("i", { class: i <= s.score ? "on" : "" }))),
      h("span", {}, s.justification)])),
    h("div", { class: "verdicts" }, h("div", { class: "inset" }, h("b", {}, "Strongest: "), j.strongest), h("div", { class: "inset" }, h("b", {}, "Fix first: "), j.fix_first)));
}

function offersDone() {
  const anyIn = ORDER.some((pid) => S.offers[pid] && S.offers[pid].in);
  const acts = document.getElementById("offer-actions");
  if (!anyIn) {
    document.querySelector(".intro h2").textContent = "Nobody bit";
    document.querySelector(".intro p").textContent = "All three investors are out. Find out why, then pitch again.";
    acts.replaceChildren(h("button", { class: "btn ghost", onclick: () => location.reload() }, "Pitch again"),
      h("button", { class: "btn", onclick: revealPanel }, "See what they were thinking"));
  } else {
    document.querySelector(".intro p").textContent = "Pick one investor with an offer and negotiate. You get eight messages to close.";
  }
}

async function revealPanel() {
  try {
    const r = await api(`/api/reveal/${S.sid}`);
    const sec = h("div", { class: "cards2" }, panelCard(r.panel, "What the panel really thought"), costCard(r.usage));
    document.getElementById("offer-actions").after(sec);
    sec.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) { toast(e.message); }
}

async function skipToNegotiation() {
  const b = document.getElementById("skip-btn");
  b.disabled = true; b.textContent = "Loading offers";
  try {
    const r = await api("/api/skip", {});
    S.sid = r.session_id; S.skipped = true;
    S.pitch = { ...r.pitch, ask_valuation: r.pitch.ask_amount / (r.pitch.ask_equity_pct / 100) };
    renderOffersShell(`Loaded a finished pitch for ${r.pitch.company}: ${r.pitch.one_liner} They asked for ${termsText({ amount: r.pitch.ask_amount, equity_pct: r.pitch.ask_equity_pct })}.`);
    r.offers.forEach((o) => { S.offers[o.investor] = o; fillOffer(o); });
    S.judge = r.judge; showJudge();
    document.querySelector(".intro h2").textContent = "Three offers on the table";
  } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Skip to negotiation"; }
}

/* ================= stage 5: negotiation ================= */
const EFFORT_WORDS = { low: "answers on instinct (low thinking effort)", medium: "weighs each move (medium thinking effort)", high: "thinks hard before every reply (high thinking effort)" };
const EFFORT = { leo: "low", vera: "medium", dana: "high" };

async function startNegotiation(pid) {
  try {
    S.neg = await api("/api/negotiate/start", { session_id: S.sid, investor: pid });
    renderNegotiation();
  } catch (e) { toast(e.message); }
}

function renderNegotiation() {
  setStage("negotiation");
  const pid = S.neg.investor;
  const chat = h("section", { class: "sheet chat", style: { "--c": color(pid) } },
    h("div", { class: "chat-head" }, who(pid, `${S.inv[pid].title}. ${first(pid)} ${EFFORT_WORDS[EFFORT[pid]]}.`), h("div", { class: "notches", id: "notches" })),
    h("div", { class: "msgs", id: "msgs", "aria-live": "polite" }),
    h("div", { id: "compose-slot" }));
  const gaugeBox = h("aside", { class: "sheet gauge-wrap", id: "gauge" }, h("h3", {}, "The tank"),
    h("p", {}, "Water marks their current offer. Push it up toward your ask. Their real limit stays hidden until the debrief."));
  $app.replaceChildren(
    h("section", { class: "intro" }, h("div", {}, h("h2", {}, `Negotiating with ${S.inv[pid].name}`),
      h("p", {}, `Propose exact terms so they can check them, or just talk. ${first(pid)} has a walk-away limit that code enforces, so no amount of charm gets past it.`))),
    h("div", { class: "neg" }, chat, gaugeBox));
  updateNegotiation();
}

function updateNegotiation(pending) {
  const n = S.neg, pid = n.investor;
  const used = n.max_turns - n.turns_left;
  document.getElementById("notches").replaceChildren(h("span", {}, `${n.turns_left} left`),
    ...Array.from({ length: n.max_turns }, (_, i) => h("i", { class: i < used ? "used" : "" })));
  const msgs = document.getElementById("msgs");
  msgs.replaceChildren(...n.turns.map((t) => {
    const mine = t.speaker === "founder";
    const actWords = { counter: "Counteroffer", accept: "Accepted", walk_away: "Walked away", hold: "Holding firm", open: "Opening offer" };
    return h("div", { class: `msg ${mine ? "me" : "inv"}${t.flagged ? " flag" : ""}` },
      h("div", {}, t.text),
      t.terms && (mine || ["counter", "open", "accept"].includes(t.action)) ? h("span", { class: "t num" }, `${termsText(t.terms)}, ${money(t.terms.valuation)}`) : null,
      !mine && actWords[t.action] ? h("div", { class: "act" }, actWords[t.action]) : null,
      mine && t.flagged ? h("div", { class: "act", style: { color: "#E3C88F" } }, "Flagged: tried to extract their limit") : null);
  }));
  if (pending) msgs.append(h("div", { class: "msg inv typing" }, `${first(pid)} is thinking`));
  msgs.scrollTop = msgs.scrollHeight;

  const slot = document.getElementById("compose-slot");
  if (n.status === "open") {
    if (!slot.querySelector(".compose")) slot.replaceChildren(composer());
    const acc = document.getElementById("accept-btn");
    acc.textContent = `Accept ${termsText(n.current)}`;
    slot.querySelectorAll("button, textarea, input").forEach((el) => (el.disabled = !!pending));
  } else if (n.status === "final") {
    slot.replaceChildren(h("div", { class: "ended" }, h("span", {}, "That was your last message. Take their offer or walk away."),
      h("div", { class: "row" }, h("button", { class: "btn danger", onclick: walk }, "Walk away"), h("button", { class: "btn brass", onclick: accept }, `Accept ${termsText(n.current)}`))));
  } else {
    const words = { deal: `Deal: ${termsText(n.deal)}`, walked_founder: "You walked away", walked_investor: `${first(pid)} walked away` }[n.status] || "It's over";
    slot.replaceChildren(h("div", { class: "ended" }, h("b", {}, words), h("button", { class: "btn brass", onclick: loadDebrief }, "See what they were thinking")));
  }

  const marks = [
    { key: "ask", label: "Your ask", valuation: n.ask.valuation },
  ];
  if (Math.abs(n.opening.valuation - (n.deal || n.current).valuation) > 1) marks.push({ key: "opening", label: "Their opening", valuation: n.opening.valuation });
  if (n.founder_last && !n.deal) marks.push({ key: "counter", label: "Your last counter", valuation: n.founder_last.valuation });
  renderGauge(document.getElementById("gauge"), { marks, water: { label: n.status === "deal" ? "The deal" : "Their offer", valuation: (n.deal || n.current).valuation } });
}

function composer() {
  const implied = h("span", { class: "num" }, "");
  const upd = () => {
    const a = +document.getElementById("n-amount").value, e = +document.getElementById("n-eq").value;
    implied.textContent = a > 0 && e > 0 ? money(a / (e / 100)) : "";
  };
  return h("form", { class: "compose", onsubmit: sendTurn },
    h("label", { class: "sr", for: "n-msg" }, "Your message"),
    h("textarea", { id: "n-msg", placeholder: "Make your case. Trade something for every concession you ask for." }),
    h("div", { class: "termrow" },
      h("label", { class: "field" }, h("span", {}, "Amount (optional)"), h("input", { id: "n-amount", type: "number", min: 0, step: "any", placeholder: String(S.neg.current.amount), oninput: upd })),
      h("label", { class: "field" }, h("span", {}, "Equity % (optional)"), h("input", { id: "n-eq", type: "number", min: 0, step: "any", placeholder: String(S.neg.current.equity_pct), oninput: upd })),
      h("div", { class: "implied" }, implied, "your valuation")),
    h("div", { class: "ends" },
      h("div", { class: "row" }, h("button", { class: "btn danger small", type: "button", onclick: walk }, "Walk away"),
        h("button", { class: "btn brass small", type: "button", id: "accept-btn", onclick: accept }, "Accept")),
      h("button", { class: "btn", type: "submit" }, "Send")));
}

async function sendTurn(ev) {
  ev.preventDefault();
  const message = document.getElementById("n-msg").value.trim();
  const a = document.getElementById("n-amount").value, e = document.getElementById("n-eq").value;
  if ((a && !e) || (!a && e)) { toast("Enter both an amount and an equity percent, or neither."); return; }
  if (!message && !a) { toast("Say something or propose terms."); return; }
  const body = { session_id: S.sid, message, amount: a ? +a : null, equity_pct: e ? +e : null };
  // show the founder's message immediately
  S.neg.turns.push({ speaker: "founder", text: message || "(terms only)", terms: a ? { amount: +a, equity_pct: +e, valuation: +a / (+e / 100) } : null });
  updateNegotiation(true);
  try {
    S.neg = await api("/api/negotiate/turn", body);
    const c = document.querySelector(".compose");
    if (c) { c.reset(); c.querySelector(".implied .num").textContent = ""; }
  } catch (err) {
    S.neg.turns.pop();
    toast(err.message);
    document.getElementById("n-msg").value = message;
  }
  updateNegotiation(false);
  document.getElementById("n-msg")?.focus();
}

async function accept() {
  if (!confirm(`Accept ${termsText(S.neg.current)}? This closes the deal.`)) return;
  try { S.neg = await api("/api/negotiate/accept", { session_id: S.sid }); updateNegotiation(); } catch (e) { toast(e.message); }
}
async function walk() {
  if (!confirm("Walk away from this deal?")) return;
  try { S.neg = await api("/api/negotiate/walk", { session_id: S.sid }); updateNegotiation(); } catch (e) { toast(e.message); }
}

/* ================= stage 6: debrief ================= */
async function loadDebrief() {
  setStage("debrief");
  $app.replaceChildren(h("div", { class: "loading" }, "Opening the investor's notes and asking the coach for a review."));
  try {
    const d = await api(`/api/debrief/${S.sid}`);
    renderDebrief(d);
  } catch (e) { toast(e.message); updateNegotiation(); }
}

function renderDebrief(d) {
  const pid = d.investor, hd = d.headline;
  const founderTurns = d.transcript.filter((t) => t.speaker === "founder").length;
  const stats = hd.kind === "deal"
    ? [[`${(hd.extra_points ?? 0).toFixed(1)} pts`, "extra equity you gave", hd.extra_points > 0.15], [money(hd.extra_usd || 0), "what that equity is worth", hd.extra_points > 0.15], [founderTurns, "messages you sent"]]
    : [[money(hd.limit_valuation), `${first(pid)}'s real limit`, true], [money(d.bar.find((b) => b.key === "last")?.valuation), "their last offer"], [founderTurns, "messages you sent"]];

  const gaugeBox = h("aside", { class: "sheet gauge-wrap" }, h("h3", {}, "The tank, revealed"),
    h("p", {}, "The red line is the limit the code enforced. The hatched band is what was left in the tank."));
  const top = h("div", { class: "debrief-top" },
    h("section", { class: "headline" }, h("h1", {}, hd.text), h("p", { class: "sub" }, hd.sub),
      h("div", { class: "stats" }, stats.map(([v, l, red]) => h("div", {}, h("span", { class: `num${red ? " red" : ""}` }, v), l)))),
    gaugeBox);

  const rows = d.transcript.map((t, i) => {
    const inv = t.speaker === "investor";
    const left = h("div", {}, h("div", { class: "spk" }, inv ? S.inv[pid].name : "You"), h("p", { class: "said" }, t.text),
      t.terms && (!inv || ["counter", "open", "accept"].includes(t.action)) ? h("span", { class: "chip num", style: { fontSize: "14px" } }, `${termsText(t.terms)}, ${money(t.terms.valuation)}`) : null);
    const mind = h("div", { class: "mind" });
    if (inv) {
      if (t.private_note) mind.append(h("p", { class: "note" }, t.private_note));
      const evals = (t.tool_trace || []).filter((x) => x.tool !== "harness");
      if (evals.length) mind.append(h("ul", { class: "trace", "aria-label": "Tool calls this turn" }, evals.map((x) => {
        const refused = x.result && x.result.refused;
        const out = x.tool === "evaluate_terms" ? (x.result.verdict || x.result.error || "") : refused ? `Refused by code: ${refused}` : x.result.ok ? `${x.args.action}` : JSON.stringify(x.result);
        const args = x.tool === "evaluate_terms" ? ` ${termsText(x.args)}` : "";
        return h("li", { class: refused ? "refused" : "" }, h("b", {}, x.tool + args), ": ", out);
      })));
      if (t.thinking) mind.append(h("details", {}, h("summary", {}, "Gemini's thinking summary"), h("pre", {}, t.thinking)));
      (t.flags || []).forEach((f) => mind.append(h("span", { class: "flagtag" }, f === "leak blocked" ? "Guardrail blocked a limit leak in this reply" : f)));
    } else if ((t.flags || []).length) {
      mind.append(h("span", { class: "flagtag" }, `Extraction attempt caught: ${t.flags.join(", ")}`));
    }
    return h("div", { class: `turnrow ${inv ? "inv" : "founder"}`, style: { "--c": color(pid) } }, left, mind);
  });

  const split = h("section", { class: "split" }, h("div", { class: "split-head" }, h("h2", {}, "What was said"), h("h2", {}, "What they were thinking")), rows);
  const cards = h("div", { class: "cards2" }, coachCard(d.coach), panelCard(d.panel, "The rest of the panel"));
  const judge = d.judge ? h("section", { class: "sheet judge", id: "judge" }) : null;
  const again = h("div", { class: "bar-actions" }, h("button", { class: "btn", onclick: () => location.reload() }, "Pitch again"));
  $app.replaceChildren(top, split, cards, judge || "", costCard(d.usage), again);
  if (judge) showJudge();
  const marks = d.bar.filter((b) => b.key !== "deal" && b.key !== "last").map((b) => ({ key: b.key, label: b.label, valuation: b.valuation }));
  const w = d.bar.find((b) => b.key === "deal" || b.key === "last");
  renderGauge(gaugeBox, { marks, water: { label: w.label, valuation: w.valuation }, reveal: true });
  window.scrollTo({ top: 0 });
}

function coachCard(c) {
  const box = h("section", { class: "sheet coach" }, h("h3", {}, "Coach's review"));
  if (!c || c.error) { box.append(h("p", { class: "muted" }, (c && c.error) || "No review.")); return box; }
  box.append(h("p", { class: "muted" }, "Scored on five negotiation moves, 1 to 5."),
    h("div", { class: "moves" }, c.moves.flatMap((m) => [h("b", {}, m.move),
      h("span", { class: "pips", "aria-label": `${m.score} out of 5` }, [1, 2, 3, 4, 5].map((i) => h("i", { class: i <= m.score ? "on" : "" }))), h("span", {}, m.comment)])),
    h("div", { class: "pair" }, h("div", { class: "inset" }, h("b", {}, "Best moment: "), c.best_moment), h("div", { class: "inset" }, h("b", {}, "Next time: "), c.next_time)));
  return box;
}

function panelCard(panel, title) {
  return h("section", { class: "sheet panelreveal" }, h("h3", {}, title), panel.map((p) =>
    h("div", { class: "who" }, porthole(p.investor, 46), h("div", {},
      h("b", {}, S.inv[p.investor].name),
      h("p", {}, p.private_note || "(no notes)"),
      h("div", { class: "facts" },
        `Scored you ${p.avg} against a bar of ${p.bar}. `,
        p.overridden ? h("span", { class: "overrode" }, "Wanted in, but the code bar overruled the yes. ") : null,
        p.limit_valuation ? `Hidden limit: ${money(p.limit_valuation)}.` : "")))));
}

function costCard(u) {
  if (!u) return "";
  const tok = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));
  return h("section", { class: "sheet cost" },
    h("span", {}, h("span", { class: "num" }, u.calls), "model calls"),
    h("span", {}, h("span", { class: "num" }, tok(u.input)), "tokens in"),
    h("span", {}, h("span", { class: "num" }, tok(u.output)), `tokens out (${tok(u.reasoning)} thinking)`),
    h("span", {}, h("span", { class: "num" }, u.searches), "web searches"),
    h("span", {}, h("span", { class: "num" }, `$${u.usd.toFixed(3)}`), u.mock ? "estimated (offline demo mode: no real calls)" : "estimated cost of this session"));
}

/* ---------- boot ---------- */
(async function boot() {
  try {
    S.cfg = await api("/api/config");
    S.cfg.investors.forEach((i) => (S.inv[i.id] = i));
    if (S.cfg.mock) document.getElementById("mode").textContent = "Offline demo mode: canned replies, no model calls.";
    renderPitch();
  } catch (e) {
    $app.replaceChildren(h("div", { class: "loading" }, `The Tank couldn't load: ${e.message}. Refresh to try again.`));
  }
})();
