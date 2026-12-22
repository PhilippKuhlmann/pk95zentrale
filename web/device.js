"use strict";
// One device of a customer and one of its checks, built like the pages of PK95 Monitoring from what its
// container sent. Nothing here needs access to the network of the customer.

const DTABS = [["overview", "Übersicht", "apps"], ["charts", "Alle Diagramme", "chart"], ["alerts", "Alarme", "bell"]];
const LIMIT_SOURCES = { __proto__: null, device: "Dieses Gerät", global: "Alle Geräte", central: "Zentrale", default: "Standard" };
const NOTES = {
  old: ["Keine Checks und Messwerte", "Das PK95 Monitoring dieses Kunden schickt bisher nur Zustand und Alarme. Es braucht eine neuere Version. Ist sie schon installiert: dort unter <i>Einstellungen → Schnittstellen → Zentrale</i> „Checks und Messwerte übermitteln“ einschalten."],
  wait: ["Checks und Messwerte kommen gleich", "Der Container schickt sie mit einer der nächsten Übertragungen."],
};

// setView makes a device the one of the copied code; the caches know no customers.
function setView(inst, dev) {
  if (view.inst !== inst) for (const m of [sparkCache, sparkLoading, seriesCache, svcFilter, portFilters]) m.clear();
  view.inst = inst; view.dev = dev;
}

// loadDevice returns a device with its status as PK95 Monitoring shows it.
async function loadDevice(inst, dev) {
  const v = await GET(deviceAPI(inst, dev));
  const conv = (p) => ({
    device: { id: p.id, name: p.name, type: p.type, node: p.node || "", notes: p.notes || "", enabled: true, snmp: { interfaces: p.ports || [] }, limits: p.limits || [], system: p.system || "", agent: p.agent || "" },
    status: { state: p.state, checks: (p.checks || []).map((c) => ({ ...c, metrics: c.values || [] })), hidden: p.hidden || [], vanished: p.vanished || [], last_poll: p.last_poll || 0, last_ok: p.last_ok || 0, error: p.error || "" },
  });
  const own = v.parts.find((p) => p.id === v.device.id);
  const main = conv(own || { id: v.device.id, name: v.device.name, type: v.device.type });
  const { state: st, ...rest } = v.device;
  return { ...v, summary: v.device, device: { ...rest, ...main.device, state: st }, status: main.status, attached: v.parts.filter((p) => p !== own).map(conv) };
}
const deviceAPI = (inst, dev) => `/api/instances/${enc(inst)}/devices/${enc(dev)}`;

// fullView: the checks of the device and of the devices attached to it as one list (they carry dev, see
// ckUid). In a cluster an agent's checks are named after its node ("pve1 · CPU"); the reachability checks
// say which way they test.
function fullView(data) {
  const st = data.status, on = data.attached;
  if (!on.length) return st;
  const reach = (c, typ) => (c.key === REACH_KEY ? { ...c, name: `${c.name || c.key} (${SRC_LABELS[typ] || TYPE_LABELS[typ] || typ})` } : c);
  const all = (f) => [...st[f].map((c) => reach(c, data.device.type)), ...on.flatMap((a) => {
    const lab = attLabel(a.device, data.device);
    return a.status[f].map((c) => reach({ ...c, dev: a.device.id, watch: a.device.snmp.interfaces, name: lab ? `${lab} · ${c.name || c.key}` : c.name }, a.device.type));
  })];
  return { ...st, checks: all("checks"), hidden: all("hidden"), vanished: all("vanished") };
}

// metaItem is one fact under the name of a device.
const metaItem = (ic, label, html, tip = label) => `<li title="${esc(tip)}">${icon(ic)}<span class="sr-only">${esc(label)}: </span><span>${html}</span></li>`;

