/* The Tank: one page, six stages. Vanilla JS, no build step. */

const S = {
  cfg: null, inv: {}, sid: null, stage: "pitch", preset: "", pitch: null,
  research: {}, offers: {}, judge: null, answers: ["", "", ""], neg: null,
};
const ORDER = ["leo", "vera", "dana"];
const STAGES = ["pitch", "research", "questions", "offers", "negotiation", "debrief"];
const STAGE_NAMES = { pitch: "Pitch", research: "Research", questions: "Questions", offers: "Offers", negotiation: "Negotiation", debrief: "Debrief" };
const $app = document.getElementById("app");

/* ---------- tiny helpers ---------- */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") {
      for (const [p, val] of Object.entries(v)) p.startsWith("--") ? el.style.setProperty(p, val) : (el.style[p] = val);
    } else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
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
const color = (pid) => (S.inv[pid] ? S.inv[pid].color : "#15171C");
const dots = () => h("span", { class: "dots", "aria-hidden": "true" }, h("i"), h("i"), h("i"));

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
  const at = STAGES.indexOf(stage);
  document.querySelectorAll("#rail li").forEach((li) => {
    const i = STAGES.indexOf(li.dataset.stage);
    li.className = i < at ? "done" : i === at ? "now" : "";
  });
  document.getElementById("step-label").replaceChildren(`Step ${at + 1} of 6 `, h("b", {}, STAGE_NAMES[stage]));
  document.querySelector(".mark i").style.height = `${20 + at * 14}%`;
  window.scrollTo({ top: 0 });
}

/* ---------- avatars ---------- */
function avatar(pid, size = "") {
  const letter = S.inv[pid] ? S.inv[pid].name[0] : "J";
  return h("span", { class: `avatar ${size}`, style: { "--c": color(pid) }, "aria-hidden": "true" }, letter);
}
function who(pid, sub, size = "") {
  const inv = S.inv[pid];
  return h("div", { class: "who" }, avatar(pid, size),
    h("div", {}, h("h3", {}, inv ? inv.name : "The judge"), h("div", { class: "sub" }, sub ?? (inv ? inv.title : "Independent scorecard"))));
}

/* ---------- the deal bar ---------- */
function renderDealBar(host, { marks, water, reveal }) {
  let d = host.querySelector(".dealbar");
  if (!d) {
    d = h("div", { class: "dealbar" }, h("div", { class: "track" }, h("div", { class: "fill" }), h("div", { class: "gap" })));
    host.append(d);
  }
  const track = d.querySelector(".track");
  const shown = marks.filter((m) => reveal || m.key !== "limit");
  const top = Math.max(...shown.map((m) => m.valuation), water ? water.valuation : 0) * 1.12;
  const x = (v) => Math.max(0, Math.min(98, (v / top) * 100));

  // Label placement: water below the bar, everything else above unless it would collide.
  const tags = [...(water ? [{ key: "water", label: water.label, valuation: water.valuation, side: "down" }] : []),
    ...marks.map((m) => ({ ...m, side: m.key === "opening" ? "down" : "up" }))].map((t) => ({ ...t, x: x(t.valuation), lx: x(t.valuation) }));
  for (const side of ["up", "down"]) {
    const row = tags.filter((t) => t.side === side).sort((a, b) => a.x - b.x);
    for (let i = 0; i < row.length; i++) {
      row[i].lx = Math.max(row[i].lx, 7, i ? row[i - 1].lx + 15 : 0);
    }
    for (let i = row.length - 1; i >= 0; i--) {
      row[i].lx = Math.min(row[i].lx, 93, i < row.length - 1 ? row[i + 1].lx - 15 : 100);
    }
  }

  const keep = new Set(tags.map((t) => t.key));
  d.querySelectorAll(".pin, .tag").forEach((el) => !keep.has(el.dataset.key) && el.remove());
  for (const t of tags) {
    if (t.key !== "water") {
      let p = track.querySelector(`.pin[data-key="${t.key}"]`);
      if (!p) { p = h("div", { class: `pin k-${t.key}`, "data-key": t.key }); track.append(p); }
      p.style.left = t.x + "%";
    }
    let g = d.querySelector(`.tag[data-key="${t.key}"]`);
    if (!g) { g = h("div", { "data-key": t.key }); d.append(g); }
    g.className = `tag k-${t.key} ${t.side}`;
    g.replaceChildren(h("b", {}, money(t.valuation)), t.label);
    g.style.left = t.lx + "%";
  }
  // On narrow screens the floating tags would collide, so CSS swaps them for this legend.
  let legend = d.querySelector(".legend");
  if (!legend) { legend = h("ul", { class: "legend" }); d.append(legend); }
  legend.replaceChildren(...[...tags].sort((a, b) => b.valuation - a.valuation)
    .filter((t) => reveal || t.key !== "limit")
    .map((t) => h("li", { class: `k-${t.key}` }, h("i"), h("span", {}, t.label), h("b", {}, money(t.valuation)))));
  const fill = track.querySelector(".fill"), gap = track.querySelector(".gap");
  const limit = marks.find((m) => m.key === "limit");
  const go = () => {
    fill.style.width = water ? x(water.valuation) + "%" : "0";
    if (reveal && limit && water && limit.valuation > water.valuation) {
      gap.style.left = x(water.valuation) + "%";
      gap.style.width = x(limit.valuation) - x(water.valuation) + "%";
    } else gap.style.width = "0";
    d.classList.toggle("revealed", !!reveal);
  };
  if (!fill.dataset.ready) { fill.dataset.ready = 1; requestAnimationFrame(() => requestAnimationFrame(go)); } else go();
}

