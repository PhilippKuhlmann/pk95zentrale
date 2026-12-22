"use strict";
// One device of a customer: load, charts and all checks, from what its container sent. Nothing
// here needs access to the network of the customer.

const RANGES = [["1h", "1 Std.", 3600], ["6h", "6 Std.", 21600], ["24h", "24 Std.", 86400], ["7d", "7 Tage", 604800], ["30d", "30 Tage", 2592000], ["1y", "1 Jahr", 31536000]];
// series shown at the top, in this order; everything else is one click away at its check
const TOP_SERIES = ["cpu.usage", "mem.usage", "disk.usage", "storage.usage", "swap.usage", "net.rx", "if.rx", "ping.rtt", "http.time", "tcp.time", "dns.time", "ping.loss", "ups.battery", "ups.load", "ups.runtime", "temp", "printer.toner", "poe.usage", "cert.days"];
const PAIRS = { "net.rx": "net.tx", "if.rx": "if.tx", "guest.netin": "guest.netout", "guest.diskread": "guest.diskwrite" };
const PAIR_TITLES = { "net.rx": "Netzwerk", "if.rx": "Port", "guest.netin": "Netzwerk des Gasts", "guest.diskread": "Datenträger des Gasts" };
const MAX_LINES = 8, MAX_PAIRS = 4;

const deviceHref = (inst, dev) => `/instances/${enc(inst)}/devices/${enc(dev)}`;
const deviceLink = (inst, dev, html, cls = "") => `<a class="${cls}" href="${esc(deviceHref(inst, dev))}" data-go>${html}</a>`;

// chartGroups turns series into charts: one per metric with a line per instance; what is received
// and sent shares a chart per port. more counts what did not fit.
function chartGroups(series, label) {
  const out = [], second = new Set(Object.values(PAIRS));
  for (const [name, list] of groupBy(series.filter((s) => !second.has(s.name)), (s) => s.name)) {
    const sorted = [...list].sort((a, b) => (b.last_value || 0) - (a.last_value || 0));
    if (PAIRS[name]) {
      for (const s of sorted.slice(0, MAX_PAIRS)) {
        const o = series.find((x) => x.name === PAIRS[name] && x.instance === s.instance && x.device === s.device);
        out.push({ name, unit: s.unit, title: label(s).startsWith(PAIR_TITLES[name]) ? label(s) : `${PAIR_TITLES[name]} ${label(s)}`.trim(), series: [{ ...s, label: /disk/.test(name) ? "Lesen" : "Empfangen" }, ...(o ? [{ ...o, label: /disk/.test(name) ? "Schreiben" : "Gesendet" }] : [])], more: 0 });
      }
      if (sorted.length > MAX_PAIRS) out[out.length - 1].more = sorted.length - MAX_PAIRS;
      continue;
    }
    out.push({ name, unit: list[0].unit, title: metricLabel(name), series: sorted.slice(0, MAX_LINES).map((s) => ({ ...s, label: label(s) || metricLabel(name) })), more: Math.max(0, sorted.length - MAX_LINES) });
  }
  return out;
}

// showCharts draws groups into box for the last span seconds.
async function showCharts(box, inst, groups, span, alive) {
  if (!groups.length) { box.innerHTML = ""; return; }
  if (!qs(".chart-panel", box)) {
    box.innerHTML = groups.map((g, i) => `<div class="panel chart-panel"><div class="panel-head"><div class="panel-title">${esc(g.title)}</div></div><div class="legend" data-leg="${i}"></div>
      <div class="chart-box" tabindex="0" role="img" aria-label="${esc(`Verlauf: ${g.title}`)}" data-chart="${i}"><div class="flex muted small"><span class="spinner"></span> Lade …</div></div></div>`).join("");
  }
  await Promise.all(groups.map(async (g, i) => {
    const at = qs(`[data-chart="${i}"]`, box);
    try {
      const r = await GET(`/api/instances/${enc(inst)}/values?span=${span}&series=${g.series.map((s) => s.id).join(",")}`);
      if (!alive() || !at.isConnected) return;
      const byId = new Map(r.series.map((s) => [s.id, s]));
      const list = g.series.map((s) => ({ ...s, ...(byId.get(s.id) || {}), label: s.label }));
      const draw = () => drawChart(at, list, g.unit, r.from, r.to, Math.max(...list.map((s) => s.step || 0), 60));
      qs(`[data-leg="${i}"]`, box).innerHTML = list.map((s, k) => `<span><i class="sw s${k % N_COLORS}"></i>${esc(s.label)} <b>${esc(fmtVal(s.last_value, g.unit))}</b>${avgHTML(s, g.unit)}</span>`).join("") + (g.more ? `<span class="muted">${g.more} weitere bei den Checks</span>` : "");
      draw();
      at.redraw = draw;
    } catch (e) { if (at.isConnected) at.innerHTML = `<div class="muted small">Verlauf nicht abrufbar: ${esc(e.message)}</div>`; }
  }));
}
let chartResize = null;
window.addEventListener("resize", () => { clearTimeout(chartResize); chartResize = setTimeout(() => qsa(".chart-box").forEach((b) => b.redraw && b.redraw()), 150); });