// deviceNotes: what to know before reading the values.
function deviceNotes(data) {
  const i = data.instance, d = data.summary, st = data.status;
  let out = "";
  if (i.raw === "offline") out += callout("red", "Kunde nicht erreichbar", `Zu sehen ist der letzte bekannte Stand${data.time ? ` von ${esc(fmtTime(data.time, true))}` : ""}.`);
  else if (data.time && nowSec() - data.time > Math.max(900, 180 * int(i.interval))) out += callout("yellow", "Diese Werte sind alt", `Das Monitoring des Kunden meldet sich, hat aber seit ${esc(fmtTime(data.time, true))} keine Checks und Messwerte mehr geschickt.`);
  if (d.enabled === false) out += callout("yellow", "Deaktiviert", "Dieses Gerät wird beim Kunden nicht abgefragt.");
  else if (NOTES[data.note] && i.raw !== "offline") out += callout("", NOTES[data.note][0], NOTES[data.note][1]);
  if (d.maintenance) out += callout("", "In Wartung", "Alarme und Benachrichtigungen sind stumm, die Werte werden weiter aufgezeichnet.");
  if (st.error && d.enabled !== false) out += callout("red", "Nicht erreichbar", esc(st.error) + (st.last_ok ? ` · zuletzt erreichbar ${esc(fmtAgo(st.last_ok))} (${esc(fmtTime(st.last_ok, true))})` : ""));
  return out;
}

const goneHTML = (inst) => pageHead("Gerät nicht gefunden", "", "", [instHref(inst, "devices"), "Kunde"]) + empty("Dieses Gerät gibt es nicht (mehr)", "", `<a class="btn" href="/devices" data-go>Zu den Geräten</a>`, "server");
const alsoQuery = (data) => data.attached.map((a) => enc(a.device.id)).join(",");