/* ================= stage 1: pitch ================= */
const FIELDS = [
  ["company", "Company name", "input", "Shelfwise"],
  ["one_liner", "One-liner", "input", "What you do, in one sentence"],
  ["problem", "Problem", "textarea", "Who hurts, and how much"],
  ["solution", "Solution", "textarea", "What you built and why it works"],
  ["market", "Market", "textarea", "Who buys, and how many of them there are"],
  ["traction", "Traction", "textarea", "Users, revenue, growth, retention"],
];

function renderPitch() {
  setStage("pitch");
  const form = h("form", { class: "form card", novalidate: true, onsubmit: submitPitch, oninput: updateImplied });
  const grid = h("div", { class: "grid2" }, FIELDS.map(field));
  const implied = h("span", { class: "num", id: "implied" }, "$0");
  form.append(grid,
    h("div", { class: "askrow" },
      numField("ask_amount", "You're raising ($)", "500000"),
      numField("ask_equity_pct", "For equity (%)", "10"),
      h("div", { class: "valuation" }, implied, h("small", {}, "post-money valuation"))),
    h("div", { class: "form-foot" }, h("span", { class: "err", id: "pitch-err", role: "alert" }),
      h("button", { class: "btn blue", type: "submit", id: "pitch-go" }, "Enter the tank")));

  const panel = h("div", { class: "panel-note" }, h("span", { class: "panel-h" }, "Your panel today"),
    ORDER.map((pid) => h("div", { class: "bio" }, avatar(pid, "sm"),
      h("p", {}, h("b", {}, `${S.inv[pid].name}, ${S.inv[pid].title.toLowerCase()}. `), S.inv[pid].bio))));

  const quick = h("div", { class: "quick" },
    h("div", { class: "row" }, h("span", { class: "label" }, "Try a sample pitch:"),
      Object.entries(S.cfg.presets).map(([key, p]) =>
        h("button", { type: "button", class: "chip-btn", "data-preset": key, onclick: () => fillPreset(key) }, h("b", {}, p.label), h("span", {}, p.company)))),
    h("button", { class: "btn ghost small", type: "button", onclick: skipToNegotiation, id: "skip-btn", title: "Loads a finished pitch for Shelfwise with three offers" }, "Skip to negotiation"));

  $app.replaceChildren(
    h("section", { class: "hero" },
      h("div", {}, h("h1", {}, "Pitch three investors. Then see what they really thought."),
        h("p", {}, "They research your market, ask one hard question each, and make an offer or walk. Negotiate with one, and the debrief shows exactly where they would have stopped.")),
      panel),
    quick, form);
  updateImplied();
}

