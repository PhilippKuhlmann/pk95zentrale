// PK95 Zentrale web UI: one device of a customer and one of its checks, built like the pages of PK95
// Monitoring from what its container sent. Nothing here needs access to the network of the customer.
"use strict";

const REACH_KEY = "reach";
const ackWhen = (a) => (a.ack_until ? `bis ${fmtTime(a.ack_until, true)}` : "bis es schlimmer wird");
const ackSummary = (a) => `Quittiert von ${a.acked_by} am ${fmtTime(a.acked_at, true)}, ${ackWhen(a)}${a.ack_note ? `. Notiz: ${a.ack_note}` : ""}`;

const DTABS = [["overview", "Übersicht"], ["charts", "Alle Diagramme"], ["alerts", "Alarme"]];
const LIMIT_SOURCES = { __proto__: null, device: "Dieses Gerät", global: "Alle Geräte", central: "Zentrale", default: "Standard" };
const NOTES = {
  old: ["Keine Checks und Messwerte", "Das PK95 Monitoring dieses Kunden schickt bisher nur Zustand und Alarme. Es braucht eine neuere Version. Ist sie schon installiert: dort unter „Einstellungen“, „API-Zugriff“, „Zentrale“ den Punkt „Checks und Messwerte übermitteln“ einschalten."],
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
    return a.status[f].map((c) => reach({ ...c, dev: a.device.id, watch: a.device.snmp.interfaces, limits: a.device.limits, name: lab ? `${lab} · ${c.name || c.key}` : c.name }, a.device.type));
  })];
  return { ...st, checks: all("checks"), hidden: all("hidden"), vanished: all("vanished") };
}

// metaItem is one fact under the name of a device.
const metaItem = (ic, label, html, tip = label) => `<li data-pk-tip="${esc(tip)}">${icon(ic)}<span class="pk-sr">${esc(label)}: </span><span>${html}</span></li>`;

// deviceNotes: what to know before reading the values.
function deviceNotes(data) {
  const i = data.instance, d = data.summary, st = data.status;
  let out = "";
  if (i.raw === "offline") out += callout("red", "Der Kunde ist offline", `Zu sehen ist der letzte bekannte Stand${data.time ? ` von ${esc(fmtTime(data.time, true))}` : ""}.`);
  else if (data.time && nowSec() - data.time > Math.max(900, 180 * int(i.interval))) out += callout("yellow", "Diese Werte sind alt", `Das Monitoring des Kunden meldet sich, hat aber seit ${esc(fmtTime(data.time, true))} keine Checks und Messwerte mehr geschickt.`);
  if (d.enabled === false) out += callout("", "Deaktiviert", "Dieses Gerät wird beim Kunden nicht abgefragt.");
  else if (NOTES[data.note] && i.raw !== "offline") out += callout("", NOTES[data.note][0], NOTES[data.note][1]);
  if (d.maintenance) out += callout("yellow", "Wartung", "Alarme und Benachrichtigungen sind stumm, die Werte werden weiter aufgezeichnet.");
  if (st.error && d.enabled !== false) out += callout("red", "Nicht erreichbar", esc(st.error) + (st.last_ok ? `, zuletzt erreichbar ${esc(fmtAgo(st.last_ok))} (${esc(fmtTime(st.last_ok, true))})` : ""));
  return out;
}