PAGES["/instances/:id/devices/:dev"] = async (el, token) => {
  const [, , inst, , dev] = location.pathname.split("/").map(decodeURIComponent);
  let data;
  try { data = await loadDevice(inst, dev); }
  catch (e) { if (e.status !== 404) throw e; el.innerHTML = goneHTML(inst); return; }
  if (token !== pageToken) return;
  const id = data.device.id;
  if (id !== dev) { history.replaceState({}, "", deviceHref(inst, id) + location.hash); }
  setView(inst, id);
  const hash = location.hash.slice(1);
  let tab = DTABS.some(([k]) => k === hash) ? hash : "overview", seq = 0, wantFocus = null;
  el.innerHTML = `<div data-head></div><div class="tabs" role="tablist" aria-label="Ansicht">${DTABS.map(([k, l, ic]) => `<button type="button" role="tab" id="tab-${k}" aria-controls="tabpanel" data-tab="${k}" aria-selected="${k === tab}" tabindex="${k === tab ? 0 : -1}">${icon(ic)}${l}</button>`).join("")}</div><div data-body id="tabpanel" role="tabpanel"></div>`;
  const head = qs("[data-head]", el), body = qs("[data-body]", el);

  const drawHead = () => {
    const d = data.summary, dv = data.device, st = data.status, os = dv.system;
    const seen = st.last_poll || d.last_seen;
    const sub = `<ul class="dev-meta">${[
      metaItem(TYPE_ICONS[d.type] || "box", "Typ", esc(TYPE_LABELS[d.type] || d.type)),
      d.host ? metaItem("globe", "Adresse", `<span class="mono">${esc(d.host)}</span>`) : "",
      d.group ? metaItem("folder", "Gruppe", esc(d.group)) : "",
      os ? metaItem(/windows/i.test(os) ? "desktop" : "terminal", "Betriebssystem", esc(os)) : "",
      metaItem("clock", "Letzter Kontakt", seen ? `Kontakt ${esc(fmtAgo(seen))}` : "noch kein Kontakt", seen ? `Letzter Kontakt ${fmtTime(seen, true)}` : "Letzter Kontakt"),
      ...data.attached.map((a) => metaItem("link", "Angehängt", `${esc(SRC_LABELS[a.device.type] || TYPE_LABELS[a.device.type] || a.device.type)} ${esc(a.device.name)}${a.device.agent ? ` <span class="mono">${esc(a.device.agent)}</span>` : ""}`)),
    ].join("")}</ul>`;
    const html = pageHead(`${esc(d.name)} ${statePill(devState(d))}`, sub, "", [instHref(inst, "devices"), data.instance.name]) + deviceNotes(data);
    keepView(head, () => { head.innerHTML = html; });
  };

  // drawOverview renders the checks and keeps focus, inner scroll positions and open panels.
  const drawOverview = () => {
    const ae = document.activeElement;
    const fk = wantFocus || (ae && body.contains(ae) ? ae.getAttribute("data-fk") : null);
    wantFocus = null;
    const scroll = Object.fromEntries(qsa("[data-keep-scroll]", body).map((x) => [x.dataset.keepScroll, x.scrollTop]));
    const open = Object.fromEntries(qsa("details[data-keep]", body).map((x) => [x.dataset.keep, x.open]));
    const st = fullView(data), list = ckViewMode() === "list";
    if (!st.checks.length && NOTES[data.note]) { // the head says why
      body.innerHTML = empty("Noch keine Checks", data.instance.raw === "offline" ? "Der Kunde hat bisher keine Checks und Messwerte übermittelt." : "", "", "pulse");
      return;
    }
    body.innerHTML = list ? svcList(data.device, st) : checksView(data.device, st);
    qsa("[data-keep-scroll]", body).forEach((x) => { if (scroll[x.dataset.keepScroll]) x.scrollTop = scroll[x.dataset.keepScroll]; });
    qsa("details[data-keep]", body).forEach((x) => { if (x.dataset.keep in open) x.open = open[x.dataset.keep]; });
    const f = svcFilter.get(id) || { q: "", bad: false };
    svcFilter.set(id, f);
    if (list) applySvFilter(body, f);
    if (fk) {
      const n = qs(`[data-fk="${CSS.escape(fk)}"]`, body);
      if (n && !n.closest("[hidden]")) {
        n.focus({ preventScroll: true });
        if (n.type === "search") n.setSelectionRange(n.value.length, n.value.length);
      }
    }
    qsa("[data-ckview]", body).forEach((b) => b.onclick = () => {
      if (b.getAttribute("aria-pressed") === "true") return;
      lsSet(VIEW_KEY, b.dataset.ckview);
      wantFocus = b.dataset.fk;
      drawOverview();
    });
    const q = qs("[data-svq]", body);
    if (q) q.oninput = () => { f.q = q.value; applySvFilter(body, f); };
    qsa("[data-svb]", body).forEach((b) => b.onclick = () => {
      f.bad = !!b.dataset.svb;
      qsa("[data-svb]", body).forEach((x) => x.setAttribute("aria-pressed", x === b));
      applySvFilter(body, f);
    });
    qsa("[data-pf]", body).forEach((b) => b.onclick = () => {
      const pf = b.dataset.pf, sec = b.closest(".ck-group");
      portFilters.set(id, pf);
      qsa("[data-pf]", sec).forEach((x) => x.setAttribute("aria-pressed", x === b));
      let n = 0;
      qsa("tr[data-pst]", sec).forEach((tr) => { tr.hidden = !portShown(tr.dataset.pst, pf); if (!tr.hidden) n++; });
      const none = qs("tr.pt-none", sec);
      if (none) none.hidden = n > 0;
    });
    bindRowLinks(body);
    loadSparks([id, ...data.attached.map((a) => a.device.id)]).then((got) => { if (got && token === pageToken && tab === "overview") fillSparks(body); }).catch(() => {});
  };

  const drawAlerts = async (alive) => {
    let list = [], more = false;
    const load = async () => {
      const r = await GET(`${deviceAPI(inst, id)}/alerts?also=${alsoQuery(data)}&limit=200${list.length ? `&before=${enc(list[list.length - 1].id)}` : ""}`);
      if (!alive()) return;
      list = list.concat(r.alerts || []); more = r.more;
      body.innerHTML = list.length ? deviceAlertsTable(list, {}) + (more ? `<div style="text-align:center;margin:12px"><button class="btn gray" type="button" data-more>Ältere laden</button></div>` : "")
        : empty("Noch keine Alarme", "Hier erscheint, wann welcher Check auffällig war.", "", "bell");
      bindRowLinks(body);
      const b = qs("[data-more]", body);
      if (b) b.onclick = () => run(b, load);
    };
    body.innerHTML = loadingPanel();
    await load();
  };

  const drawTab = async () => {
    const my = ++seq, alive = () => my === seq && token === pageToken;
    onResize = null;
    try {
      if (tab === "overview") drawOverview();
      else if (tab === "charts") await chartsTab(body, data.device, data.status, alive, data.attached);
      else await drawAlerts(alive);
    } catch (e) { if (alive()) body.innerHTML = callout("red", "Konnte nicht geladen werden", esc(e.message)); }
  };
  const tabs = qsa("[data-tab]", el);
  const select = (b, focus) => {
    tab = b.dataset.tab;
    tabs.forEach((x) => { x.setAttribute("aria-selected", x === b); x.tabIndex = x === b ? 0 : -1; });
    if (focus) b.focus();
    history.replaceState({}, "", location.pathname + (tab === "overview" ? "" : "#" + tab));
    drawTab();
  };
  tabs.forEach((b, i) => {
    b.onclick = () => select(b);
    b.onkeydown = (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); select(tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length], true); }
    };
  });
  drawHead();
  await drawTab();
  every(30000, token, async () => {
    const r = await loadDevice(inst, id);
    if (token !== pageToken) return;
    data = r; drawHead();
    if (tab === "overview") drawOverview();
  });
};