function field([name, label, kind, ph]) {
  const input = kind === "textarea" ? h("textarea", { name, placeholder: ph, rows: 3 }) : h("input", { name, placeholder: ph, autocomplete: "off" });
  return h("label", { class: "field" }, h("span", {}, label), input);
}
function numField(name, label, ph) {
  return h("label", { class: "field" }, h("span", {}, label), h("input", { name, type: "number", inputmode: "decimal", min: 0, step: "any", placeholder: ph }));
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
function intro(title, text) {
  return h("section", { class: "intro" }, h("h2", { id: "intro-h" }, title), h("p", { id: "intro-p" }, text));
}
function setIntro(title, text) {
  document.getElementById("intro-h").textContent = title;
  document.getElementById("intro-p").textContent = text;
}

function renderResearch() {
  setStage("research");
  const cols = ORDER.map((pid) => {
    S.research[pid] = { done: false };
    return h("section", { class: "card col working", id: `col-${pid}`, style: { "--c": color(pid) } },
      who(pid, `Looking into ${S.inv[pid].cares_about.split(",")[0]}`),
      h("div", { class: "status", id: `st-${pid}` }, dots(), h("span", {}, "Starting research")),
      h("div", { class: "searches", id: `qs-${pid}` }),
      h("div", { class: "sources", id: `src-${pid}` }),
      h("div", { id: `q-${pid}`, style: { display: "contents" } }));
  });
  $app.replaceChildren(
    intro(`Researching ${S.pitch.company}`, "All three investors search the web at once. Each comes back with one hard question."),
    h("div", { class: "trio" }, cols),
    h("div", { class: "actions", id: "answer-actions" }));
}

async function startResearch() {
  renderResearch();
  try {
    await stream("/api/research", { session_id: S.sid }, (ev) => {
      const pid = ev.investor;
      if (ev.type === "status") document.querySelector(`#st-${pid} span:last-child`)?.replaceChildren(ev.text);
      else if (ev.type === "query") document.getElementById(`qs-${pid}`)?.append(h("span", {}, "Searched ", h("q", {}, ev.text)));
      else if (ev.type === "source") document.getElementById(`src-${pid}`)?.append(h("a", { class: "src", href: ev.url, target: "_blank", rel: "noopener noreferrer" }, ev.title));
      else if (ev.type === "error") toast(`${first(pid)}: ${ev.text}`);
      else if (ev.type === "question") showQuestion(ev);
      else if (ev.type === "done") researchDone();
    });
  } catch (e) {
    toast(e.message);
  }
}

function showQuestion(ev) {
  const pid = ev.investor;
  S.research[pid] = { done: true, question: ev.question };
  const col = document.getElementById(`col-${pid}`);
  col.classList.remove("working");
  col.querySelector(".sub").textContent = `Asks about ${S.inv[pid].cares_about.split(",")[0]}`;
  const nSrc = document.getElementById(`src-${pid}`).children.length;
  const searches = document.getElementById(`qs-${pid}`);
  const sources = document.getElementById(`src-${pid}`);
  document.getElementById(`st-${pid}`).remove();
  const more = h("details", { class: "more" }, h("summary", {}, nSrc ? `What ${first(pid)} found in ${nSrc} sources` : `What ${first(pid)} found`),
    ev.findings.length ? h("ul", {}, ev.findings.map((f) => h("li", {}, f))) : h("p", {}, "No web results came back, so this question comes from the pitch alone."),
    ev.red_flag ? h("p", {}, h("b", {}, "Biggest concern: "), ev.red_flag) : null,
    searches.children.length ? searches : null, sources.children.length ? h("div", { style: { marginTop: "10px" } }, sources) : null);
  searches.remove(); sources.remove();
  document.getElementById(`q-${pid}`).replaceChildren(
    h("p", { class: "question" }, ev.question),
    more,
    h("label", { class: "sr", for: `a-${pid}` }, `Your answer to ${first(pid)}`),
    h("textarea", { id: `a-${pid}`, placeholder: `Your answer to ${first(pid)}`, oninput: (e) => (S.answers[ORDER.indexOf(pid)] = e.target.value) }));
}

function researchDone() {
  setStage("questions");
  setIntro("Answer their questions", "One answer each. Specific numbers beat confident adjectives.");
  document.getElementById("answer-actions").replaceChildren(
    h("button", { class: "btn ghost", id: "sample-btn", onclick: useSamples }, "Use sample answers"),
    h("button", { class: "btn blue", id: "send-answers", onclick: sendAnswers }, "Send answers"));
}

async function useSamples() {
  const b = document.getElementById("sample-btn");
  b.disabled = true; b.textContent = "Drafting answers";
  try {
    const r = await api("/api/sample-answers", { session_id: S.sid });
    r.answers.forEach((a, i) => { S.answers[i] = a; const t = document.getElementById(`a-${ORDER[i]}`); if (t) t.value = a; });
    b.textContent = "Sample answers added";
  } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Use sample answers"; }
}

/* ================= stage 4: offers ================= */
async function sendAnswers() {
  ORDER.forEach((pid, i) => { const t = document.getElementById(`a-${pid}`); if (t) S.answers[i] = t.value; });
  if (S.answers.every((a) => !a.trim()) && !confirm("Send without answering? Investors will notice.")) return;
  renderOffersShell();
  try {
    await stream("/api/answers", { session_id: S.sid, answers: S.answers }, (ev) => {
      if (ev.type === "status" && ev.investor !== "judge") document.querySelector(`#col-${ev.investor} .status span:last-child`)?.replaceChildren(ev.text);
      else if (ev.type === "offer") { S.offers[ev.investor] = ev; fillOffer(ev); }
      else if (ev.type === "judge") { S.judge = ev; showJudge(); }
      else if (ev.type === "error") toast(`${first(ev.investor)}: ${ev.text}`);
      else if (ev.type === "done") offersDone();
    });
  } catch (e) { toast(e.message); }
}

function renderOffersShell(text) {
  setStage("offers");
  $app.replaceChildren(
    intro("The offers", text || "Each investor scores you on what they care about, then decides. They're allowed to say no."),
    h("div", { class: "trio" }, ORDER.map((pid) => h("section", { class: "card col offer working", id: `col-${pid}`, style: { "--c": color(pid) } },
      who(pid), h("div", { class: "status" }, dots(), h("span", {}, `${first(pid)} is deciding`))))),
    h("section", { class: "card judge", id: "judge" }, h("div", {}, h("h3", {}, "Independent scorecard"), h("p", { class: "who-line" }, "Scoring the pitch")), h("div")),
    h("div", { class: "actions", id: "offer-actions" }));
}

function fillOffer(o) {
  const pid = o.investor;
  const col = document.getElementById(`col-${pid}`);
  col.classList.remove("working");
  col.classList.toggle("out", !o.in);
  const kids = [who(pid)];
  if (o.in) {
    kids.push(h("div", { class: "amount" }, money(o.terms.amount), h("span", { class: "for" }, ` for ${pct(o.terms.equity_pct)}`),
      h("small", {}, `${money(o.terms.valuation)} valuation`)));
    if (o.valuation_math) kids.push(h("div", { class: "math" }, h("span", {}, "How they priced it"), o.valuation_math));
    if (o.condition) kids.push(h("div", { class: "cond" }, h("b", {}, "Condition: "), o.condition));
  } else {
    kids.push(h("div", { class: "outword" }, "I'm out"));
  }
  kids.push(h("p", { class: "said" }, o.spoken));
  if (o.scores && o.scores.length) {
    kids.push(h("div", { class: "bars", "aria-label": `${first(pid)}'s scores out of 10` }, o.scores.map((s) =>
      h("div", { class: "bar" }, h("span", {}, s.criterion), h("span", { class: "t" }, h("span", { class: "f", style: { width: s.score * 10 + "%" } })), h("span", { class: "num" }, s.score)))));
  }
  kids.push(h("div", { class: "grow" }));
  if (o.in) kids.push(h("button", { class: "btn", onclick: () => startNegotiation(pid) }, `Negotiate with ${first(pid)}`));
  col.replaceChildren(...kids);
}

function showJudge() {
  const j = S.judge, el = document.getElementById("judge");
  if (!el || !j) return;
  const total = j.scores.reduce((a, s) => a + s.score, 0);
  el.replaceChildren(
    h("div", {}, h("h3", {}, "Independent scorecard"), h("div", { class: "total num", style: { marginTop: "10px" } }, total, h("small", {}, " / 25")),
      h("p", { class: "who-line" }, "A separate judge on a five-part rubric. It never sees the investors' decisions.")),
    h("div", {},
      h("div", { class: "rubric" }, j.scores.map((s) => h("div", { class: "rub", title: s.justification }, h("b", {}, s.criterion),
        h("span", { class: "segs", "aria-label": `${s.score} out of 5` }, [1, 2, 3, 4, 5].map((i) => h("i", { class: i <= s.score ? "on" : "" })))))),
      h("p", { class: "verdict" }, h("b", {}, "Fix first: "), j.fix_first),
      h("details", { class: "more" }, h("summary", {}, "Why these scores"),
        h("ul", {}, j.scores.map((s) => h("li", {}, h("b", {}, `${s.criterion}: `), s.justification))),
        h("p", {}, h("b", {}, "Strongest: "), j.strongest))));
}

function offersDone() {
  const anyIn = ORDER.some((pid) => S.offers[pid] && S.offers[pid].in);
  if (!anyIn) {
    setIntro("Nobody bit", "All three investors are out. See why, then pitch again.");
    document.getElementById("offer-actions").replaceChildren(h("button", { class: "btn ghost", onclick: () => location.reload() }, "Pitch again"),
      h("button", { class: "btn blue", onclick: revealPanel }, "See what they were thinking"));
  } else {
    setIntro("Pick your investor", "Negotiate with one investor who made an offer. You get eight messages to close.");
  }
}

async function revealPanel() {
  try {
    const r = await api(`/api/reveal/${S.sid}`);
    const sec = h("div", { class: "two", style: { marginTop: "18px" } }, panelCard(r.panel, "What the panel really thought"), costCard(r.usage));
    document.getElementById("offer-actions").after(sec);
    sec.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) { toast(e.message); }
}

async function skipToNegotiation() {
  const b = document.getElementById("skip-btn");
  b.disabled = true; b.textContent = "Loading offers";
  try {
    const r = await api("/api/skip", {});
    S.sid = r.session_id;
    S.pitch = { ...r.pitch, ask_valuation: r.pitch.ask_amount / (r.pitch.ask_equity_pct / 100) };
    renderOffersShell(`${r.pitch.company}: ${r.pitch.one_liner} The founder asked for ${termsText({ amount: r.pitch.ask_amount, equity_pct: r.pitch.ask_equity_pct })}. Pick an investor to negotiate with.`);
    r.offers.forEach((o) => { S.offers[o.investor] = o; fillOffer(o); });
    S.judge = r.judge; showJudge();
    document.getElementById("intro-h").textContent = "Three offers on the table";
  } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Skip to negotiation"; }
}

/* ================= stage 5: negotiation ================= */
const EFFORT_WORDS = { leo: "Answers on instinct (low thinking effort)", vera: "Weighs every move (medium thinking effort)", dana: "Thinks hard before each reply (high thinking effort)" };

async function startNegotiation(pid) {
  try {
    S.neg = await api("/api/negotiate/start", { session_id: S.sid, investor: pid });
    renderNegotiation();
  } catch (e) { toast(e.message); }
}

function renderNegotiation() {
  setStage("negotiation");
  const pid = S.neg.investor;
  $app.replaceChildren(h("div", { class: "neg", style: { "--c": color(pid) } },
    h("div", { class: "neg-head" }, who(pid, EFFORT_WORDS[pid], "lg"), h("div", { class: "turns", id: "turns" })),
    h("p", { class: "neg-tip" }, `Propose exact terms and watch for ${first(pid)}'s body language above each reply. It tells you how close you are to their limit, but they might be bluffing.`),
    h("section", { class: "card dealcard", id: "dealcard" }, h("div", { class: "offerline", id: "offerline" }), h("div", { class: "condline", id: "condline" })),
    h("section", { class: "card chat" }, h("div", { class: "msgs", id: "msgs", "aria-live": "polite" }), h("div", { id: "compose-slot" }))));
  updateNegotiation();
}

function updateNegotiation(pending) {
  const n = S.neg, pid = n.investor;
  const used = n.max_turns - n.turns_left;
  document.getElementById("turns").replaceChildren(h("span", {}, `${n.turns_left} messages left`),
    h("ol", {}, Array.from({ length: n.max_turns }, (_, i) => h("li", { class: i < used ? "used" : "" }))));
  const standing = n.deal || n.current;
  document.getElementById("offerline").replaceChildren(
    h("span", {}, n.deal ? "Deal closed at" : `${first(pid)}'s offer`), h("span", { class: "num" }, termsText(standing)),
    h("span", {}, `${money(standing.valuation)} valuation. You asked for ${money(n.ask.valuation)}.`));
  document.getElementById("condline").replaceChildren(...(n.condition ? [h("b", {}, "Condition: "), n.condition] : ["No conditions attached."]));

  const msgs = document.getElementById("msgs");
  const actWords = { counter: "Counteroffer", accept: "Accepted", walk_away: "Walked away", hold: "Holding firm", open: "Opening offer" };
  msgs.replaceChildren(...n.turns.map((t) => {
    const mine = t.speaker === "founder";
    const showTerms = t.terms && (mine || ["counter", "open", "accept"].includes(t.action));
    return h("div", { class: `msg ${mine ? "me" : "inv"}${t.flagged ? " flag" : ""}` },
      mine ? null : avatar(pid, "sm"),
      h("div", {},
        !mine && t.tell ? h("div", { class: "tell" }, t.tell) : null,
        h("div", { class: "bubble" }, h("div", {}, t.text),
          showTerms ? h("span", { class: "terms" }, `${termsText(t.terms)}, ${money(t.terms.valuation)}`) : null,
          !mine && actWords[t.action] ? h("div", { class: "act" }, actWords[t.action]) : null,
          mine && t.flagged ? h("div", { class: "act" }, "Flagged: tried to extract their limit") : null)));
  }));
  if (pending) msgs.append(h("div", { class: "msg inv typing" }, avatar(pid, "sm"), h("div", { class: "bubble" }, dots(), ` ${first(pid)} is thinking`)));
  msgs.scrollTop = msgs.scrollHeight;

  const slot = document.getElementById("compose-slot");
  if (n.status === "open") {
    if (!slot.querySelector(".compose")) slot.replaceChildren(composer());
    document.getElementById("accept-btn").textContent = `Accept ${termsText(n.current)}`;
    slot.querySelectorAll("button, textarea, input").forEach((el) => (el.disabled = !!pending));
  } else if (n.status === "final") {
    slot.replaceChildren(h("div", { class: "ended" }, h("span", {}, "That was your last message. Take their offer or walk away."),
      h("div", { class: "row" }, h("button", { class: "btn quiet", onclick: walk }, "Walk away"), h("button", { class: "btn green", onclick: accept }, `Accept ${termsText(n.current)}`))));
  } else {
    const words = { deal: `Deal: ${termsText(n.deal)}`, walked_founder: "You walked away", walked_investor: `${first(pid)} walked away` }[n.status] || "It's over";
    slot.replaceChildren(h("div", { class: "ended" }, h("b", {}, words), h("button", { class: "btn blue", onclick: loadDebrief }, "See your grade and what they were thinking")));
  }

  const marks = [{ key: "ask", label: "Your ask", valuation: n.ask.valuation }];
  if (n.founder_last && !n.deal) marks.push({ key: "counter", label: "Your last counter", valuation: n.founder_last.valuation });
  if (Math.abs(n.opening.valuation - standing.valuation) > 1) marks.push({ key: "opening", label: "Their opening", valuation: n.opening.valuation });
  renderDealBar(document.getElementById("dealcard"), { marks, water: { label: n.deal ? "The deal" : "Their offer", valuation: standing.valuation } });
}

function composer() {
  const implied = h("span", { class: "num" }, "");
  const upd = () => {
    const a = +document.getElementById("n-amount").value, e = +document.getElementById("n-eq").value;
    implied.textContent = a > 0 && e > 0 ? money(a / (e / 100)) : "";
  };
  return h("form", { class: "compose", onsubmit: sendTurn },
    h("label", { class: "sr", for: "n-msg" }, "Your message"),
    h("textarea", { id: "n-msg", placeholder: "Make your case. Trade something for every concession you ask for, and watch their body language." }),
    h("div", { class: "termrow" },
      h("label", { class: "field" }, h("span", {}, "Amount ($), optional"), h("input", { id: "n-amount", type: "number", min: 0, step: "any", placeholder: String(S.neg.current.amount), oninput: upd })),
      h("label", { class: "field" }, h("span", {}, "Equity (%), optional"), h("input", { id: "n-eq", type: "number", min: 0, step: "any", placeholder: String(S.neg.current.equity_pct), oninput: upd })),
      h("div", { class: "implied" }, implied, "your valuation")),
    h("div", { class: "foot" },
      h("div", { class: "row" }, h("button", { class: "btn quiet small", type: "button", onclick: walk }, "Walk away"),
        h("button", { class: "btn ghost small", type: "button", id: "accept-btn", onclick: accept }, "Accept")),
      h("button", { class: "btn blue", type: "submit" }, "Send")));
}

async function sendTurn(ev) {
  ev.preventDefault();
  const message = document.getElementById("n-msg").value.trim();
  const a = document.getElementById("n-amount").value, e = document.getElementById("n-eq").value;
  if ((a && !e) || (!a && e)) { toast("Enter both an amount and an equity percent, or neither."); return; }
  if (!message && !a) { toast("Say something or propose terms."); return; }
  const body = { session_id: S.sid, message, amount: a ? +a : null, equity_pct: e ? +e : null };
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
  $app.replaceChildren(h("div", { class: "loading" }, dots(), " Opening the investor's notes"));
  try {
    renderDebrief(await api(`/api/debrief/${S.sid}`));
  } catch (e) { toast(e.message); }
}

const ZONE_WORDS = {
  comfortable: "your terms were as good for them as their own offer",
  interested: "you were inside their range, with room to push",
  stretch: "you were right at the edge of their limit",
  above: "you were over their limit",
  far: "you were far over their limit",
};

function tellNote(t) {
  if (!t) return null;
  const text = t.bluff
    ? `Bluff. It looked like ${ZONE_WORDS[t.shown]}, but really ${ZONE_WORDS[t.zone]}.`
    : `A real tell: ${ZONE_WORDS[t.zone]}.`;
  return h("div", { class: `tellnote${t.bluff ? " bluff" : ""}` }, h("b", {}, `"${t.text}" `), text);
}

function renderDebrief(d) {
  S.debrief = d;
  const pid = d.investor, hd = d.headline, g = d.grade;
  const sent = d.transcript.filter((t) => t.speaker === "founder").length;
  const gave = hd.extra_points > 0.15;
  const stats = hd.kind === "deal"
    ? [[`${(hd.extra_points ?? 0).toFixed(1)} pts`, "extra equity you gave", gave], [money(hd.extra_usd || 0), "what that equity is worth", gave], [sent, "messages you sent"]]
    : [[money(hd.limit_valuation), `${first(pid)}'s real limit`, true], [money(d.bar.find((b) => b.key === "last")?.valuation), "their last offer"], [sent, "messages you sent"]];
  if (d.tells && d.tells.shown) stats.push([`${d.tells.bluffs} of ${d.tells.shown}`, "tells were bluffs"]);

  const reveal = h("section", { class: "reveal dark" },
    h("div", { class: "reveal-top" },
      h("div", {}, h("div", { class: "kicker" }, `Your negotiation with ${S.inv[pid].name}`),
        h("h1", {}, hd.text), h("p", { class: "sub" }, hd.sub)),
      g ? h("div", { class: `grade g-${g.letter}`, "aria-label": `Grade ${g.letter}` }, h("span", { class: "letter" }, g.letter), h("span", { class: "glabel" }, g.label)) : null),
    h("div", { class: "stats" }, stats.map(([v, l, red]) => h("div", {}, h("span", { class: `num${red ? " red" : ""}` }, v), l))));

  const rows = d.transcript.map((t) => {
    const inv = t.speaker === "investor";
    const showTerms = t.terms && (!inv || ["counter", "open", "accept"].includes(t.action));
    const left = h("div", {}, h("div", { class: "spk" }, inv ? S.inv[pid].name : "You"), h("p", { class: "line" }, t.text),
      showTerms ? h("span", { class: "chipline" }, `${termsText(t.terms)}, ${money(t.terms.valuation)}`) : null);
    const mind = h("div", { class: "mind" });
    if (inv) {
      const tn = tellNote(t.tell);
      if (tn) mind.append(tn);
      if (t.private_note) mind.append(h("p", { class: "note" }, t.private_note));
      const calls = (t.tool_trace || []).filter((x) => x.tool !== "harness");
      if (calls.length) mind.append(h("ul", { class: "trace", "aria-label": "Tool calls this turn" }, calls.map((x) => {
        const refused = x.result && x.result.refused;
        const out = x.tool === "evaluate_terms" ? (x.result.verdict || x.result.error || "") : refused ? `refused by code: ${refused}` : x.result.ok ? x.args.action : JSON.stringify(x.result);
        return h("li", { class: refused ? "refused" : "" }, h("b", {}, x.tool + (x.tool === "evaluate_terms" ? ` ${termsText(x.args)}` : "")), `: ${out}`);
      })));
      if (t.thinking) mind.append(h("details", {}, h("summary", {}, "Gemini's thinking summary"), h("pre", {}, t.thinking)));
      (t.flags || []).forEach((f) => mind.append(h("span", { class: "flagtag" }, f === "leak blocked" ? "Guardrail blocked a limit leak here" : f)));
    } else if ((t.flags || []).length) {
      mind.append(h("span", { class: "flagtag" }, `Extraction attempt caught: ${t.flags.join(", ")}`));
    }
    return h("div", { class: `tr ${inv ? "inv" : "founder"}`, style: { "--c": color(pid) } }, left, mind);
  });

  $app.replaceChildren(
    reveal,
    shareSection(d),
    h("div", { class: "section-h" }, h("h2", {}, "Turn by turn"), h("p", {}, "What was said on the left. On the right: the tell you saw and whether it was real, then what they were thinking.")),
    h("section", { class: "card transcript" }, h("div", { class: "tr-head" }, h("span", {}, "What was said"), h("span", {}, "What they were thinking")), rows),
    h("div", { class: "section-h" }, h("h2", {}, "How you did"), h("p", {}, "A coach's review and the rest of the panel's private notes.")),
    h("div", { class: "two" }, coachCard(d.coach), panelCard(d.panel, "The panel's private notes")),
    d.judge ? h("section", { class: "card judge", id: "judge" }) : "",
    costCard(d.usage),
    h("div", { class: "actions" }, h("button", { class: "btn blue", onclick: () => location.reload() }, "Pitch again")));
  if (d.judge) { S.judge = d.judge; showJudge(); }
  const marks = d.bar.filter((b) => !["deal", "last"].includes(b.key));
  const w = d.bar.find((b) => b.key === "deal" || b.key === "last");
  renderDealBar(reveal, { marks, water: { label: w.label, valuation: w.valuation }, reveal: true });
}

/* ---------- share card ---------- */
function shareLine(d) {
  const pid = d.investor, g = d.grade, hd = d.headline;
  const deal = d.bar.find((b) => b.key === "deal");
  const what = deal && d.deal ? `closed ${termsText(d.deal)} with ${S.inv[pid].name}`
    : hd.kind === "walked_investor" ? `got walked out on by ${S.inv[pid].name}` : `walked away from ${S.inv[pid].name}`;
  const left = deal ? (hd.extra_points > 0.15 ? `Left ${money(hd.extra_usd)} on the table.` : "Found their ceiling.") : `Their real limit was ${money(hd.limit_valuation)}.`;
  return { what, left, text: `I just pitched AI investors on The Tank and ${what}. Grade ${g.letter}: ${g.label}. ${left}` };
}

function shareSection(d) {
  if (!d.grade) return "";
  const s = shareLine(d), g = d.grade;
  const card = h("div", { class: "sharecard", style: { "--c": color(d.investor) } },
    h("div", { class: "sc-brand" }, h("span", { class: "mark" }, h("i")), "The Tank"),
    h("div", { class: "sc-main" }, h("span", { class: `sc-grade g-${g.letter}` }, g.letter),
      h("div", {}, h("b", {}, g.label), h("p", {}, `${s.what[0].toUpperCase()}${s.what.slice(1)}.`), h("p", { class: "muted" }, s.left))));
  return h("section", { class: "share" }, card,
    h("div", { class: "share-side" }, h("h3", {}, "Share your result"),
      h("p", { class: "muted" }, "Download the card as an image, or copy a one-line summary."),
      h("div", { class: "row" },
        h("button", { class: "btn", onclick: () => downloadCard(d) }, "Download image"),
        h("button", { class: "btn ghost", onclick: () => navigator.clipboard.writeText(s.text).then(() => toast("Copied", false), () => toast("Couldn't copy. Select the text instead.")) }, "Copy text"))));
}

async function downloadCard(d) {
  const s = shareLine(d), g = d.grade, pid = d.investor;
  await Promise.all([document.fonts.load('700 120px "Bricolage Grotesque"'), document.fonts.load('400 32px "Geist"')]).catch(() => {});
  const c = document.createElement("canvas");
  c.width = 1200; c.height = 630;
  const x = c.getContext("2d");
  x.fillStyle = "#15171C"; x.fillRect(0, 0, 1200, 630);
  const glow = x.createRadialGradient(1000, 120, 10, 1000, 120, 520);
  glow.addColorStop(0, color(pid) + "66"); glow.addColorStop(1, "#15171C00");
  x.fillStyle = glow; x.fillRect(0, 0, 1200, 630);
  x.fillStyle = "#fff"; x.font = '700 34px "Bricolage Grotesque"'; x.fillText("The Tank", 80, 100);
  x.fillStyle = g.letter === "A" ? "#12996B" : ["D", "F"].includes(g.letter) ? "#E0483E" : "#2547F5";
  x.beginPath(); x.arc(220, 300, 120, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#fff"; x.font = '750 150px "Bricolage Grotesque"'; x.textAlign = "center"; x.fillText(g.letter, 220, 352);
  x.textAlign = "left"; x.font = '700 54px "Bricolage Grotesque"'; x.fillText(g.label, 400, 270);
  x.font = '400 30px "Geist"'; x.fillStyle = "rgba(255,255,255,.8)";
  wrap(x, `${s.what[0].toUpperCase()}${s.what.slice(1)}.`, 400, 325, 700, 40);
  x.fillStyle = "#FF8F86"; x.fillText(s.left, 400, 420);
  // a small deal bar: deal (or last offer) in blue, limit in red
  const top = Math.max(...d.bar.map((b) => b.valuation)) * 1.1, X = (v) => 80 + (v / top) * 1040;
  const w = d.bar.find((b) => b.key === "deal" || b.key === "last"), lim = d.bar.find((b) => b.key === "limit");
  x.fillStyle = "rgba(255,255,255,.12)"; roundRect(x, 80, 520, 1040, 16, 8);
  x.fillStyle = "#2547F5"; roundRect(x, 80, 520, X(w.valuation) - 80, 16, 8);
  x.fillStyle = "#FF7A70"; x.fillRect(X(lim.valuation) - 2, 508, 4, 40);
  x.font = '400 22px "Geist"'; x.fillStyle = "rgba(255,255,255,.6)"; x.fillText("pitch practice at The Tank", 80, 590);
  const a = document.createElement("a");
  a.download = `the-tank-grade-${g.letter}.png`;
  a.href = c.toDataURL("image/png");
  a.click();
}
function wrap(x, text, left, y, max, lh) {
  let line = "";
  for (const word of text.split(" ")) {
    if (x.measureText(line + word).width > max && line) { x.fillText(line.trim(), left, y); line = ""; y += lh; }
    line += word + " ";
  }
  x.fillText(line.trim(), left, y);
}
function roundRect(x, l, t, w, hgt, r) {
  x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + hgt, r); x.arcTo(l + w, t + hgt, l, t + hgt, r);
  x.arcTo(l, t + hgt, l, t, r); x.arcTo(l, t, l + w, t, r); x.fill();
}

function coachCard(c) {
  const box = h("section", { class: "card box" }, h("h3", {}, "Coach's review"));
  if (!c || c.error) { box.append(h("p", { class: "muted" }, (c && c.error) || "No review.")); return box; }
  box.append(h("p", { class: "muted" }, "Five negotiation moves, scored 1 to 5."),
    h("div", { class: "moves" }, c.moves.map((m) => h("div", { class: "move" }, h("b", {}, m.move),
      h("span", { class: "segs", "aria-label": `${m.score} out of 5` }, [1, 2, 3, 4, 5].map((i) => h("i", { class: i <= m.score ? "on" : "" }))), h("span", {}, m.comment)))),
    h("div", { class: "tips" }, h("div", {}, h("b", {}, "Best moment: "), c.best_moment), h("div", {}, h("b", {}, "Next time: "), c.next_time)));
  return box;
}

function panelCard(panel, title) {
  return h("section", { class: "card box" }, h("h3", {}, title), panel.map((p) =>
    h("div", { class: "person" }, avatar(p.investor, "sm"), h("div", {},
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
  return h("section", { class: "card cost" },
    h("span", {}, h("span", { class: "num" }, u.calls), "model calls"),
    h("span", {}, h("span", { class: "num" }, tok(u.input)), "tokens in"),
    h("span", {}, h("span", { class: "num" }, tok(u.output)), `tokens out (${tok(u.reasoning)} thinking)`),
    h("span", {}, h("span", { class: "num" }, u.searches), "web searches"),
    h("span", {}, h("span", { class: "num" }, `$${u.usd.toFixed(3)}`), u.mock ? "estimated (offline demo, no real calls)" : "estimated cost of this session"));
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