const goneHTML = (inst) => pageHead("Gerät nicht gefunden", "", "", [instHref(inst, "devices"), "Kunde"]) + empty("Dieses Gerät gibt es nicht mehr", "Es wurde beim Kunden entfernt, oder der Link ist falsch.", `<a class="pk-btn" href="/devices" data-go>Zu den Geräten</a>`, "server");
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
  let tab = DTABS.some(([k]) => k === hash) ? hash : "overview", seq = 0;
  el.innerHTML = `<div class="pk-stack" data-head></div><div class="pk-tabs" role="tablist" aria-label="Ansicht">${DTABS.map(([k, l]) => `<button type="button" role="tab" id="tab-${k}" aria-controls="tabpanel" data-tab="${k}" aria-selected="${k === tab}" tabindex="${k === tab ? 0 : -1}">${l}</button>`).join("")}</div><div class="pk-stack" data-body id="tabpanel" role="tabpanel"></div>`;
  const head = qs("[data-head]", el), body = qs("[data-body]", el);

  const drawHead = () => {
    const d = data.summary, dv = data.device, st = data.status, os = dv.system;
    const seen = st.last_poll || d.last_seen;
    const sub = `<ul class="ze-meta">${[
      metaItem(TYPE_ICONS[d.type] || "box", "Typ", esc(TYPE_LABELS[d.type] || d.type)),
      d.host ? metaItem("globe", "Adresse", `<span class="pk-mono">${esc(d.host)}</span>`) : "",
      d.group ? metaItem("folder", "Gruppe", esc(d.group)) : "",
      os ? metaItem(/windows/i.test(os) ? "desktop" : "terminal", "Betriebssystem", esc(os)) : "",
      metaItem("clock", "Letzter Kontakt", seen ? `Kontakt ${esc(fmtAgo(seen))}` : "noch kein Kontakt", seen ? `Letzter Kontakt ${fmtTime(seen, true)}` : "Letzter Kontakt"),
      ...data.attached.map((a) => metaItem("link", "Angehängt", `${esc(SRC_LABELS[a.device.type] || TYPE_LABELS[a.device.type] || a.device.type)} ${esc(a.device.name)}${a.device.agent ? ` <span class="pk-mono">${esc(a.device.agent)}</span>` : ""}`)),
    ].join("")}</ul>`;
    if (token === pageToken) setTitle(`${data.instance.name} - ${d.name}`);
    const html = pageHead(`${esc(d.name)} ${statePill(devState(d))}`, sub, "", [instHref(inst, "devices"), data.instance.name]) + deviceNotes(data);
    keepView(head, () => { head.innerHTML = html; });
  };

  // drawOverview renders the checks and keeps focus, inner scroll positions and open panels.
  const drawOverview = () => {
    const st = fullView(data), list = ckViewMode() === "list";
    if (!st.checks.length && NOTES[data.note]) { // the head says why
      body.innerHTML = empty("Noch keine Checks", data.instance.raw === "offline" ? "Der Kunde hat bisher keine Checks und Messwerte übermittelt." : "", "", "pulse");
      return;
    }
    keepView(body, () => { body.innerHTML = list ? svcList(data.device, st) : checksView(data.device, st); });
    const f = svcFilter.get(id) || { q: "", bad: false };
    svcFilter.set(id, f);
    if (list) applySvFilter(body, f);
    qsa("[data-ckview]", body).forEach((b) => b.onclick = () => {
      if (b.getAttribute("aria-pressed") === "true") return;
      lsSet(viewKey(), b.dataset.ckview);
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
      const pf = b.dataset.pf, sec = b.closest("[data-group]") || body;
      portFilters.set(id, pf);
      qsa("[data-pf]", sec).forEach((x) => x.setAttribute("aria-pressed", x === b));
      let n = 0;
      qsa("tr[data-pst]", sec).forEach((tr) => { tr.hidden = !portShown(tr.dataset.pst, pf); if (!tr.hidden) n++; });
      const none = qs("[data-port-none]", sec);
      if (none) none.hidden = n > 0;
    });
    loadSparks([id, ...data.attached.map((a) => a.device.id)]).then((got) => { if (got && token === pageToken && tab === "overview") fillSparks(body); }).catch(() => {});
  };

  const drawAlerts = async (alive) => {
    let list = [], more = false;
    const load = async () => {
      const r = await GET(`${deviceAPI(inst, id)}/alerts?also=${alsoQuery(data)}&limit=200${list.length ? `&before=${enc(list[list.length - 1].id)}` : ""}`);
      if (!alive()) return;
      list = list.concat(r.alerts || []); more = r.more;
      body.innerHTML = list.length ? panel("Alarme", deviceAlertsTable(list) + (more ? moreRow : ""), { flush: true, foot: plural(list.length, "Alarm", "Alarme") })
        : empty("Noch keine Alarme", "Hier erscheint, wann welcher Check auffällig war.", "", "bell");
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
  bindTabs(el, (k) => { tab = k; history.replaceState({}, "", location.pathname + (k === "overview" ? "" : "#" + k)); drawTab(); });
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

  el.innerHTML = `<div class="pk-stack" data-head></div><div class="pk-stack" data-explain></div><div data-events></div>
    <section class="pk-stack" data-course><div class="mo-tools mo-tools--head" data-chart-bar><h2 class="pk-panel__title">Verlauf</h2>${rangeBarHTML(range)}
      <span class="pk-muted pk-small" data-ch-info></span><a class="pk-link" href="${esc(deviceHref(inst, data.device.id))}#charts" data-go>Alle Diagramme des Geräts</a></div>
    <div class="mo-charts" data-charts>${loadingPanel()}</div></section>
    <div class="ze-halves"><div data-facts></div><div data-thr></div></div>
    <div data-hist>${loadingPanel()}</div>`;
  const head = qs("[data-head]", el), charts = qs("[data-charts]", el), info = qs("[data-ch-info]", el), course = qs("[data-course]", el);
  const win = chartWindow(qs("[data-chart-bar]", el), range, () => loadCharts(), (k) => lsSet(rk, k));
  const factsBox = qs("[data-facts]", el), thrBox = qs("[data-thr]", el), hist = qs("[data-hist]", el), explBox = qs("[data-explain]", el);

  const drawHead = () => {
    const p = part(), dv = data.device, { c, hidden, name: hName, group: hGroup } = check();
    const name = (c && c.name) || hName || alertName || key, group = (c && c.group) || hGroup || "", polled = p.status.last_poll || data.time;
    const sub = [p !== data ? `über ${esc(SRC_LABELS[p.device.type] || TYPE_LABELS[p.device.type] || p.device.type)} ${esc(p.device.name)}` : "", group ? esc(group) : "", c && c.since ? `Zustand ${sinceCell(c)}` : "",
      polled ? `<span data-pk-tip="Letzte Prüfung ${esc(fmtTime(polled, true))}">geprüft ${esc(fmtAgo(polled))}</span>` : "", `<span class="pk-mono">${esc(key)}</span>`].filter(Boolean).join(" · ");
    let top = "";
    if (c) {
      const v = cardValue(c), msg = reasonText(c);
      const val = v.rxtx ? rxtxHTML(...v.rxtx) : esc(v.text);
      const notes = [
        (msg && !c.absent) || (isQuiet(c) && MUTED_TITLE[c.muted]) || c.pending ? `${reasonHTML(c)}${pendingTag(c)}${c.reason && c.msg && c.reason !== c.msg ? `<br><span class="pk-muted">${esc(c.msg)}</span>` : ""}` : "",
        c.acked ? '<span class="pk-muted">Beim Kunden quittiert.</span>' : "",
        isNew(c) ? '<span class="pk-muted">Neu gefunden: Werte werden aufgezeichnet, Alarme gibt es erst, wenn der Check beim Kunden übernommen ist.</span>' : isQuiet(c) ? '<span class="pk-muted">Nur Anzeige: Werte werden aufgezeichnet, der Check löst keinen Alarm aus.</span>' : "",
        c.absent ? '<span class="pk-muted">Wechseldatenträger nicht angesteckt: keine Werte. Sobald er wieder da ist, wird er überwacht wie zuvor.</span>' : ""].filter(Boolean);
      top = `<section class="pk-panel ze-now"><div><div class="mo-value${v.word ? " mo-value--word" : ""}">${val}</div>${v.sub ? `<div class="pk-muted">${esc(v.sub)}</div>` : ""}</div>${notes.length ? `<div class="pk-break--any">${notes.map((x) => `<p>${x}</p>`).join("")}</div>` : ""}</section>`;
    } else if (hidden) top = callout("", "Ausgeblendet", "Dieser Check wird beim Kunden durch eine Regel verworfen, neue Werte werden nicht gespeichert. Der bisherige Verlauf steht unten.");
    else if (part().status.checks.length) top = callout("yellow", "Diesen Check gibt es zurzeit nicht", "Das Gerät meldet ihn nicht mehr, zum Beispiel weil ein Gast gelöscht oder ein Dienst entfernt wurde. Der bisherige Verlauf und die Alarme stehen unten.");
    if (alive()) setTitle(`${data.instance.name} - ${part().device.name || data.summary.name} ${name}`);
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
    factsBox.innerHTML = panel("Werte und Details", kv(rows.map(([k, v]) => [k, esc(v)])));
    const box = qs("[data-events]", el), evs = (c && c.events) || [];
    redraw(box, !/^ev:/.test(key) || !c ? "" : panel("Letzte Ereignisse", evs.length ? eventTable(evs) : nothing("Keine Ereignisse im Zeitraum der Regel."), { flush: true, foot: evs.length ? `Die letzten ${evs.length} passenden Ereignisse, höchstens 10` : "" }));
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
    thrBox.innerHTML = panel("Schwellwerte", (rows.length ? tableWrap(th("Messwert") + th("Grenze") + th("Gilt aus"), rows.map(([n, t, s]) => `<tr><td class="pk-break--any">${esc(n)}</td><td data-label="Grenze">${esc(t)}</td><td data-label="Gilt aus" class="pk-muted">${esc(s)}</td></tr>`).join(""))
      : nothing(c && c.metrics.length ? "Für die Werte dieses Checks gilt keine Grenze, der Zustand kommt vom Gerät selbst." : "Dieser Check hat keine Messwerte, der Zustand kommt vom Gerät selbst (z. B. Dienst läuft oder steht).")) +
      (c && isQuiet(c) ? nothing("Nur Anzeige: Grenzen werden ausgewertet, lösen aber keinen Alarm aus.") : ""), { flush: true, actions: `<a class="pk-btn pk-btn--plain pk-btn--small" href="${instHref(inst, "thresholds")}" data-go>Schwellwerte des Kunden</a>` });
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
      const legend = legendHTML(d.full.map((x, j) => ({ cls: chartCls(d.full, j) + (x.dash ? " mo-dashes" : ""), html: d.full.length > 1
        ? `${esc(x.label)} <b>${esc(x.trend ? fullIn({ metrics: (c.metrics || []).filter((m) => (m.i || "") === x.inst) }) : fmtVal(last(x), d.unit))}</b>${avgHTML(x, d.unit)}`
        : `zuletzt <b>${esc(fmtVal(last(x), d.unit))}</b>${avgHTML(x, d.unit)}` })));
      return chartPanelHTML({ title: d.title, names: d.names, legend, i, can,
        aria: `Diagramm ${d.title}, ${d.full.length} ${d.full.length === 1 ? "Reihe" : "Reihen"}. Mit den Pfeiltasten durch die Werte gehen, mit + und − zoomen.` });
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
      course.hidden = !series.length;
      if (!series.length) { cache = null; info.textContent = ""; charts.innerHTML = ""; return; }
      charts.setAttribute("aria-busy", "true");
      const reqs = [];
      for (let i = 0; i < series.length; i += MAX_CHART_SERIES) reqs.push(series.slice(i, i + MAX_CHART_SERIES));
      const parts = await Promise.all(reqs.map((l) => GET(`${ckHost.api(id)}/metrics?series=${l.map((x) => enc(x.id)).join(",")}&${win.query()}`)));
      if (!alive() || my !== seq) return;
      cache = { from: parts[0].from, to: parts[0].to, step: Math.max(0, ...parts.map((p) => p.step || 0)), byId: new Map(parts.flatMap((p) => p.series || []).map((s) => [s.id, s])) };
      drawCharts();
    } catch (e) {
      if (alive() && my === seq && !cache) charts.innerHTML = callout("red", "Die Messwerte konnten nicht geladen werden", esc(e.message));
      else if (alive()) toastErr(e);
    } finally { if (my === seq) charts.removeAttribute("aria-busy"); }
  };
  const loadHist = async () => {
    const r = await GET(`${ckHost.api(id)}/alerts?check=${enc(key)}&limit=200`);
    if (!alive()) return;
    const list = r.alerts || [], nm = list.length ? list[0].check_name : "";
    hist.innerHTML = panel("Alarmverlauf", list.length ? deviceAlertsTable(list, { check: false }) : nothing("Noch keine Alarme, dieser Check war bisher nicht auffällig."), { flush: true });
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

// ---------- alerts of a device ----------
// alertWorst: an ended alert counts with the worst level it had.
const alertWorst = (a) => (a.ended && a.crit_from ? { severity: "crit", message: a.crit_message } : a);
// deviceAlertsTable shows the alerts of a device; check = false on the page of a check.
function deviceAlertsTable(list, { check = true } = {}) {
  return tableWrap((check ? sortTh("Check") : "") + sortTh("Stufe") + th("Meldung", check ? "pk-col-800" : "") + sortTh("Beginn") + sortTh("Ende", "pk-col-1280") + sortTh("Dauer", "pk-table__num"), list.map((a) => {
    const w = alertWorst(a), what = a.check_key === "reach" ? pill("Offline", "red") : sevPill(w.severity);
    const acked = a.acked_by ? `<small>${esc(ackSummary(a))}</small>` : "";
    const row = check && a.check_key ? ` data-href="${esc(checkPath(a.device_id, a.check_key))}"` : "";
    return `<tr${row}>${check ? `<td class="pk-break--any">${a.check_key ? `<a href="${esc(checkPath(a.device_id, a.check_key))}" data-go><b>${esc(a.check_name || a.check_key)}</b></a>` : `<b>${esc(a.check_name)}</b>`}<small class="pk-alt-800">${esc(w.message || "")}</small>${acked}</td>` : ""}
      <td data-label="Stufe">${what}</td><td data-label="Meldung" class="pk-break--any${check ? " pk-col-800" : ""}">${esc(w.message || "")}${check ? "" : acked}</td>
      <td data-label="Beginn" class="pk-nowrap" data-value="${int(a.started)}">${esc(fmtTime(a.started))}</td>
      <td data-label="Ende" class="pk-nowrap pk-col-1280" data-value="${int(a.ended)}">${a.ended ? esc(fmtTime(a.ended)) : "offen"}</td>
      <td data-label="Dauer" class="pk-table__num" data-value="${a.ended ? int(a.ended - a.started) : 1e9}">${a.ended ? esc(fmtDur(a.started, a.ended)) : "offen"}</td></tr>`;
  }).join(""));
}

// ---------- explanations (check page: "Was bedeutet das?") ----------
// EXPLAIN: per metric what it measures, why a bad value matters and what to do. Texts for the
// end user (German); `code` marks commands to run on the host.
const EXPLAIN = {
  __proto__: null,
  "disk.media_errors": { what: "Wie oft die NVMe-SSD Daten nicht mehr fehlerfrei lesen konnte – auch nicht mit ihrer eingebauten Fehlerkorrektur (ECC). Der Zähler steigt nur und wird nie zurückgesetzt.",
    why: "Die betroffenen Daten können beschädigt sein. Ein einzelner Fehler kann ein Ausreißer sein (z. B. nach einem Stromausfall). Steigt der Zähler weiter, verschleißt der Flash-Speicher oder der Controller hat ein Problem – die SSD kann bald ausfallen.",
    todo: ["Prüfen, ob die Sicherungen aktuell sind und sich zurückspielen lassen.", "Auf dem Server `smartctl -a /dev/<platte>` ausführen und das Fehlerprotokoll („Error Information Log“) ansehen.", "Bei ZFS einen Scrub starten (`zpool scrub <pool>`) – er findet beschädigte Blöcke und repariert sie aus der Spiegelung.", "Steigt der Wert weiter: SSD tauschen. Bleibt er stehen, den Alarm quittieren: Er meldet sich wieder, sobald der Zähler steigt."] },
  "disk.temp": { what: "Die Temperatur der Platte laut SMART.",
    why: "Zu warme Platten altern schneller. SSDs drosseln ab etwa 70 °C ihre Geschwindigkeit (Thermal Throttling), und dauerhafte Hitze lässt die Flash-Zellen ihre Ladung schneller verlieren – Daten können unlesbar werden. Festplatten fühlen sich bis etwa 45 °C wohl; darüber steigt die Ausfallrate deutlich.",
    todo: ["Lüfter und Luftstrom prüfen: Staub, ausgefallener Lüfter, verdeckte Öffnungen.", "Raumtemperatur im Serverraum prüfen.", "NVMe-SSDs ohne Kühlkörper: Kühlkörper nachrüsten.", "Kurze Spitzen bei viel Last (Sicherung, Scrub) sind normal – dauerhaft hohe Werte nicht."] },
  "disk.wearout": { what: "Wie viel der vom Hersteller garantierten Schreibmenge (TBW) die SSD schon verbraucht hat. 100 % heißt: Lebensdauer laut Hersteller erreicht.",
    why: "Flash-Zellen vertragen nur eine begrenzte Zahl von Schreibvorgängen. Je näher an 100 %, desto eher fallen Zellen aus; viele SSDs schalten dann in einen Nur-Lesen-Modus und der Server steht.",
    todo: ["Ersatz-SSD einplanen und rechtzeitig tauschen.", "Prüfen, was so viel schreibt – z. B. Protokolle, Auslagerung, viele Snapshots.", "Für Server Enterprise-SSDs mit hoher Schreibfestigkeit (TBW/DWPD) verwenden, besonders unter ZFS oder Ceph."] },
  "disk.spare": { what: "Der Reservespeicher der NVMe-SSD, mit dem sie defekte Zellen ersetzt (100 % = noch unbenutzt).",
    why: "Sinkt die Reserve, ersetzt die SSD schon viele defekte Zellen. Unter dem Grenzwert des Herstellers (meist 10 %) ist ein Ausfall absehbar.",
    todo: ["Sicherungen prüfen.", "SSD zeitnah tauschen."] },
  "disk.pending": { what: "Sektoren, die beim Lesen nicht gelesen werden konnten und darauf warten, beim nächsten Schreiben ersetzt zu werden.",
    why: "Die Daten in diesen Sektoren sind zurzeit nicht lesbar – ein deutliches Zeichen für eine beschädigte Oberfläche oder einen schwächelnden Lesekopf. Meist folgen weitere Fehler.",
    todo: ["Sicherungen prüfen.", "Bei ZFS oder RAID einen Scrub bzw. eine Prüfung starten, damit die Daten aus der Redundanz neu geschrieben werden.", "Einen langen SMART-Selbsttest starten: `smartctl -t long /dev/<platte>`.", "Platte tauschen – vor allem, wenn der Wert steigt."] },
  "disk.reallocated": { what: "Sektoren, die die Platte als defekt erkannt und durch Reservesektoren ersetzt hat.",
    why: "Einzelne ersetzte Sektoren kommen vor. Steigt der Zähler, verschlechtert sich die Oberfläche, und irgendwann sind die Reservesektoren aufgebraucht.",
    todo: ["Wert beobachten: Bleibt er über Wochen gleich, ist das meist unkritisch – dann den Alarm quittieren. Er meldet sich wieder, sobald der Zähler steigt.", "Steigt er: Sicherungen prüfen und die Platte tauschen."] },
  "disk.uncorrectable": { what: "Lesefehler, die die Platte auch mit ihrer Fehlerkorrektur nicht beheben konnte.",
    why: "Daten wurden nicht korrekt gelesen. Ohne Redundanz (RAID, ZFS-Spiegel) können Dateien oder VM-Festplatten beschädigt sein.",
    todo: ["Sicherungen prüfen.", "Bei ZFS einen Scrub starten (`zpool scrub <pool>`).", "Platte tauschen, wenn der Wert steigt."] },
  "disk.crc_errors": { what: "Übertragungsfehler zwischen Platte und Controller.",
    why: "Das ist fast immer ein Problem mit Kabel, Stecker oder Backplane – nicht mit der Platte selbst. Die Übertragung wird wiederholt, kann aber langsam werden.",
    todo: ["SATA-Kabel tauschen bzw. Stecker prüfen, notfalls einen anderen Port verwenden.", "Der Zähler bleibt danach stehen, er sinkt nicht – wichtig ist, dass er nicht weiter steigt."] },
  "zfs.errors": { what: "Lese-, Schreib- und Prüfsummenfehler der Platten im Pool (aus `zpool status`).",
    why: "ZFS hat beschädigte oder nicht lesbare Daten entdeckt. Mit Redundanz repariert ZFS sie selbst – die Ursache (Platte, Kabel, Controller oder Arbeitsspeicher) bleibt aber bestehen.",
    todo: ["Auf dem Server `zpool status -v <pool>` ansehen: Welche Platte zählt Fehler?", "SMART-Werte dieser Platte und das Kabel prüfen.", "Nach der Behebung `zpool clear <pool>` ausführen und einen Scrub starten."] },
  "ad.repl_age": { what: "Wie viele Stunden die letzte erfolgreiche eingehende Replikation von diesem Partner-Domänencontroller zurückliegt (älteste Partition).", why: "Repliziert ein DC nicht mehr, laufen Kennwörter, Konten und Gruppenrichtlinien auseinander – Anmeldungen schlagen an einem Standort fehl. Nach der Tombstone-Lebensdauer (meist 180 Tage) darf der Partner gar nicht mehr replizieren.", todo: ["Auf dem DC „repadmin /showrepl“ und „repadmin /replsummary“ ausführen.", "Erreichbarkeit, DNS-Auflösung und Firewall (RPC, Port 135 und dynamische Ports) zum Partner prüfen.", "Nach der Ursache „repadmin /syncall /AdeP“ ausführen."] },
  "m365.sync_age": { what: "Wie viele Stunden die letzte Synchronisierung von Entra Connect (oder Cloud Sync) aus dem lokalen Active Directory zurückliegt. Normal läuft sie alle 30 Minuten.", why: "Steht die Synchronisierung, kommen neue Mitarbeiter, Kennwortänderungen, Sperrungen und Gruppenänderungen nicht in Microsoft 365 an – ausgeschiedene Mitarbeiter können sich weiter anmelden.", todo: ["Auf dem Entra-Connect-Server den Dienst „Microsoft Azure AD Sync“ (ADSync) prüfen und starten.", "Im Synchronization Service Manager die letzten Läufe und Fehler ansehen.", "In PowerShell „Start-ADSyncSyncCycle -PolicyType Delta“ ausführen.", "Ist das Konto des Connectors abgelaufen oder gesperrt? Ist der Server aktuell (alte Versionen werden abgeschaltet)?"] },
  "m365.cred_days": { what: "Wie viele Tage das Geheimnis oder Zertifikat der App-Registrierung noch gültig ist (das am längsten gültige zählt).", why: "Läuft es ab, hört die Anwendung schlagartig auf zu funktionieren – Scan-to-Mail, Sicherungen, Schnittstellen oder dieses Monitoring.", todo: ["Im Entra Admin Center unter App-Registrierungen → Zertifikate & Geheimnisse ein neues Geheimnis anlegen.", "Den neuen Wert in der Anwendung eintragen (bei dieser Überwachung: am Gerät unter Bearbeiten).", "Das alte Geheimnis danach löschen. Wird die App nicht mehr gebraucht, die App-Registrierung entfernen."] },
  "conntrack.usage": { what: "Wie voll die Verbindungstabelle (conntrack) der Firewall ist – jede offene Verbindung belegt einen Eintrag.", why: "Ist die Tabelle voll, verwirft die Firewall neue Verbindungen: Webseiten laden nicht, VPN und Telefonie brechen ab.", todo: ["Prüfen, ob ein Gerät ungewöhnlich viele Verbindungen öffnet (Schadsoftware, falsch konfigurierte Anwendung).", "Bei dauerhaft hoher Last die Tabellengröße der Firewall erhöhen oder eine größere Appliance einplanen."] },
  "gw.latency": { what: "Antwortzeit des Überwachungsziels über diese Leitung, wie die OPNsense-Gateway-Überwachung (dpinger) sie misst.", why: "Steigt die Latenz deutlich, ist die Leitung überlastet oder gestört – Telefonie und Videokonferenzen leiden zuerst.", todo: ["Auslastung der Leitung prüfen (Sicherungen, große Uploads).", "Bei dauerhaft hohen Werten den Anbieter kontaktieren."] },
  "gw.loss": { what: "Anteil der verlorenen Pakete zum Überwachungsziel dieser Leitung.", why: "Paketverlust bremst jede Verbindung; ab einem Grenzwert schaltet OPNsense auf die Ausfallleitung um.", todo: ["Modem bzw. Router des Anbieters und die Kabel prüfen.", "Störung beim Anbieter melden, wenn der Verlust bleibt."] },
  "license.days": { what: "In wie vielen Tagen die Lizenz bzw. das Abonnement der Firewall abläuft (z. B. Sophos Network oder Web Protection).", why: "Läuft ein Abonnement ab, fallen seine Schutzfunktionen weg – IPS, Webfilter, Sandbox oder Support –, ohne dass die Firewall laut meldet.", todo: ["Die Verlängerung beim Händler bzw. im Sophos-Partnerportal bestellen.", "Nach der Verlängerung in der Firewall die Lizenzen synchronisieren (Sophos: Verwaltung → Lizenzierung → „Lizenzen synchronisieren“)."] },
  "m365.sub_days": { what: "In wie vielen Tagen das Abonnement endet – angezeigt für Testversionen und Abonnements, die abgelaufen oder gesperrt sind.", why: "Endet es, verlieren die Benutzer die Lizenz: erst Kulanzzeit, dann gesperrt, am Ende werden Daten gelöscht.", todo: ["Im Microsoft 365 Admin Center unter Abrechnung → Ihre Produkte das Abonnement verlängern oder kaufen.", "Bei einer Testversion entscheiden, ob sie in ein bezahltes Abonnement übergehen soll.", "Wird das Produkt nicht mehr gebraucht, die Lizenzen den Benutzern entziehen."] },
  "m365.lic_free": { what: "Wie viele Lizenzen dieses Produkts noch frei sind (gekauft minus zugewiesen).", why: "Ohne freie Lizenz lässt sich kein neuer Mitarbeiter einrichten; zu viele freie Lizenzen kosten Geld.", todo: ["Vor einem Neuzugang rechtzeitig Lizenzen nachkaufen.", "Lizenzen ausgeschiedener Mitarbeiter entziehen.", "Eine Warnschwelle für wenige freie Lizenzen am Gerät unter Schwellwerte (Messwert m365.lic_free, unterhalb) setzen."] },
  "unifi.storage_usage": { what: "Wie voll der Aufnahmespeicher von UniFi Protect ist.", why: "Ein voller Speicher ist bei Protect normal: die ältesten Aufnahmen werden überschrieben. Wächst die Zahl der Kameras, sinkt aber die Zeit, die zurückreicht.", todo: ["In Protect unter Einstellungen → Aufzeichnung die Aufbewahrungsdauer prüfen.", "Für längere Aufbewahrung eine größere oder zusätzliche Festplatte einbauen."] },
  "unifi.latency": { what: "Antwortzeit ins Internet, wie die UniFi-Konsole sie misst.", why: "Hohe Latenz macht Telefonie, Videokonferenzen und Cloud-Anwendungen zäh.", todo: ["Auslastung der Leitung prüfen (große Uploads, Sicherungen in die Cloud).", "Bei dauerhaft hohen Werten den Anbieter kontaktieren."] },
  "mssql.log_backup_age": { what: "Wie viele Stunden die letzte Sicherung des Transaktionslogs zurückliegt – für Datenbanken im Wiederherstellungsmodell „Vollständig“.", why: "Im Modell „Vollständig“ wird das Log erst nach einer Protokollsicherung wiederverwendet. Ohne sie wächst die Logdatei, bis die Platte voll ist – dann steht die Datenbank. Und eine Wiederherstellung auf einen Zeitpunkt ist nur bis zur letzten Protokollsicherung möglich.", todo: ["Im Sicherungsprogramm (Veeam: „Transaktionsprotokolle sichern“) oder per Wartungsplan regelmäßige Protokollsicherungen einrichten.", "Braucht die Datenbank keine Wiederherstellung auf einen Zeitpunkt, das Wiederherstellungsmodell auf „Einfach“ stellen.", "Ist das Log schon riesig, nach der ersten Protokollsicherung die Datei verkleinern (DBCC SHRINKFILE)."] },
  "mssql.express_usage": { what: "Wie viel der 10-GB-Grenze, die SQL Server Express je Datenbank hat, die Datendateien belegen (das Log zählt nicht).", why: "Ist die Grenze erreicht, kann die Datenbank nicht mehr wachsen – die Anwendung meldet Fehler beim Speichern und steht.", todo: ["Beim Hersteller der Anwendung nachfragen, ob alte Daten archiviert oder gelöscht werden können.", "Auf eine SQL-Server-Standard-Lizenz wechseln (z. B. über den Hersteller der Anwendung).", "Leere Bereiche freigeben, falls viel gelöscht wurde (Datenbank verkleinern)."] },
  "mssql.log_usage": { what: "Wie viel Prozent der Logdatei gerade belegt sind (DBCC SQLPERF(LOGSPACE)).", why: "Ein volles Log kann meist wachsen; ist es fest begrenzt oder die Platte voll, stoppt die Datenbank alle Änderungen.", todo: ["Unter „Log wartet auf“ steht, was die Wiederverwendung blockiert (z. B. LOG_BACKUP = Protokollsicherung fehlt, ACTIVE_TRANSACTION = lange Transaktion).", "Protokollsicherungen einrichten oder das Wiederherstellungsmodell „Einfach“ verwenden."] },
  "mssql.data_size": { what: "Wie groß die Datendateien der Datenbank sind.", why: "Der Verlauf zeigt, wie schnell die Datenbank wächst – wichtig für Plattenplatz und Sicherungsdauer.", todo: ["Starkes Wachstum mit dem Hersteller der Anwendung klären (Protokolltabellen, Anhänge)."] },
  "ad.time_offset": { what: "Wie viele Sekunden die Uhr des Domänencontrollers vom PDC-Emulator abweicht.", why: "Kerberos lehnt Anmeldungen ab, wenn Uhren mehr als 5 Minuten auseinanderliegen.", todo: ["Mit „w32tm /query /status“ die Zeitquelle prüfen.", "Mit „w32tm /resync /rediscover“ neu synchronisieren.", "Auf virtuellen DCs die Zeitsynchronisierung des Hypervisors abschalten (Hyper-V: Integrationsdienst „Zeitsynchronisierung“)."] },
  "forecast.days": { what: "In wie vielen Tagen der Speicher voll ist, wenn er so weiterwächst wie in den letzten 14 Tagen (Trend der Belegung; nach einer einmaligen Bereinigung zählt nur die Zeit danach; wird regelmäßig aufgeräumt – z. B. Garbage Collection eines Backup-Datastores –, zählt, ob der Stand vor jedem Aufräumen steigt).", why: "Die Warnung bei 85 % kommt bei schnell wachsenden Datenlaufwerken oft zu spät. Die Prognose meldet sich einen Monat vorher (Warnung unter 30, kritisch unter 7 Tagen).", todo: ["Prüfen, was wächst (Protokolle, Sicherungen, Papierkorb, Schattenkopien, Snapshots).", "Aufräumen oder den Speicher rechtzeitig vergrößern.", "Wächst der Speicher planmäßig, die Grenzen am Gerät (Bearbeiten → Schwellwerte) oder für alle unter „Schwellwerte“ anpassen (Messwert forecast.days)."] },
  "zfs.usage": { what: "Die Belegung des ZFS-Pools.",
    why: "ZFS wird ab etwa 80 % Belegung deutlich langsamer, weil es schwerer freie Blöcke findet. Bei 100 % können VMs hängen bleiben, und selbst das Löschen wird mühsam.",
    todo: ["Alte Snapshots und Sicherungen löschen.", "Nicht mehr genutzte VM-Festplatten entfernen.", "Den Pool erweitern."] },
  "zfs.scrub_age": { what: "Tage seit dem letzten vollständigen Scrub – dabei liest ZFS alle Daten und vergleicht sie mit ihren Prüfsummen.",
    why: "Nur ein Scrub findet stille Datenfehler („Bit Rot“), bevor sie beim Lesen auffallen oder eine zweite Platte ausfällt und die Redundanz fehlt. Proxmox plant normalerweise einen Scrub im Monat.",
    todo: ["Scrub starten: `zpool scrub <pool>`.", "Prüfen, ob der monatliche Scrub geplant ist (`/etc/cron.d/zfsutils-linux`)."] },
  "zfs.frag": { what: "Wie zerstückelt der freie Platz im Pool ist.", why: "Hohe Fragmentierung macht das Schreiben langsamer, ist aber kein Fehler.", todo: ["Freien Platz schaffen – Fragmentierung sinkt, wenn der Pool nicht zu voll ist."] },
  "cpu.iowait": { what: "Der Anteil der Zeit, in der die Prozessoren warten, weil Daten von den Platten noch nicht da sind (in Proxmox „IO-Verzögerung“).",
    why: "Hohe Werte bedeuten: Der Speicher ist der Engpass. VMs reagieren träge, obwohl die CPU frei ist.",
    todo: ["Prüfen, welche VM gerade viel liest oder schreibt (Gast-Datenträger in den Diagrammen).", "Sicherungen und Scrubs zeitlich entzerren.", "Langsame oder fehlerhafte Platten ausschließen (SMART-Werte)."] },
  "cpu.usage": { what: "Wie stark die Prozessoren ausgelastet sind.", why: "Dauerhaft volle CPUs machen Dienste und VMs langsam.", todo: ["Prüfen, welcher Prozess oder welche VM die Last erzeugt.", "Kurze Spitzen sind normal; der Alarm kommt erst, wenn die Last mehrere Werte lang hoch bleibt."] },
  "mem.usage": { what: "Wie viel Arbeitsspeicher belegt ist.", why: "Ist der Speicher voll, lagert das System aus oder beendet Prozesse – alles wird langsam. Unter Proxmox belegt der ZFS-Cache (ARC) viel Speicher, gibt ihn aber bei Bedarf frei.", todo: ["Größte Verbraucher suchen (VMs, Dienste).", "Bei ZFS den ARC begrenzen oder Speicher nachrüsten."] },
  "swap.usage": { what: "Wie viel ausgelagert ist (Swap).", why: "Viel Auslagerung bedeutet zu wenig Arbeitsspeicher und macht das System spürbar langsam.", todo: ["Speicherverbrauch prüfen.", "Speicher nachrüsten oder Last verteilen."] },
  "disk.usage": { what: "Die Belegung des Dateisystems.", why: "Ist es voll, können Programme und Datenbanken nicht mehr schreiben – Dienste fallen aus, Protokolle und Updates scheitern.", todo: ["Große Verzeichnisse suchen (`du -sh /*`), alte Protokolle und Sicherungen löschen.", "Datenträger vergrößern."] },
  "storage.usage": { what: "Die Belegung des Proxmox-Speichers.", why: "Ist er voll, können VMs nicht mehr schreiben und bleiben hängen; Sicherungen schlagen fehl.", todo: ["Alte Sicherungen, ISOs und Snapshots löschen.", "Speicher erweitern."] },
  "cert.days": { what: "Wie viele Tage das Zertifikat noch gültig ist.", why: "Nach Ablauf zeigen Browser eine Warnung oder verweigern die Verbindung; Programme brechen die Verbindung ab.", todo: ["Zertifikat erneuern (bei Let's Encrypt: prüfen, warum die automatische Erneuerung nicht lief).", "Bei Proxmox: Knoten → System → Zertifikate."] },
  "ping.loss": { what: "Wie viele Ping-Pakete unbeantwortet blieben.", why: "Paketverlust deutet auf Netzwerkprobleme hin (Kabel, Switch, WLAN, Überlast) – Verbindungen werden langsam oder brechen ab.", todo: ["Kabel und Switch-Port prüfen.", "Netzwerkauslastung prüfen."] },
  "ping.rtt": { what: "Wie lange ein Ping hin und zurück braucht.", why: "Hohe Laufzeiten machen Anwendungen träge.", todo: ["Netzwerkauslastung und Leitung prüfen."] },
  "http.time": { what: "Wie lange die Webseite für die Antwort braucht.", why: "Langsame Antworten ärgern Nutzer und deuten auf Überlast oder Störungen hin.", todo: ["Server-Auslastung und Protokolle der Webanwendung prüfen."] },
  "ups.battery": { what: "Der Ladestand des USV-Akkus.", why: "Fällt der Strom aus, reicht ein leerer Akku nicht, um die Server sauber herunterzufahren.", todo: ["Prüfen, ob die USV gerade auf Batterie läuft.", "Ältere Akkus (meist 3–5 Jahre) tauschen."] },
  "av.signature_age": { what: "Wie viele Tage die Virensignaturen alt sind – bei Microsoft Defender und Securepoint Antivirus.", why: "Der Virenschutz holt mehrmals am Tag neue Signaturen. Sind sie Tage alt, erkennt er neue Schadsoftware nicht – meist klemmt das Update: Windows Update oder WSUS (Defender), Internet oder Proxy.", todo: ["Defender: auf dem Server „Update-MpSignature“ in einer PowerShell als Administrator ausführen und die Fehlermeldung lesen; beim WSUS die Klassifizierung „Definitionsupdates“ genehmigen.", "Securepoint: in der Oberfläche „Aktualisieren“ starten und „log\\update.log“ im Programmordner lesen.", "Proxy und Firewall für die Update-Server freigeben (Defender: *.update.microsoft.com, Securepoint: mirrorcdn.mailsecurity.at)."] },
  "ups.runtime": { what: "Wie lange die USV die angeschlossenen Geräte noch versorgen kann.", why: "Ist die Restlaufzeit zu kurz, gehen Server bei einem Stromausfall hart aus – Daten können verloren gehen.", todo: ["Last reduzieren oder Akkus tauschen.", "Automatisches Herunterfahren (NUT) prüfen."] },
  "ups.load": { what: "Wie stark die USV belastet ist.", why: "Eine überlastete USV schaltet ab oder hält nur kurz durch.", todo: ["Geräte auf eine weitere USV verteilen."] },
  "printer.toner": { what: "Der Füllstand des Toners.", why: "Ist er leer, druckt der Drucker nicht mehr.", todo: ["Neuen Toner bestellen."] },
  "poe.usage": { what: "Wie viel des PoE-Budgets der Switch verbraucht.", why: "Ist das Budget erschöpft, versorgt der Switch neue Geräte (Kameras, Access Points, Telefone) nicht mehr mit Strom.", todo: ["Prüfen, welche Ports viel ziehen.", "Geräte auf einen weiteren PoE-Switch verteilen."] },
  "updates.security": { what: "Wie viele Sicherheitsupdates ausstehen.", why: "Offene Sicherheitslücken können angegriffen werden.", todo: ["Updates einspielen und, falls nötig, neu starten."] },
  "domain.days": { what: "Wie viele Tage die Domain noch registriert ist (laut Registry, abgefragt per RDAP).", why: "Läuft eine Domain ab, sind Webseite und E-Mail nicht mehr erreichbar – und nach der Schonfrist kann jemand anderes die Domain registrieren.", todo: ["Beim Provider oder Registrar prüfen, ob die automatische Verlängerung aktiv und die Zahlung hinterlegt ist.", "Die Domain rechtzeitig verlängern."] },
  "updates.age": { what: "Vor wie vielen Tagen Windows zuletzt ein Update installiert hat (Defender-Signaturen nicht mitgezählt).", why: "Microsoft veröffentlicht jeden Monat Sicherheitsupdates. Wer länger als einen Monat nicht patcht, hat bekannte Lücken offen – oft hängt Windows Update, ist per Richtlinie abgeschaltet oder der Server wurde nie neu gestartet.", todo: ["In „Einstellungen → Windows Update“ nach Updates suchen und Fehlermeldungen prüfen.", "Prüfen, ob WSUS oder eine Gruppenrichtlinie die Updates blockiert.", "Ein Wartungsfenster für den Patchday anlegen, damit Neustarts keine Alarme auslösen."] },
  "backup.age": { what: "Wie viele Stunden die neueste Sicherung des Gasts alt ist (aus den Sicherungsspeichern von Proxmox).", why: "Ist die letzte Sicherung zu alt, fehlen bei einem Ausfall alle Änderungen seither.", todo: ["Im Protokoll des Sicherungsjobs nachsehen, warum der Gast nicht gesichert wurde.", "Bei wöchentlichen Sicherungen die Grenze am Gerät anpassen (Bearbeiten → Schwellwerte, Messwert backup.age)."] },
  "backup.shrink": { what: "Um wie viel Prozent die neueste Sicherung kleiner ist als üblich, verglichen mit den bis zu 14 Sicherungen davor auf demselben Speicher. 0 heißt: so groß wie üblich oder größer.", why: "Eine Sicherung kann als erfolgreich gelten, obwohl Daten fehlen, etwa weil eine Platte nicht mehr mitgesichert wird oder ein Ordner nicht eingehängt war.", todo: ["Prüfen, ob alle Platten der VM gesichert werden: in Proxmox an der Platte den Haken „Backup“ ansehen.", "Im Protokoll der Sicherung nachsehen, was gesichert und was ausgelassen wurde.", "Wurden absichtlich viele Daten gelöscht, den Alarm quittieren. Nach einigen Sicherungen gilt die neue Größe als üblich."] },
  "backup.duration": { what: "Wie lange die letzte erfolgreiche Sicherung gedauert hat.", why: "Nur zur Anzeige.", todo: [] },
  "backup.longer": { what: "Um wie viel Prozent die letzte Sicherung länger gedauert hat als üblich. Gezählt wird nur, was mindestens 30 Minuten mehr und deutlich länger ist als jede Sicherung der letzten 35 Tage.", why: "Dauert eine Sicherung plötzlich viel länger, kann das an einer langsamen oder defekten Platte, am Netzwerk oder am Sicherungsziel liegen. Nach dem Neustart einer VM liest Proxmox sie für einen Backup Server einmal ganz neu, dann ist das normal.", todo: ["Wurde die VM neu gestartet oder kamen viele Daten dazu? Dann ist nichts zu tun.", "Bleibt es dabei: SMART-Werte der Platten und die Auslastung des Sicherungsziels ansehen.", "Soll das alarmieren, unter „Schwellwerte“ eine Grenze für „backup.longer“ eintragen."] },
  "job.age": { what: "Wie viele Stunden der letzte Lauf des Jobs zurückliegt (Veeam-Job oder Verify-, Sync-, Prune- und Garbage-Collection-Job des Proxmox Backup Servers).", why: "Nur zur Anzeige – ob ein Lauf fehlgeschlagen oder ausgefallen ist, zeigt der Check selbst.", todo: [] },
  "group.age": { what: "Wie viele Stunden die neueste Sicherung einer VM- oder Container-Gruppe auf dem Proxmox Backup Server alt ist.", why: "Nur zur Anzeige – ob ein Gast zu alt gesichert ist, bewertet Proxmox VE je Gast (Messwert backup.age). Sicherungen von Hosts (proxmox-backup-client) bewertet der Backup-Server selbst über backup.age.", todo: [] },
  "updates.failed": { what: "Wie viele Updates in den letzten 30 Tagen beim letzten Versuch nicht installiert werden konnten.", why: "Ein fehlgeschlagenes Update wiederholt Windows oft ohne Erfolg – die Lücke bleibt offen, und spätere kumulative Updates scheitern häufig ebenfalls.", todo: ["Im Updateverlauf den Fehlercode des Updates nachsehen.", "Freien Speicher auf C: prüfen und den Server neu starten.", "Bei wiederholtem Fehler „DISM /Online /Cleanup-Image /RestoreHealth“ und „sfc /scannow“ ausführen."] },
  "updates.pending": { what: "Wie viele Updates ausstehen.", why: "Veraltete Systeme bekommen keine Fehlerbehebungen.", todo: ["Updates im nächsten Wartungsfenster einspielen."] },
  "services.failed": { what: "Wie viele systemd-Units fehlgeschlagen sind.", why: "Ein fehlgeschlagener Dienst erledigt seine Aufgabe nicht mehr.", todo: ["Auf dem Server `systemctl --failed` ausführen und `journalctl -u <unit>` ansehen."] },
  "eventlog.errors": { what: "Fehler und kritische Ereignisse im Windows-Ereignisprotokoll der letzten 24 Stunden.", why: "Viele Fehler deuten auf Treiber-, Hardware- oder Dienstprobleme hin.", todo: ["In der Ereignisanzeige (System und Anwendung) nach den häufigsten Quellen filtern."] },
  "events.count": { what: "Wie viele Ereignisse im Zeitraum der Regel zu ihren Filtern passen – ohne die ignorierten.", why: "Die Regel steht für ein bekanntes Problem (Filter und Alarmgrenze stehen unter „Werte und Details“). Alles andere im Ereignisprotokoll wird nicht gemeldet.", todo: ["Harmlose Meldungen unten mit „Ignorieren“ ausblenden.", "Regeln ändern unter Systemprotokolle."] },
  "power.watts": { what: "Wie viel Strom der Server gerade aufnimmt (laut Management-Controller).", why: "Nur zur Anzeige – hilft beim Planen der USV-Last und zeigt ungewöhnliche Last.", todo: [] },
  "temp": { what: "Eine Temperatur des Geräts.", why: "Zu hohe Temperaturen verkürzen die Lebensdauer und können zur Notabschaltung führen.", todo: ["Lüftung und Raumtemperatur prüfen."] },
  "if.errors": { what: "Fehlerhafte Pakete auf dem Port.", why: "Meist ein Kabel-, Stecker- oder Duplex-Problem; die Verbindung wird langsam oder bricht ab.", todo: ["Kabel tauschen, Port-Geschwindigkeit und Duplex prüfen."] },
  "repl.age": { what: "Wie lange die letzte erfolgreiche Replikation her ist.", why: "Fällt der Quellknoten aus, fehlen auf dem Ziel alle Änderungen seit dieser Zeit.", todo: ["Proxmox: Replikationsprotokoll prüfen (Rechenzentrum → Replikation).", "Hyper-V: im Hyper-V-Manager Rechtsklick auf die VM → Replikation → Replikationsintegrität anzeigen; angehaltene Replikation dort fortsetzen."] },
  "docker.restarts": { what: "Wie oft Docker den Container in der letzten Stunde von selbst neu gestartet hat (Neustart-Richtlinie) – ein „docker restart“ von Hand zählt nicht.", why: "Ein automatischer Neustart heißt: Der Prozess im Container ist abgestürzt oder wurde wegen vollem Arbeitsspeicher beendet. Mehrere in Folge sind eine Neustartschleife – der Dienst ist zwischendurch immer wieder weg.", todo: ["Mit „docker logs --tail 100 <Container>“ die letzten Meldungen vor dem Absturz lesen.", "Mit „docker inspect <Container>“ unter State nachsehen: OOMKilled true heißt Arbeitsspeicher voll – Limit erhöhen oder Speicherverbrauch prüfen.", "Nach einem Image-Update auf die vorige Version zurückgehen, wenn der Fehler seitdem auftritt."] },
  "snapshot.age": { what: "Wie viele Tage der älteste Snapshot der Proxmox-VM bzw. des Containers alt ist.", why: "Snapshots sind keine Sicherung: Solange einer existiert, hält der Speicher jede Änderung seitdem fest. Auf LVM-Thin, ZFS und Ceph wächst die Belegung dadurch stetig, bis der Speicher voll ist – dann bleiben VMs stehen. Liegengebliebene Snapshots stammen oft von einem Test oder Update, das längst erledigt ist.", todo: ["In Proxmox unter VM bzw. CT → Snapshots nachsehen, ob der Snapshot noch gebraucht wird.", "Nicht mehr benötigte Snapshots dort löschen (bei laufender VM möglich).", "Wird ein Snapshot bewusst länger behalten, die Grenzen am Gerät unter Schwellwerte (Messwert snapshot.age) anpassen."] },
  "checkpoint.age": { what: "Wie viele Tage der älteste Prüfpunkt (Snapshot) der Hyper-V-VM alt ist.", why: "Prüfpunkte sind keine Sicherung: Solange einer existiert, schreibt Hyper-V jede Änderung in eine wachsende .avhdx-Differenzdatei. Die VM wird langsamer, der Datenträger läuft voll – und ist er voll, hält Hyper-V die VM an. Liegengebliebene Prüfpunkte stammen oft von einer abgebrochenen Sicherung.", todo: ["Im Hyper-V-Manager unter „Prüfpunkte“ nachsehen, ob der Prüfpunkt noch gebraucht wird.", "Nicht mehr benötigte Prüfpunkte löschen – Hyper-V führt die Differenzdatei dann im Hintergrund zusammen (bei laufender VM möglich).", "Stammt der Prüfpunkt von der Sicherungssoftware, deren letzten Job prüfen."] },
  "guest.cpu": { what: "Die CPU-Auslastung der VM bzw. des Containers.", why: "Dauerhaft volle CPUs machen den Gast langsam.", todo: ["Im Gast prüfen, was die Last erzeugt, oder mehr Kerne zuweisen."] },
  "guest.mem": { what: "Der Speicherverbrauch der VM bzw. des Containers.", why: "Ist der Speicher voll, lagert der Gast aus oder beendet Prozesse.", todo: ["Im Gast prüfen oder mehr Speicher zuweisen."] },
  "guest.disk": { what: "Wie voll die Root-Platte des Containers ist, laut Proxmox. Weitere Einhängepunkte (mp0, mp1 …) sind nicht enthalten.", why: "Ist sie voll, können die Programme im Container nicht mehr schreiben – Dienste fallen aus, Datenbanken und Updates bleiben hängen.", todo: ["Im Container große Verzeichnisse suchen (`du -xsh /*`), alte Protokolle und Paket-Caches löschen.", "In Proxmox vergrößern: Container → Ressourcen → Root-Disk → Volume-Aktion → Größe ändern."] },
};

// EXPLAIN_CHECKS: explanations of states without a metric (the device reports them itself).
const EXPLAIN_CHECKS = [
  { test: (c) => c.key === REACH_KEY, title: "Nicht erreichbar",
    what: "Das Gerät hat auf die Abfrage nicht geantwortet bzw. der Agent hat sich nicht gemeldet.",
    why: "Solange keine Daten kommen, sind alle anderen Werte veraltet – ein echter Ausfall bleibt sonst unbemerkt.",
    todo: ["Prüfen, ob das Gerät läuft und im Netzwerk erreichbar ist (Ping).", "Bei Agents: läuft der Dienst `pk95agent`?", "Zugangsdaten, Firewall und Port prüfen."] },
  { test: (c) => /^(pve:disk|smart):/.test(c.key) && /nicht mehr lesbar/.test(c.msg || ""), title: "SMART-Werte fehlen",
    what: "Die Platte hat früher SMART-Werte geliefert, jetzt lassen sie sich nicht mehr lesen.", why: "Ein drohender Ausfall bliebe unbemerkt. Auch eine sterbende Platte antwortet oft zuerst nicht mehr auf SMART-Abfragen.",
    todo: ["Auf dem Server `smartctl -a /dev/<platte>` ausführen und die Fehlermeldung ansehen.", "Kabel, USB-Gehäuse und Controller prüfen.", "Sicherungen prüfen."] },
  { test: (c) => /^(pve:disk|smart):/.test(c.key) && /FAILED/.test(c.msg || ""), title: "SMART: Platte meldet Ausfall",
    what: "Die Platte hat ihren eigenen Gesundheitstest nicht bestanden.", why: "Der Hersteller erwartet einen baldigen Ausfall; Daten sind in Gefahr.",
    todo: ["Sofort prüfen, ob die Sicherungen aktuell sind.", "Platte so bald wie möglich tauschen."] },
  { test: (c) => /^(pve:disk|smart):/.test(c.key) && /NVMe-Warnung/.test(c.msg || ""), title: "NVMe meldet eine kritische Warnung",
    what: "Die SSD hat selbst eine kritische Warnung gesetzt (siehe Meldung).", why: "Je nach Warnung ist die Reserve aufgebraucht, die Zuverlässigkeit eingeschränkt oder die SSD nur noch lesbar.",
    todo: ["Sicherungen prüfen.", "SSD tauschen."] },
  { test: (c) => /^(pve:disk|smart):/.test(c.key) && /unter Grenze/.test(c.msg || ""), title: "SMART-Wert unter Herstellergrenze",
    what: "Ein SMART-Wert hat die vom Hersteller festgelegte Grenze erreicht.", why: "Der Hersteller betrachtet die Platte damit als ausfallgefährdet.",
    todo: ["Sicherungen prüfen.", "Platte tauschen."] },
  { test: (c) => /^pve:zfs:/.test(c.key) && /DEGRADED|FAULTED|UNAVAIL|OFFLINE|REMOVED/.test(c.msg || ""), title: "ZFS-Pool eingeschränkt",
    what: "Mindestens eine Platte des Pools ist ausgefallen oder fehlt.", why: "Der Pool läuft ohne volle Redundanz weiter – fällt eine weitere Platte aus, gehen Daten verloren.",
    todo: ["`zpool status <pool>` auf dem Server ansehen.", "Defekte Platte tauschen: `zpool replace <pool> <alt> <neu>`."] },
  { test: (c) => /^pve:zfs:/.test(c.key) && /Datenfehler/.test(c.msg || ""), title: "ZFS meldet Datenfehler",
    what: "ZFS konnte Daten nicht mehr korrekt lesen und nicht reparieren.", why: "Die betroffenen Dateien oder VM-Festplatten sind beschädigt.",
    todo: ["`zpool status -v <pool>` zeigt die betroffenen Dateien.", "Diese aus der Sicherung wiederherstellen."] },
  { test: (c) => /^pve:zfs:/.test(c.key) && /nicht mehr lesbar/.test(c.msg || ""), title: "Pool-Details fehlen",
    what: "Fehlerzähler, Datenfehler und Scrub des Pools lassen sich nicht mehr abfragen.", why: "Fehler einzelner Platten blieben unbemerkt, solange der Pool noch ONLINE meldet.",
    todo: ["`zpool status <pool>` auf dem Server ansehen.", "Prüfen, ob der API-Benutzer noch das Recht `Sys.Audit` auf `/nodes` hat."] },
  { test: (c) => /^pve:zfs:/.test(c.key) && /noch nie geprüft/.test(c.msg || ""), title: "Noch kein Scrub",
    what: "ZFS hat diesen Pool noch nie vollständig geprüft.", why: "Nur ein Scrub liest alle Daten und findet beschädigte Blöcke, solange die Redundanz sie noch reparieren kann.",
    todo: ["Auf dem Server `zpool scrub <pool>` starten – am besten außerhalb der Arbeitszeit.", "Proxmox prüft Pools sonst am zweiten Sonntag im Monat von selbst (`/etc/cron.d/zfsutils-linux`)."] },
  { test: (c) => /^pve:zfs:/.test(c.key) && /Resilver/.test(c.msg || ""), title: "Resilver läuft",
    what: "ZFS baut die Redundanz nach einem Plattentausch neu auf.", why: "Bis er fertig ist, fehlt die volle Redundanz.", todo: ["Abwarten und währenddessen keine weitere Platte ziehen."] },
  { test: (c) => /^pve:(vm|ct):/.test(c.key), title: "Gast läuft nicht",
    what: "Die VM bzw. der Container ist gestoppt, obwohl „Beim Booten starten“ gesetzt ist.", why: "Die Dienste dieses Gasts sind nicht verfügbar.",
    todo: ["In Proxmox die Aufgaben-Protokolle des Gasts ansehen.", "Gast starten – oder „Beim Booten starten“ abschalten, wenn er absichtlich aus ist."] },
  { test: (c) => c.key === "pve:backup", title: "Sicherung fehlgeschlagen",
    what: "Mindestens ein Gast wurde bei der letzten Sicherung nicht gesichert.", why: "Fällt der Gast aus, fehlt eine aktuelle Sicherung.",
    todo: ["In Proxmox das Protokoll der Sicherungsaufgabe ansehen (Speicherplatz, Sperren, Snapshot-Fehler).", "Sicherung für den Gast von Hand starten."] },
  { test: (c) => /^pve:repl:/.test(c.key) && /^(überfällig|Lauf hängt|noch nie)/.test(c.msg || ""), title: "Replikation läuft nicht",
    what: "Der Job meldet keinen Fehler, läuft aber nicht nach seinem Zeitplan.", why: "Fällt der Quellknoten aus, fehlen auf dem Ziel alle Änderungen seit der letzten Synchronisierung.",
    todo: ["Auf dem Quellknoten prüfen, ob der Zeitplaner läuft: `systemctl status pvescheduler`.", "In Proxmox: Knoten → Replikation – läuft dort ein anderer Job sehr lange, warten die übrigen.", "„Jetzt planen“ startet den Job von Hand."] },
  { test: (c) => /^hv:repl:/.test(c.key), title: "Replikation gestört",
    what: "Hyper-V überträgt die Änderungen dieser VM nicht oder nicht rechtzeitig auf den anderen Server.", why: "Fällt der Primärserver aus, ist das Replikat veraltet.",
    todo: ["Im Hyper-V-Manager: Rechtsklick auf die VM → Replikation → Replikationsintegrität anzeigen.", "Angehaltene Replikation dort fortsetzen; verlangt Hyper-V eine neue Synchronisierung, sie außerhalb der Arbeitszeit starten.", "Verbindung zum anderen Server, dessen freien Speicherplatz und das Zertifikat bzw. die Anmeldung prüfen."] },
  { test: (c) => /^pve:repl:/.test(c.key), title: "Replikation fehlgeschlagen",
    what: "Die Replikation des Gasts auf den Zielknoten ist fehlgeschlagen.", why: "Fällt der Quellknoten aus, fehlen auf dem Ziel die letzten Änderungen.",
    todo: ["Die Fehlermeldung oben lesen; häufig fehlt der Speicher auf dem Ziel oder ein Snapshot passt nicht.", "In Proxmox: Rechenzentrum → Replikation → Protokoll."] },
  { test: (c) => c.key === "pve:ha", title: "Hochverfügbarkeit gestört",
    what: "Eine HA-Ressource ist im Fehlerzustand oder dem Cluster fehlt das Quorum.", why: "Die betroffenen Gäste werden bei einem Ausfall nicht automatisch neu gestartet.",
    todo: ["In Proxmox: Rechenzentrum → HA ansehen.", "Ressource im Fehlerzustand: Ursache beheben, dann deaktivieren und wieder aktivieren."] },
  { test: (c) => c.key === "pve:ceph", title: "Ceph meldet ein Problem",
    what: "Ceph ist nicht vollständig gesund (siehe Meldung).", why: "Je nach Meldung fehlen Kopien oder Daten sind nicht verfügbar.", todo: ["In Proxmox: Ceph → Status ansehen.", "`ceph health detail` auf einem Knoten ausführen."] },
  { test: (c) => /^pve:node:/.test(c.key), title: "Knoten offline",
    what: "Der Proxmox-Knoten ist im Cluster nicht erreichbar.", why: "Gäste auf dem Knoten laufen nicht (oder sind nicht erreichbar).", todo: ["Strom, Netzwerk und Konsole des Knotens prüfen."] },
  { test: (c) => /^svc:/.test(c.key) || c.key === "services", title: "Dienst läuft nicht",
    what: "Ein überwachter Dienst ist beendet oder nicht vorhanden.", why: "Was der Dienst bereitstellt, ist nicht verfügbar (z. B. Sicherung, Datenbank, Webseite).",
    todo: ["Dienst starten und prüfen, warum er beendet wurde (Windows: Ereignisanzeige, Linux: `journalctl -u <dienst>`).", "Wird er absichtlich nicht gebraucht: unter Einstellungen des Geräts ignorieren."] },
  { test: (c) => /^ev:/.test(c.key), title: "Meldungen im Systemprotokoll",
    dyn: (c) => ({ what: `Die Regel „${c.name}“ hat ${c.facts && c.facts.Alarm ? `ihre Grenze erreicht (${c.facts.Alarm})` : "Ereignisse gefunden"}.`,
      why: "Die Regel steht für ein bekanntes Problem; gewöhnliche Fehler im Protokoll werden nicht gemeldet.",
      todo: [...(c.facts && c.facts["Was tun"] ? [c.facts["Was tun"]] : []), "Die Ereignisse unten lesen. Ist eine Meldung harmlos: im Monitoring des Kunden „Ignorieren“ – sie zählt dann nicht mehr."] }) },
  { test: (c) => c.key === "systemd", title: "Fehlgeschlagene systemd-Units", what: "Mindestens eine systemd-Unit ist fehlgeschlagen.", why: "Ihre Aufgabe wird nicht erledigt.", todo: ["`systemctl --failed` und `journalctl -u <unit>` ansehen."] },
  { test: (c) => c.key === "discovery", title: "Dienste zu entscheiden",
    what: "Das Gerät meldet neue Dienste, oder bekannte Dienste fehlen.", why: "Neue Dienste werden noch nicht alarmiert; verschwundene können auf einen gelöschten Gast oder einen Ausfall hindeuten.",
    todo: ["Im Monitoring des Kunden auf der Geräteseite unter „Neu gefunden“ und „Verschwunden“ entscheiden."] },
  { test: (c) => /^snmp:if:/.test(c.key), title: "Port ohne Verbindung",
    what: "Der Switch-Port hat keinen Link, obwohl für ihn „Alarm bei Link-Ausfall“ eingeschaltet ist.", why: "Das angeschlossene Gerät ist nicht erreichbar.", todo: ["Kabel und Gegenstelle prüfen."] },
];

// thrHit judges a value against a threshold like the server: "crit", "warn" or "".
function thrHit(t, v) {
  if (!t || t.disabled || !isNum(v)) return "";
  const hit = (lim) => isNum(lim) && (t.below ? v <= lim : v >= lim);
  return hit(t.crit) ? "crit" : hit(t.warn) ? "warn" : "";
}
// explainCtx: the names the commands of a check refer to ("<platte>", "<pool>", "<dienst>").
function explainCtx(c) {
  const p = String(c.key).split(":"), fa = c.facts || {};
  if (p[0] === "pve" && p[1] === "disk") return { platte: p.slice(3).join(":") }; // the texts say /dev/<platte>
  if (p[0] === "pve" && p[1] === "zfs") return { pool: p.slice(3).join(":") };
  if (p[0] === "svc") return { dienst: fa.Dienstname || p.slice(1).join(":") };
  return {};
}
// codeText renders `…` as <code> in an escaped text and fills in the names of ctx.
const codeText = (s, ctx = {}) => esc(String(s).replace(/<(platte|pool|dienst)>/g, (m, k) => ctx[k] || m)).replace(/`([^`]+)`/g, "<code>$1</code>");
function explainBlock(e, head, ctx) {
  return `<div class="pk-stack">${head}
    <dl class="ze-explain"><dt>Was ist das?</dt><dd>${codeText(e.what, ctx)}</dd>${e.why ? `<dt>Warum ist das wichtig?</dt><dd>${codeText(e.why, ctx)}</dd>` : ""}
    ${(e.todo || []).length ? `<dt>Was tun?</dt><dd><ul class="pk-bullets">${e.todo.map((x) => `<li>${codeText(x, ctx)}</li>`).join("")}</ul></dd>` : ""}</dl></div>`;
}
// explainHTML: why the check is bad (the metrics over their threshold, else the state the
// device reports) and, folded, what its other values mean. thr(name, inst) returns the
// effective threshold of a metric or null.
function explainHTML(c, thr) {
  if (!c) return "";
  const bad = c.state === "warn" || c.state === "crit" || (isQuiet(c) && MUTED_TITLE[c.muted]);
  const seen = new Set(), hits = [], others = [];
  for (const m of c.metrics || []) {
    const e = EXPLAIN[m.n];
    if (!e) continue;
    const t = thr(m.n, m.i || ""), lvl = thrHit(t, m.v);
    if (bad && lvl) hits.push({ m, e, t, lvl });
    else if (!seen.has(m.n)) { seen.add(m.n); others.push({ m, e }); }
  }
  let checkExp = bad && !hits.length ? EXPLAIN_CHECKS.find((x) => x.test(c)) : null;
  if (checkExp && checkExp.dyn) checkExp = { title: checkExp.title, ...checkExp.dyn(c) };
  const ctx = explainCtx(c);
  let out = "";
  if (hits.length || checkExp) {
    out += panel("Was bedeutet das?", `<div class="pk-stack">${hits.map((x) => explainBlock(x.e, `<p><b>${esc(instLabel(x.m.n, ""))}: ${esc(fmtVal(x.m.v, mUnit(x.m)))}</b> ${sevPill(x.lvl)} <span class="pk-muted">${esc(thrText(x.t))}</span></p>`, ctx)).join("")}${checkExp ? explainBlock(checkExp, `<p><b>${esc(checkExp.title)}</b> ${statePill(c.muted || c.state)}</p>`, ctx) : ""}</div>`);
  }
  if (others.length) {
    out += `<details class="pk-panel mo-fold" data-keep="exp"><summary><b>Was wird hier gemessen?</b> <span class="pk-muted">${esc(others.map((o) => metricLabel(o.m.n)).join(", "))}</span></summary>
      <div class="pk-stack">${others.map((o) => explainBlock(o.e, `<p><b>${esc(metricLabel(o.m.n))}</b> <span class="pk-muted">zurzeit ${esc(fmtVal(o.m.v, mUnit(o.m)))}</span></p>`, ctx)).join("")}</div></details>`;
  }
  return out;
}

// ---------- events of a rule for system logs ----------
const EV_LEVELS = [[1, "Kritisch"], [2, "Fehler"], [3, "Warnung"], [4, "Information"], [0, "Überwachung"]];
const LX_LEVELS = [[0, "Notfall"], [1, "Alarm"], [2, "Kritisch"], [3, "Fehler"], [4, "Warnung"], [5, "Hinweis"], [6, "Info"], [7, "Debug"]];
const evLinux = (e) => e.log === "journal" || e.log === "kernel";
const evLevelName = (l, linux) => ((linux ? LX_LEVELS : EV_LEVELS).find(([v]) => v === l) || [0, linux ? "Info" : "Information"])[1];
const evLevelPill = (l, linux) => pill(evLevelName(l, linux), linux ? (l <= 3 ? "red" : l === 4 ? "yellow" : "") : l === 1 || l === 2 ? "red" : l === 3 ? "yellow" : "");
const evFirstLine = (s) => String(s || "").trim().split(/\r?\n/)[0];
function eventTable(events) {
  return tableWrap(sortTh("Zeit") + sortTh("Quelle") + sortTh("Stufe") + th("Meldung"), events.map((e) => {
    const first = evFirstLine(e.msg), more = String(e.msg || "").trim() !== first, lx = evLinux(e);
    const sub = lx ? [e.log === "kernel" ? "Kernel" : "", e.unit || ""].filter(Boolean).join(" · ") || "Journal" : `ID ${int(e.id)} · ${e.log}`;
    const fk = esc([e.device_id, e.check_key, e.t, e.id, first].join("|")); // the event, however the list moves
    return `<tr><td class="pk-nowrap" data-value="${int(e.t)}">${esc(fmtTime(e.t))}<small>${esc(fmtAgo(e.t))}</small></td>
      <td data-label="Quelle" class="pk-break--any">${esc(e.src)}<small>${esc(sub)}</small></td><td data-label="Stufe">${evLevelPill(e.lvl, lx)}</td>
      <td data-label="Meldung" class="pk-break--any">${!e.msg ? NONE : more ? `<details data-keep="${fk}"><summary class="pk-link" data-fk="msg:${fk}">${esc(first)}</summary><div class="mo-prewrap">${esc(e.msg)}</div></details>` : esc(first)}</td></tr>`;
  }).join(""));
}