PAGES["/instances/:id/devices/:dev/checks/:key"] = async (el, token) => {
  const [, , inst, , dev, , uid] = location.pathname.split("/").map(decodeURIComponent);
  let data;
  try { data = await loadDevice(inst, dev); }
  catch (e) { if (e.status !== 404) throw e; el.innerHTML = goneHTML(inst); return; }
  if (token !== pageToken) return;
  // an alert names the attached agent itself, not its parent
  const u = parseUid(uid, dev), id = u.dev, key = u.key;
  setView(inst, data.device.id);
  const alive = () => token === pageToken;
  const part = () => (id === data.device.id ? data : data.attached.find((a) => a.device.id === id)) || data;
  const rk = "pk95zen-check-range";
  const range = RANGES.some(([k]) => k === lsGet(rk)) ? lsGet(rk) : "24h";
  let series = null, cache = null, seq = 0, alertName = "";
  // check: {c, hidden} of the current status; c is null when the device does not report the check
  const check = () => {
    const st = part().status, c = st.checks.find((x) => x.key === key);
    if (c) return { c, hidden: false };
    const h = st.hidden.find((x) => x.key === key) || st.vanished.find((x) => x.key === key);
    return h ? { c: null, hidden: st.hidden.includes(h), name: h.name, group: h.group } : { c: null, hidden: false };
  };
  // limit returns the threshold in effect for a metric, as the container sent it.
  const limit = (n, i) => { const l = part().device.limits; return (i && l.find((t) => t.metric === `${n}:${i}`)) || l.find((t) => t.metric === n) || null; };
  const limitSource = (t) => (t.source.startsWith("profile:") ? `Profil „${t.source.slice(8)}“` : LIMIT_SOURCES[t.source] || t.source);

  el.innerHTML = `<div data-head></div><div data-explain></div><div data-events></div>
    <div class="chart-bar ckd-bar"><h2 class="ckd-h">Verlauf</h2>${rangeBarHTML(range)}
      <span class="muted small" data-ch-info></span><a class="ckd-all small" href="${esc(deviceHref(inst, data.device.id))}#charts" data-go>Alle Diagramme des Geräts</a></div>
    <div class="charts" data-charts>${loadingPanel()}</div>
    <div class="ckd-cols"><section class="panel" data-facts aria-label="Werte und Details"></section><section class="panel" data-thr aria-label="Schwellwerte"></section></div>
    <div class="chart-bar ckd-bar"><h2 class="ckd-h">Alarmverlauf</h2><span class="muted small">Wann dieser Check auffällig war</span></div>
    <div data-hist>${loadingPanel()}</div>`;
  const head = qs("[data-head]", el), charts = qs("[data-charts]", el), info = qs("[data-ch-info]", el), chartBar = qs(".chart-bar", el);
  const win = chartWindow(chartBar, range, () => loadCharts(), (k) => lsSet(rk, k));
  const factsBox = qs("[data-facts]", el), thrBox = qs("[data-thr]", el), hist = qs("[data-hist]", el), explBox = qs("[data-explain]", el);

  const drawHead = () => {
    const p = part(), dv = data.device, { c, hidden, name: hName, group: hGroup } = check();
    const name = (c && c.name) || hName || alertName || key, group = (c && c.group) || hGroup || "", polled = p.status.last_poll || data.time;
    const sub = [p !== data ? `über ${esc(SRC_LABELS[p.device.type] || TYPE_LABELS[p.device.type] || p.device.type)} ${esc(p.device.name)}` : "", group ? esc(group) : "", c && c.since ? `Zustand ${sinceCell(c)}` : "",
      polled ? `<span title="Letzte Prüfung ${esc(fmtTime(polled, true))}">geprüft ${esc(fmtAgo(polled))}</span>` : "", `<span class="mono">${esc(key)}</span>`].filter(Boolean).join(" · ");
    let top = "";
    if (c) {
      const v = cardValue(c), tone = cardTone(c), msg = reasonText(c);
      const val = v.rxtx ? `<span class="svc-rx"><span aria-hidden="true">↓</span> ${esc(fmtVal(v.rxtx[0], "B/s"))}<span class="sr-only"> empfangen</span></span><span class="svc-tx"><span aria-hidden="true">↑</span> ${esc(fmtVal(v.rxtx[1], "B/s"))}<span class="sr-only"> gesendet</span></span>` : esc(v.text);
      top = `<div class="panel ckd-now st-${tone}"><div class="ckd-main"><div class="svc-val${v.rxtx ? " rxtx" : v.word ? " word" : ""}">${val}</div>${v.sub ? `<div class="svc-sec">${esc(v.sub)}</div>` : ""}</div>
        ${(msg && !c.absent) || (isQuiet(c) && MUTED_TITLE[c.muted]) || c.pending ? `<div class="ckd-msg">${reasonHTML(c)}${pendingTag(c)}${c.reason && c.msg && c.reason !== c.msg ? `<div class="t-sub">${esc(c.msg)}</div>` : ""}</div>` : ""}
        ${isNew(c) ? `<div class="t-sub">Neu gefunden: Werte werden aufgezeichnet, Alarme gibt es erst, wenn der Check beim Kunden übernommen ist.</div>` : isQuiet(c) ? `<div class="t-sub">Nur Anzeige: Werte werden aufgezeichnet, der Check löst keinen Alarm aus.</div>` : ""}
        ${c.absent ? `<div class="t-sub">Wechseldatenträger nicht angesteckt: keine Werte. Sobald er wieder da ist, wird er überwacht wie zuvor.</div>` : ""}</div>`;
    } else if (hidden) top = callout("", "Ausgeblendet", "Dieser Check wird beim Kunden durch eine Regel verworfen – es werden keine neuen Werte gespeichert. Der bisherige Verlauf steht unten.");
    else if (part().status.checks.length) top = callout("yellow", "Diesen Check gibt es zurzeit nicht", "Das Gerät meldet ihn nicht (mehr) – zum Beispiel ein gelöschter Gast oder ein entfernter Dienst. Der bisherige Verlauf und die Alarme stehen unten.");
    head.innerHTML = pageHead(`${esc(name)} ${c ? ckPill(c) : hidden ? pill("Ausgeblendet") : part().status.checks.length ? pill("Nicht vorhanden") : ""}`, sub, "", [deviceHref(inst, dv.id), dv.name]) + deviceNotes(data) + top;
    keepView(explBox, () => { explBox.innerHTML = explainHTML(c, limit); });
  };

  const drawFacts = () => {
    const { c } = check(), polled = part().status.last_poll || data.time;
    const rows = [
      ...((c && c.metrics) || []).map((x) => [instLabel(x.n, x.i), fmtVal(x.v, mUnit(x))]),
      ...(c && c.facts ? Object.entries(c.facts) : []),
      ...(c && c.msg ? [["Meldung", c.msg]] : []),
      ...(c && c.since ? [["Zustand seit", fmtTime(c.since, true)]] : []),
      ["Letzte Prüfung", polled ? `${fmtTime(polled, true)} (${fmtAgo(polled)})` : "—"],
    ];
    factsBox.innerHTML = `<div class="panel-head"><div class="panel-title">Werte und Details</div></div>
      <table class="kv"><tbody>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</tbody></table>`;
    const box = qs("[data-events]", el), evs = (c && c.events) || [];
    keepView(box, () => { box.innerHTML = !/^ev:/.test(key) || !c ? "" : `<section class="panel flush" aria-label="Ereignisse"><div class="panel-head" style="padding:16px 16px 0"><div class="panel-title">Letzte Ereignisse</div></div>
      ${evs.length ? eventTable(evs) + `<p class="muted small" style="margin:8px 16px 16px">Die letzten ${evs.length} passenden Ereignisse (höchstens 10).</p>` : `<p class="muted small" style="margin:0 16px 16px">Keine Ereignisse im Zeitraum der Regel.</p>`}</section>`; });
  };

  const drawThr = () => {
    const { c } = check(), seen = new Set(), rows = [];
    for (const x of (c && c.metrics) || []) {
      const k = x.n + "|" + (x.i || "");
      if (seen.has(k)) continue;
      seen.add(k);
      const t = limit(x.n, x.i || "");
      if (t) rows.push([instLabel(x.n, x.i), t.disabled ? "aus" : thrText(t), limitSource(t)]);
    }
    thrBox.innerHTML = `<div class="panel-head"><div class="panel-title">Schwellwerte</div><a class="btn gray sm" href="${instHref(inst, "thresholds")}" data-go>${icon("pencil")} Schwellwerte des Kunden</a></div>` +
      (rows.length ? `<div class="table-wrap"><table class="ckd-thr"><thead><tr><th>Messwert</th><th>Grenze</th><th>Gilt aus</th></tr></thead><tbody>
        ${rows.map(([n, t, s]) => `<tr><td>${esc(n)}</td><td>${esc(t)}</td><td class="muted small nowrap" data-l="Gilt aus">${esc(s)}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="muted small">${c && c.metrics.length ? "Für die Werte dieses Checks gilt keine Grenze – der Zustand kommt vom Gerät selbst." : "Dieser Check hat keine Messwerte; der Zustand kommt vom Gerät selbst (z. B. Dienst läuft / gestoppt)."}</p>`) +
      (c && isQuiet(c) ? `<p class="t-sub" style="margin-top:8px">Nur Anzeige: Grenzen werden ausgewertet, lösen aber keinen Alarm aus.</p>` : "");
  };

  const drawCharts = () => {
    if (!cache || !alive()) return;
    const { c } = check(), defs = checkCharts(series, c), { from, to, step } = cache;
    info.textContent = `${fmtTime(from, true)} bis ${fmtTime(to, true)}${step ? ` · ein Punkt je ${fmtUptime(step)}` : ""}`;
    const last = (x) => { for (let i = (x.points || []).length - 1; i >= 0; i--) if (isNum(x.points[i][1])) return x.points[i][1]; return null; };
    defs.forEach((d) => { d.full = d.list.map((s) => ({ ...s, points: (cache.byId.get(s.id) || {}).points || [] })); d.to = to; });
    // fill levels with a forecast: a dashed line from the current level towards 100 %, at most half the
    // range into the future; not in a window of the past
    if (!win.win) defs.forEach((d) => {
      const multi = new Set(d.full.map((s) => s.instance || "")).size > 1;
      d.full.slice().forEach((s) => {
        const days = c && FILL_METRICS.includes(s.name) ? mval(c, "forecast.days", s.instance || "") : null, v = last(s);
        if (!isNum(days) || !isNum(v) || days <= 0 || v >= 100) return;
        const ext = Math.min(days * 86400, (to - from) / 2), rate = (100 - v) / (days * 86400);
        d.full.push({ label: multi && s.instance ? `Prognose ${s.instance}` : "Prognose", inst: s.instance || "", trend: true, dash: true, points: [[to, v], [to + ext, Math.min(100, v + rate * ext)]] });
        d.to = Math.max(d.to, to + ext);
      });
    });
    const can = canWiden(charts, defs.length);
    charts.innerHTML = defs.map((d, i) => {
      const legend = d.full.length > 1 ? `<div class="legend">${d.full.map((x, j) => `<span><i class="sw ${chartCls(d.full, j)}${x.dash ? " dash" : ""}"></i>${esc(x.label)} <b>${esc(x.trend ? fullIn({ metrics: (c.metrics || []).filter((m) => (m.i || "") === x.inst) }) : fmtVal(last(x), d.unit))}</b>${avgHTML(x, d.unit)}</span>`).join("")}</div>`
        : `<div class="legend"><span>zuletzt <b>${esc(fmtVal(last(d.full[0]), d.unit))}</b>${avgHTML(d.full[0], d.unit)}</span></div>`;
      return chartPanelHTML({ title: d.title, names: d.names, legend, i, can,
        aria: `Diagramm ${d.title}, ${d.full.length} ${d.full.length === 1 ? "Reihe" : "Reihen"} – mit den Pfeiltasten durch die Werte gehen, mit + und − zoomen` });
    }).join("");
    bindWide(charts, drawCharts);
    qsa("[data-chart]", charts).forEach((cb) => { const d = defs[+cb.dataset.chart]; drawChart(cb, d.full, d.unit, from, d.to, step, to, win); });
  };
  const loadCharts = async () => {
    const my = ++seq;
    try {
      const pick = (all) => all.filter((s) => s.check_key === key), first = series === null;
      series = pick(await deviceSeries(id));
      if (!series.length && first) series = pick(await deviceSeries(id, 0));
      if (!alive() || my !== seq) return;
      // a check without any stored values has no chart: the section "Verlauf" is left out
      chartBar.hidden = charts.hidden = !series.length;
      if (!series.length) { cache = null; info.textContent = ""; charts.innerHTML = ""; return; }
      charts.classList.add("loading");
      const reqs = [];
      for (let i = 0; i < series.length; i += MAX_CHART_SERIES) reqs.push(series.slice(i, i + MAX_CHART_SERIES));
      const parts = await Promise.all(reqs.map((l) => GET(`${devAPI(id)}/metrics?series=${l.map((x) => enc(x.id)).join(",")}&${win.query()}`)));
      if (!alive() || my !== seq) return;
      cache = { from: parts[0].from, to: parts[0].to, step: Math.max(0, ...parts.map((p) => p.step || 0)), byId: new Map(parts.flatMap((p) => p.series || []).map((s) => [s.id, s])) };
      drawCharts();
    } catch (e) {
      if (alive() && my === seq && !cache) charts.innerHTML = callout("red", "Die Messwerte konnten nicht geladen werden", esc(e.message));
      else if (alive()) toastErr(e);
    } finally { if (my === seq) charts.classList.remove("loading"); }
  };
  const loadHist = async () => {
    const r = await GET(`${devAPI(id)}/alerts?check=${enc(key)}&limit=200`);
    if (!alive()) return;
    const list = r.alerts || [], nm = list.length ? list[0].check_name : "";
    hist.innerHTML = list.length ? deviceAlertsTable(list, { check: false }) : empty("Noch keine Alarme", "Dieser Check war bisher nicht auffällig.", "", "bell");
    if (nm && !alertName) { alertName = nm; if (!check().c) drawHead(); }
  };

  drawHead(); drawFacts(); drawThr();
  loadHist().catch((e) => { if (alive()) hist.innerHTML = callout("red", "Die Alarme konnten nicht geladen werden", esc(e.message)); });
  onResize = () => { if (alive()) drawCharts(); };
  await loadCharts();
  every(30000, token, async () => {
    const r = await loadDevice(inst, data.device.id);
    if (!alive()) return;
    const fresh = r.time !== data.time;
    data = r; drawHead(); drawFacts(); drawThr();
    if (!fresh) return;
    if (!win.win && ["1h", "6h", "24h"].includes(win.range)) await loadCharts();
    await loadHist();
  });
};