const NOTES = {
  old: ["Keine Checks und Messwerte", "Das PK95 Monitoring dieses Kunden schickt bisher nur Zustand und Alarme. Es braucht eine neuere Version. Ist sie schon installiert: dort unter <i>Einstellungen → Schnittstellen → Zentrale</i> „Checks und Messwerte übermitteln“ einschalten."],
  wait: ["Checks und Messwerte kommen gleich", "Der Container schickt sie mit einer der nächsten Übertragungen."],
};

PAGES["/instances/:id/devices/:dev"] = async (el, token) => {
  const [, , inst, , dev] = location.pathname.split("/").map(decodeURIComponent);
  const alive = () => token === pageToken;
  const f = { q: "", bad: false }, open = new Set();
  let range = RANGES.some(([k]) => k === lsGet("pk95zen-range")) ? lsGet("pk95zen-range") : "24h";
  const span = () => RANGES.find(([k]) => k === range)[2];
  let v, groups = [];

  const partName = (id) => { const p = v.parts.find((x) => x.id === id); return p ? p.name : ""; };
  // a network check stores its values under its id: its name says more
  const label = (s) => {
    const p = v.parts.find((x) => x.id === s.device), c = p && p.checks.find((x) => x.key === s.check_key);
    const what = c && s.check_key === "net:" + s.instance ? c.name : s.instance;
    return v.parts.length > 1 ? [partName(s.device), what].filter(Boolean).join(" · ") : what;
  };

  const drawHead = () => {
    const d = v.device, i = v.instance;
    const late = v.time && nowSec() - v.time > Math.max(900, 3 * 60 * int(i.interval));
    qs("[data-head]", el).innerHTML = pageHead(`${esc(d.name)} ${statePill(devState(d))}`,
      [esc(TYPE_LABELS[d.type] || d.type), d.host ? `<span class="mono">${esc(d.host)}</span>` : "", d.group ? esc(d.group) : "", v.time ? `Werte ${esc(fmtAgo(v.time))}` : ""].filter(Boolean).join(" · "),
      "", [instHref(inst, "devices"), i.name]) +
      (i.raw === "offline" ? callout("red", "Kunde nicht erreichbar", `Zu sehen ist der letzte bekannte Stand${v.time ? ` von ${esc(fmtTime(v.time, true))}` : ""}.`)
        : late ? callout("yellow", "Diese Werte sind alt", `Das Monitoring des Kunden meldet sich, hat aber seit ${esc(fmtTime(v.time, true))} keine Checks und Messwerte mehr geschickt.`) : "") +
      (NOTES[v.note] && i.raw !== "offline" ? callout("", NOTES[v.note][0], NOTES[v.note][1]) : "") +
      (d.message ? `<div class="panel"><span class="${d.state === "crit" ? "cs-crit" : ""}">${esc(d.message)}</span></div>` : "") +
      ([d.cpu, d.mem, d.disk].some(isNum) ? `<div class="panel"><div class="load-grid">${[["CPU", d.cpu], ["Arbeitsspeicher", d.mem], ["Vollste Festplatte", d.disk]].filter(([, x]) => isNum(x)).map(([l, x]) => `<div><div class="l"><span>${l}</span></div>${pctBar(x)}</div>`).join("")}</div></div>` : "");
  };

  const drawCharts = () => showCharts(qs("[data-charts]", el), inst, groups, span(), alive);
  const seriesOf = (part, c) => v.series.filter((s) => s.device === part.id && s.check_key === c.key);
  const openChecks = () => qsa("[data-detail]", el).forEach((td) => {
    const [pi, ci] = td.dataset.detail.split(":").map(Number), part = v.parts[pi], c = part.checks[ci];
    showCharts(qs(".charts", td), inst, chartGroups(seriesOf(part, c), label), span(), alive);
  });

  const drawChecks = () => {
    const q = f.q.trim().toLowerCase(), all = [];
    v.parts.forEach((p, pi) => p.checks.forEach((c, ci) => all.push({ p, c, id: `${pi}:${ci}`, key: `${p.id}|${c.key}|${c.name}`, g: [v.parts.length > 1 ? p.name : "", c.group || "Weitere"].filter(Boolean).join(" · ") })));
    const list = all.filter(({ c, g }) => (!f.bad || ["warn", "crit"].includes(c.state)) && (!q || [c.name, c.msg, g].some((x) => String(x || "").toLowerCase().includes(q))));
    const worst = (rows) => Math.max(...rows.map((r) => RANK[r.c.state] || 0));
    const sections = [...groupBy(list, (r) => r.g)].sort((a, b) => worst(b[1]) - worst(a[1]));
    const row = ({ p, c, id, key }) => {
      const x = (c.values || [])[0], more = (c.values || []).length || Object.keys(c.facts || {}).length, on = open.has(key);
      return `<tr><td data-l="Zustand">${statePill(c.state)}</td>
        <td data-l="Check">${more ? `<button type="button" class="ck-open" data-ck="${esc(key)}" aria-expanded="${on}">${esc(c.name || c.key)}</button>` : `<span class="t-main">${esc(c.name || c.key)}</span>`}</td>
        <td data-l="Meldung" class="small ${c.state === "crit" ? "cs-crit" : ""}">${esc(c.msg || "")}${c.acked ? ' <span class="muted">quittiert</span>' : ""}</td>
        <td data-l="Wert" class="ck-val small">${!x ? "" : x.u === "%" && /usage$|cpu$|mem$/.test(x.n) ? pctBar(x.v, metricLabel(x.n), false, c.state) : `<span title="${esc(metricLabel(x.n))}">${esc(fmtVal(x.v, x.u))}</span>`}</td>
        <td data-l="Seit" class="nowrap small muted" title="${esc(fmtTime(c.since, true))}">${c.since ? esc(fmtAgo(c.since)) : ""}</td></tr>` +
        (on ? `<tr class="ck-expand"><td colspan="5" data-detail="${id}">${Object.keys(c.facts || {}).length ? `<table class="kv">${Object.entries(c.facts).map(([k, t]) => `<tr><td>${esc(k)}</td><td>${esc(t)}</td></tr>`).join("")}</table>` : ""}
          ${(c.values || []).length > 1 ? `<div class="legend">${c.values.map((y) => `<span>${esc(metricLabel(y.n))}${y.i && !c.key.startsWith("net:") ? " " + esc(y.i) : ""} <b>${esc(fmtVal(y.v, y.u))}</b></span>`).join("")}</div>` : ""}<div class="charts"></div></td></tr>` : "");
    };
    qs("[data-count]", el).textContent = list.length === all.length ? `${all.length}` : `${list.length} von ${all.length}`;
    qs("[data-list]", el).innerHTML = !list.length ? `<div class="row muted">${all.length ? "Kein Check passt zum Filter." : "Keine Checks."}</div>` :
      `<div class="table-wrap"><table class="resp ck-table"><thead><tr><th>Zustand</th><th>Check</th><th>Meldung</th><th>Wert</th><th>Seit</th></tr></thead><tbody>
      ${sections.map(([g, rows]) => `<tr class="ck-group"><td colspan="5">${esc(g)}</td></tr>${rows.sort((a, b) => (RANK[b.c.state] || 0) - (RANK[a.c.state] || 0)).map(row).join("")}`).join("")}</tbody></table></div>`;
    qsa("[data-ck]", el).forEach((b) => b.onclick = () => {
      const k = b.dataset.ck;
      if (open.has(k)) open.delete(k); else open.add(k);
      drawChecks();
      const n = qsa("[data-ck]", el).find((x) => x.dataset.ck === k);
      if (n) n.focus({ preventScroll: true });
    });
    openChecks();
  };

  const load = async (first) => {
    const got = await GET(`/api/instances/${enc(inst)}/devices/${enc(dev)}`);
    if (!alive()) return;
    v = got;
    const before = groups.map((g) => g.series.map((s) => s.id)).join("|");
    groups = chartGroups(v.series.filter((s) => TOP_SERIES.includes(s.name) || TOP_SERIES.some((n) => PAIRS[n] === s.name)), label)
      .sort((a, b) => TOP_SERIES.indexOf(a.name) - TOP_SERIES.indexOf(b.name));
    if (first) {
      el.innerHTML = `<div data-head></div>
        <div data-history><div class="chart-bar"><div class="seg" role="group" aria-label="Zeitraum">${RANGES.map(([k, l]) => `<button type="button" data-range="${k}" aria-pressed="${k === range}">${l}</button>`).join("")}</div></div><div class="charts" data-charts></div></div>
        <div class="panel flush" data-checks><div class="panel-head"><div class="panel-title">Checks <span class="muted small" data-count></span></div>
          <div class="actions"><label class="check small"><input type="checkbox" data-bad> Nur mit Problemen</label><input type="search" data-q placeholder="Check suchen …" aria-label="Check suchen"></div></div><div data-list></div></div>`;
      qsa("[data-range]", el).forEach((b) => b.onclick = () => {
        range = b.dataset.range; lsSet("pk95zen-range", range);
        qsa("[data-range]", el).forEach((x) => x.setAttribute("aria-pressed", x === b));
        drawCharts(); openChecks();
      });
      qs("[data-q]", el).oninput = (e) => { f.q = e.target.value; drawChecks(); };
      qs("[data-bad]", el).onchange = (e) => { f.bad = e.target.checked; drawChecks(); };
    }
    drawHead();
    qs("[data-history]", el).hidden = !v.series.length;
    qs("[data-checks]", el).hidden = !v.parts.length;
    if (before !== groups.map((g) => g.series.map((s) => s.id)).join("|")) qs("[data-charts]", el).innerHTML = "";
    drawChecks();
    drawCharts();
  };
  await load(true);
  every(60000, token, () => load(false));
};
