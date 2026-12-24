// PK95 Zentrale web UI: dashboards, their page on a TV and the central thresholds.
// The grid (settle, freeSpot, closeGaps, dragging) and the page of a screen follow PK95 Monitoring;
// the tiles are the Zentrale's own (internal/core/boards.go).
"use strict";

// ---------- grid ----------
const GRID = 24, GRID_ROW = 24; // columns, and height of a row in px (as in zentrale.css)
const GRID_MIN = 720; // px: below, the tiles stand one below the other

// Layouts are lists of {id, x, y, w, h} in grid units.
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const byPlace = (a, b) => a.y - b.y || a.x - b.x;
const place = ({ id, x, y, w, h }) => ({ id, x, y, w, h });
// settle keeps the tile id where it is and moves others down that it (or one moved before) covers.
function settle(list, id) {
  const out = list.filter((t) => t.id === id).map(place);
  for (const t of list.filter((t) => t.id !== id).map(place).sort(byPlace)) {
    for (let o; (o = out.find((x) => overlap(x, t)));) t.y = o.y + o.h;
    out.push(t);
  }
  return out;
}
// freeSpot finds the first place for w × h, from row y on.
function freeSpot(list, w, h, y = 0) {
  for (;; y++) for (let x = 0; x + w <= GRID; x++) if (!list.some((t) => overlap(t, { x, y, w, h }))) return { x, y, w, h };
}
// closeGaps moves every tile up as far as it goes.
function closeGaps(list) {
  const out = [];
  for (const t of list.map(place).sort(byPlace)) {
    while (t.y > 0 && !out.some((o) => overlap(o, { ...t, y: t.y - 1 }))) t.y--;
    out.push(t);
  }
  return out;
}

// putTile gives a tile on the page the place t.
function putTile(sec, t) {
  sec.style.gridArea = `${t.y + 1} / ${t.x + 1} / span ${t.h} / span ${t.w}`;
  sec.style.order = t.y * GRID + t.x;
  sec.style.setProperty("--th", t.h * GRID_ROW + "px");
}

// ---------- kinds of tiles ----------
// kind → label, icon, size of a new one, smallest size, what it shows
const KINDS = {
  status: { l: "Gesamtzustand", ic: "pulse", size: [18, 5], min: [6, 4], d: "Wie viele Kunden, Geräte und Alarme in Ordnung sind" },
  customers: { l: "Kundenfelder", ic: "apps", size: [14, 18], min: [5, 5], d: "Ein Feld je Kunde in der Farbe seines Zustands" },
  problems: { l: "Offene Probleme", ic: "warn", size: [12, 18], min: [6, 5], d: "Kunden, die offline sind, und offene Alarme" },
  number: { l: "Zahl", ic: "info", size: [5, 6], min: [3, 4], d: "Ein einzelner Wert, groß" },
  donut: { l: "Ring", ic: "chart", size: [8, 10], min: [4, 6], d: "Anteile der Zustände" },
  bar: { l: "Balken", ic: "list", size: [10, 13], min: [5, 5], d: "Kunden oder Geräte im Vergleich" },
  column: { l: "Alarmverlauf", ic: "chart", size: [12, 12], min: [6, 6], d: "Neue Alarme je Stunde oder Tag" },
  timeline: { l: "Zustandsbalken", ic: "clock", size: [24, 12], min: [8, 4], d: "Zustand jedes Kunden über die Zeit" },
  events: { l: "Ereignisse", ic: "bell", size: [12, 14], min: [6, 5], d: "Was in den letzten 24 Stunden passiert ist" },
  text: { l: "Text", ic: "pencil", size: [12, 5], min: [3, 2], d: "Eigener Text, z. B. eine Überschrift" },
  clock: { l: "Uhr", ic: "clock", size: [6, 5], min: [3, 3], d: "Uhrzeit, Datum und ob die Werte aktuell sind" },
};
const MEASURES = {
  number: { customers_bad: "Kunden mit Problemen", customers: "Kunden", customers_ok: "Kunden in Ordnung", offline: "Kunden offline", devices: "Geräte", devices_ok: "Geräte in Ordnung", devices_warn: "Geräte mit Warnung", devices_crit: "Kritische Geräte", alerts: "Offene Alarme", alerts_crit: "Kritische Alarme", alerts_warn: "Warnungen", alerts_new: "Neue Alarme", availability: "Erreichbarkeit", checks: "Überwachte Checks" },
  donut: { devices: "Geräte nach Zustand", customers: "Kunden nach Zustand", alerts: "Offene Alarme", checks: "Checks nach Zustand" },
  bar: { alerts: "Offene Alarme je Kunde", alerts_new: "Neue Alarme je Kunde", devices_bad: "Geräte mit Problemen je Kunde", devices: "Geräte je Kunde", availability: "Erreichbarkeit je Kunde", cpu: "CPU-Auslastung der Geräte", mem: "Arbeitsspeicher der Geräte", disk: "Vollste Festplatte der Geräte" },
};
const SHOWS = { // key, label, on in a new tile
  status: [["customers", "Kunden", 1], ["devices", "Geräte", 1], ["alerts", "Alarme", 1]],
  customers: [["problem", "Schlimmstes Problem", 1], ["devices", "Zahl der Geräte", 1], ["seen", "Letzter Kontakt", 0], ["bad", "Nur Kunden mit Problemen", 0]],
  problems: [["offline", "Kunden offline", 1], ["crit", "Kritische Alarme", 1], ["warn", "Warnungen", 1], ["acked", "Auch quittierte", 0]],
  events: [["info", "Auch Informationen", 0]],
  clock: [["seconds", "Sekunden", 0], ["date", "Datum", 1], ["live", "Stand der Werte", 1]],
};
const RANGE_L = { "24h": "24 Stunden", "7d": "7 Tage", "30d": "30 Tage" };
const SORTS = { customers: [["state", "Probleme zuerst"], ["name", "Nach Name"]], timeline: [["state", "Probleme zuerst"], ["name", "Nach Name"]], bar: [["value", "Größte zuerst"], ["value_asc", "Kleinste zuerst"], ["name", "Nach Name"]] };
const SIZES = [["s", "Klein"], ["m", "Mittel"], ["l", "Groß"], ["xl", "Sehr groß"]];
const hasRange = (t) => t.kind === "timeline" || t.kind === "column" || t.measure === "availability" || t.measure === "alerts_new";
const hasSize = (t) => ["customers", "problems", "events", "text"].includes(t.kind);
const hasLimit = (t) => ["customers", "problems", "bar", "timeline", "events"].includes(t.kind);
const noData = (t) => t.kind === "text" || t.kind === "clock";
const bareTile = (t) => !t.title && ["status", "clock", "text"].includes(t.kind);
const tileTitle = (t) => t.title || ((MEASURES[t.kind] || {})[t.measure]) || (KINDS[t.kind] || KINDS.text).l;
const tileSub = (t) => (hasRange(t) ? RANGE_L[t.range] || "" : t.kind === "events" ? "24 Stunden" : "");
const defaultLimit = (kind) => (kind === "bar" ? 10 : 100);

// ---------- drawing ----------
// boardLive: when the values on the page were last read, and whether the last attempt failed.
let boardLive = { at: 0, err: false };
// tvPage is the page of long lists on a TV, which has nobody to scroll; null in the browser.
let tvPage = null;
const CLOCK_F = { t: new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" }), s: new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit" }), d: new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" }), k: new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }) };
// The state must not depend on the colour alone: every one has its word, its symbol and its own
// pattern (ze-s-… in zentrale.css; "off" = offline).
const S_CLS = { __proto__: null, offline: "off", crit: "crit", warn: "warn", ok: "ok", maintenance: "maint" };
const sCls = (s) => S_CLS[s] || "none";
const S_LABEL = { __proto__: null, offline: "Offline", crit: "Kritisch", warn: "Warnung", ok: "OK", maintenance: "Wartung", unknown: "Unbekannt", new: "Wartet auf Daten", disabled: "Deaktiviert", acked: "Quittiert", info: "Info" };
const S_ICON = { __proto__: null, offline: "signal", crit: "x", warn: "warn", ok: "check", maintenance: "wrench", info: "info" };
const S_ORDER = ["offline", "crit", "warn", "acked", "unknown", "new", "maintenance", "ok"];
// itemTag wraps an entry in a link to its customer where there is one to follow.
const itemTag = (it, cls, html, tab = "", attrs = "") => (it.id && tvPage === null ? `<a class="${cls}" href="${instHref(it.id, tab)}" data-go ${attrs}>${html}</a>` : `<div class="${cls}" ${attrs}>${html}</div>`);
const tileNote = (text, ic = "check") => `<div class="ze-tile__note${ic === "check" ? " ze-green" : ""}">${icon(ic)}<span>${esc(text)}</span></div>`;

// paged cuts a list to what fits; on a TV the pages take turns, in the browser the tile scrolls.
function paged(box, items, per) {
  const pages = Math.ceil(items.length / Math.max(1, per));
  if (tvPage === null || pages <= 1) { delete box.dataset.pages; return { list: items, foot: "" }; }
  const p = tvPage % pages;
  box.dataset.pages = pages;
  return { list: items.slice(p * per, (p + 1) * per), foot: `<div class="ze-dots">${dots(pages, p)}</div>` };
}
const dots = (n, cur) => Array.from({ length: n }, (_, i) => `<i${i === cur ? ' class="ze-on"' : ""}></i>`).join("");

const DRAW = {
  status(box, t, d) {
    const L = { customers: "Kunden", devices: "Geräte", alerts: "Alarme" };
    box.innerHTML = `<div class="ze-status">${t.show.map((k) => {
      const c = (d.status || {})[k] || {}, n = (s) => int(c[s]);
      const total = Object.entries(c).reduce((a, [s, v]) => a + (s === "disabled" ? 0 : int(v)), 0);
      const bad = n("offline") + n("crit") + n("warn");
      const st = n("offline") || n("crit") ? "crit" : n("warn") ? "warn" : k === "alerts" || n("ok") ? "ok" : "";
      const big = k === "alerts" ? String(bad) : `${n("ok")}<small>/${total}</small>`;
      const parts = [["offline", "offline", "ze-red"], ["crit", "kritisch", "ze-red"], ["warn", n("warn") === 1 ? "Warnung" : "Warnungen", "ze-yellow"], ["maintenance", "Wartung", ""], ["acked", "quittiert", ""]].filter(([s]) => n(s)).map(([s, l, cls]) => `<span class="${cls}">${n(s)} ${l}</span>`).join("");
      return `<div class="ze-stat"><span class="ze-sign ze-s-${sCls(st)}">${icon(S_ICON[st] || "clock")}</span><b>${big}</b><div><span>${L[k]}</span>${parts || `<span class="pk-muted">${k === "alerts" ? "keine offen" : total ? "alle in Ordnung" : "noch keine"}</span>`}</div></div>`;
    }).join("")}</div>`;
  },
  customers(box, t, d) {
    const items = d.items || [];
    if (!items.length) { box.innerHTML = tileNote(t.show.includes("bad") ? "Alle Kunden in Ordnung" : "Noch keine Kunden", t.show.includes("bad") ? "check" : "apps"); return; }
    const [w, h] = { s: [130, 46], m: [180, 74], l: [260, 104], xl: [360, 140] }[t.size] || [180, 74], gap = 8;
    const cols = Math.max(1, Math.floor((box.clientWidth + gap) / (w + gap))), rows = Math.max(1, Math.floor((box.clientHeight + gap) / (h + gap)));
    const fits = items.length <= cols * rows;
    const { list, foot } = paged(box, items, cols * Math.max(1, Math.floor((box.clientHeight - 14 + gap) / (h + gap))));
    // few customers fill the tile (as many columns as give well shaped fields), many keep the size chosen
    let useCols = cols, rowH = h;
    if (fits) {
      let best = Infinity;
      for (let c = Math.min(cols, items.length); c >= 1; c--) {
        const n = Math.ceil(items.length / c), fh = Math.min((box.clientHeight + gap) / n - gap, h * 1.8), fw = (box.clientWidth + gap) / c - gap, off = Math.abs(Math.log(fw / fh / 3));
        if (n <= rows && off < best) { best = off; useCols = c; rowH = Math.floor(fh); }
      }
    }
    box.innerHTML = `<div class="ze-fields ze-z-${esc(t.size || "m")}" style="--cols:${useCols};--row:${rowH}px">${list.map((x) => {
      const word = S_LABEL[x.state] || S_LABEL.unknown;
      const facts = [x.devices ? (x.bad ? `${int(x.bad)} von ${int(x.devices)} Geräten` : plural(int(x.devices), "Gerät", "Geräte")) : "", x.ts ? fmtAgo(x.ts) : ""].filter(Boolean).join(" · ");
      return itemTag(x, `ze-field ze-f-${sCls(x.state)}`, `<b>${icon(S_ICON[x.state] || "clock")}<span>${esc(x.name)}</span></b><span>${esc(x.message && x.state !== "ok" ? `${word}: ${x.message}` : word)}</span>${facts ? `<span class="ze-field__facts">${esc(facts)}</span>` : ""}`, "", `data-pk-tip="${esc(`${x.name}: ${word}${x.message ? ", " + x.message : ""}`)}"`);
    }).join("")}</div>${foot}`;
  },
  list(box, t, d, none) {
    const items = d.items || [];
    if (!items.length) { box.innerHTML = tileNote(none, t.kind === "problems" ? "check" : "bell"); return; }
    const narrow = box.clientWidth < 520, h = ({ s: 30, m: 38, l: 48, xl: 62 }[t.size] || 38) * (narrow ? 1.55 : 1);
    const { list, foot } = paged(box, items, Math.max(1, Math.floor((box.clientHeight - 14) / h)));
    box.innerHTML = `<div class="ze-lines ze-z-${esc(t.size || "m")}${narrow ? " ze-lines--narrow" : ""}" style="--row:${Math.round(h)}px">${list.map((x) => itemTag(x, `ze-line${x.acked ? " ze-line--acked" : ""}`,
      `<span class="ze-sign ze-s-${sCls(x.state)}" role="img" aria-label="${esc(S_LABEL[x.state] || "Info")}">${icon(S_ICON[x.state] || "info")}</span><b>${esc(x.name)}</b><span>${esc(x.sub || "")}</span><span class="pk-muted">${esc(x.message || "")}</span><span class="pk-muted">${esc(x.acked ? "quittiert" : x.ts ? (t.kind === "events" ? fmtAgo(x.ts) : fmtSince(x.ts).replace("weniger als ", "< ")) : "")}</span>`,
      t.kind === "problems" ? "alerts" : "", `data-pk-tip="${esc([x.name, x.sub, x.message].filter(Boolean).join(" · "))}"`)).join("")}</div>${foot}`;
  },
  problems(box, t, d) { DRAW.list(box, t, d, "Keine offenen Probleme"); },
  events(box, t, d) { DRAW.list(box, t, d, "In den letzten 24 Stunden ist nichts passiert"); },
  number(box, t, d) {
    const has = isNum(d.value), v = !has ? "—" : d.unit === "%" ? fmtAvail(d.value) : fmtNum(d.value, 0);
    const size = Math.max(22, Math.min(box.clientHeight * 0.72, (box.clientWidth / Math.max(2, v.length)) * 1.55, 160));
    box.innerHTML = `<div class="ze-number" style="--size:${Math.round(size)}px"><b class="${{ crit: "ze-red", offline: "ze-red", warn: "ze-yellow", ok: "ze-green" }[d.state] || ""}">${esc(v)}</b></div>`;
  },
  donut(box, t, d) {
    const c = d.counts || {}, parts = S_ORDER.map((s) => [s, int(c[s])]).filter(([, n]) => n > 0), total = parts.reduce((a, [, n]) => a + n, 0);
    if (!total) { box.innerHTML = tileNote(t.measure === "alerts" ? "Keine offenen Alarme" : "Noch keine Daten", t.measure === "alerts" ? "check" : "chart"); return; }
    const R = 42, U = 2 * Math.PI * R;
    let at = 0;
    const arcs = parts.map(([s, n]) => { const len = (n / total) * U, a = `<circle class="ze-s-${sCls(s)}" cx="60" cy="60" r="${R}" stroke-dasharray="${Math.max(len - (parts.length > 1 ? 2.5 : 0), 0.8).toFixed(2)} ${U.toFixed(2)}" stroke-dashoffset="${(-at).toFixed(2)}"/>`; at += len; return a; }).join("");
    const side = box.clientWidth > box.clientHeight * 1.25;
    box.innerHTML = `<div class="ze-donut${side ? " ze-donut--side" : ""}"><svg viewBox="0 0 120 120" role="img" aria-label="${esc(parts.map(([s, n]) => `${n} ${S_LABEL[s]}`).join(", "))}"><g transform="rotate(-90 60 60)" fill="none" stroke-width="15">${arcs}</g><text x="60" y="68" text-anchor="middle">${esc(fmtNum(total, 0))}</text></svg>
      <ul>${parts.map(([s, n]) => `<li><i class="ze-fill ze-s-${sCls(s)}"></i><span>${esc(S_LABEL[s])}</span><b>${esc(fmtNum(n, 0))}</b></li>`).join("")}</ul></div>`;
  },
  bar(box, t, d) {
    const items = d.items || [];
    if (!items.length) { box.innerHTML = ["alerts", "alerts_new", "devices_bad"].includes(t.measure) ? tileNote(t.measure === "devices_bad" ? "Kein Gerät hat Probleme" : "Keine Alarme") : tileNote("Noch keine Werte", "chart"); return; }
    const pctM = d.unit === "%", max = pctM ? 100 : Math.max(1, ...items.map((x) => x.value));
    // availabilities lie close together: start the scale just below the lowest
    const low = t.measure === "availability" ? Math.max(0, Math.floor(Math.min(...items.map((x) => x.value))) - 1) : 0;
    const h = 30, fit = tvPage === null ? items.length : Math.max(1, Math.floor(box.clientHeight / h)), list = items.slice(0, fit);
    const oneCust = items.every((x) => x.sub === items[0].sub);
    box.innerHTML = `<div class="ze-bars">${list.map((x) => itemTag(x, "ze-bar",
      `<span>${esc(x.name)}${x.sub && !oneCust ? ` <small>${esc(x.sub)}</small>` : ""}</span><span class="${tone("pk-bar", { crit: "red", offline: "red", warn: "yellow", ok: "green" }[x.state] || "")}" style="--pk-value:${Math.max(0.8, (100 * (x.value - low)) / (max - low)).toFixed(1)}%"><span></span></span><b>${esc(t.measure === "availability" ? fmtAvail(x.value) : pctM ? fmtPct(x.value) : fmtNum(x.value, 0))}</b>`,
      "", `data-pk-tip="${esc([x.name, x.sub, x.state && S_LABEL[x.state]].filter(Boolean).join(" · "))}"`)).join("")}</div>`;
  },
  column(box, t, d) {
    const b = d.buckets || [], max = Math.max(1, ...b.map((x) => x.warn + x.crit));
    const hour = t.range === "24h", each = Math.ceil(b.length / Math.max(2, Math.floor(box.clientWidth / 62)));
    const lab = (ts) => { const x = new Date(ts * 1000); return hour ? x.getHours() + " Uhr" : x.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }); };
    const part = (n, s) => (n ? `<i class="ze-fill ze-s-${s}" style="--h:${((100 * n) / max).toFixed(1)}%"></i>` : "");
    box.innerHTML = `<div class="ze-columns"><div class="ze-columns__max">${max}</div><div class="ze-columns__plot">${b.map((x) => `<span data-pk-tip="${esc(`${lab(x.ts)}: ${x.crit} kritisch, ${plural(x.warn, "Warnung", "Warnungen")}`)}">${part(x.crit, "crit")}${part(x.warn, "warn")}</span>`).join("")}</div>
      <div class="ze-columns__axis">${b.map((x, i) => `<span>${(b.length - 1 - i) % each === 0 ? esc(lab(x.ts)) : ""}</span>`).join("")}</div>
      <div class="ze-columns__foot"><ul class="pk-legend"><li class="ze-s-crit">Kritisch</li><li class="ze-s-warn">Warnung</li></ul><span>${esc(fmtNum(d.total, 0))} ${d.total === 1 ? "Alarm" : "Alarme"}</span></div></div>`;
  },
  timeline(box, t, d) {
    const items = d.items || [], span = Math.max(1, d.to - d.from);
    if (!items.length) { box.innerHTML = tileNote("Noch keine Kunden", "clock"); return; }
    const { list, foot } = paged(box, items, Math.max(1, Math.floor((box.clientHeight - 32) / 30)));
    const ticks = Array.from({ length: 5 }, (_, i) => d.from + (span * i) / 5);
    const lab = (ts) => new Date(ts * 1000).toLocaleString("de-DE", t.range === "24h" ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit" });
    box.innerHTML = `<div class="ze-rows">${list.map((x) => itemTag(x, "ze-row", `<span class="ze-row__name"><i class="ze-fill ze-s-${sCls(x.state)}"></i><span>${esc(x.name)}</span></span><span class="ze-time__bar">${(x.bar || []).map((s) => `<span class="ze-s-${sCls(s.state)}" style="--at:${((100 * (s.from - d.from)) / span).toFixed(2)}%;--len:${Math.max(0.2, (100 * (s.to - s.from)) / span).toFixed(2)}%" data-pk-tip="${esc(`${S_LABEL[s.state] || "Keine Daten"}: ${fmtTime(s.from)} bis ${fmtTime(s.to)}`)}"></span>`).join("")}</span><b>${esc(fmtAvail(x.value))}</b>`)).join("")}
      <div class="ze-row ze-row--axis"><span></span><span class="ze-time__axis">${ticks.map((x, i) => `<span style="--at:${i * 20}%">${esc(lab(x))}</span>`).join("")}</span><b></b></div></div>${foot}`;
  },
  text(box, t) {
    box.innerHTML = `<div class="ze-text ze-z-${esc(t.size || "m")} ze-a-${esc(t.align || "left")}"><div>${esc(t.text)}</div></div>`;
  },
  clock(box, t) {
    const on = (k) => (t.show || []).includes(k), W = box.clientWidth, H = box.clientHeight || 100;
    const lines = (on("date") ? 1 : 0) + (on("live") ? 1 : 0), size = Math.max(20, Math.min((W / (on("seconds") ? 8 : 5)) * 1.7, H - lines * 21 - 4, 150));
    box.innerHTML = `<div class="ze-clock${W < 230 ? " ze-clock--small" : ""}" style="--size:${Math.round(size)}px"><b></b>${on("date") ? "<span data-c-date></span>" : ""}${on("live") ? `<span class="pk-state" data-c-live></span>` : ""}</div>`;
    tickClock(box, t);
  },
};
function tickClock(box, t) {
  const now = Date.now(), put = (n, s) => { if (n && n.textContent !== s) n.textContent = s; };
  put(qs(".ze-clock b", box), CLOCK_F[(t.show || []).includes("seconds") ? "s" : "t"].format(now));
  const small = !!qs(".ze-clock--small", box); // no room for the long texts
  put(qs("[data-c-date]", box), CLOCK_F[small ? "k" : "d"].format(now));
  const l = qs("[data-c-live]", box);
  if (!l) return;
  const ok = boardLive.at && !boardLive.err && now - boardLive.at < 150000; // read every 60 s
  l.className = "pk-state" + (ok ? " pk-state--green" : boardLive.at || boardLive.err ? " pk-state--red" : "");
  put(l, boardLive.at ? `${ok ? "Aktuell" : "Keine Verbindung"}, ${small ? "" : "Stand "}${CLOCK_F.t.format(boardLive.at)}` : boardLive.err ? "Keine Verbindung" : "Wird geladen");
}

const tileSection = (t, tools = "") => `<section class="ze-tile ze-tile--${esc(t.kind)}${bareTile(t) ? " ze-tile--bare" : ""}" data-tile="${esc(t.id)}">${bareTile(t) ? "" : `<div class="ze-tile__head"><h2>${esc(tileTitle(t))}</h2><span class="pk-muted">${esc(tileSub(t))}</span></div>`}${tools}<div class="ze-tile__body"></div></section>`;
function fillTile(sec, t, d, failed) {
  const box = qs(".ze-tile__body", sec);
  if (!noData(t) && !d) { box.innerHTML = failed ? tileNote(failed, "warn") : `<div class="ze-tile__note"><span class="pk-spinner"></span></div>`; return; }
  (DRAW[t.kind] || DRAW.text)(box, { show: [], ...t }, d || {});
}

// ---------- dashboards on a TV (/screen#<secret>) and in full screen (/tv/<id>) ----------
// The page of a screen has no account: the secret behind the # opens only its dashboards
// (internal/api/screens.go). It runs for months without anybody touching it, so it keeps trying
// when the server is away, says so in large letters and reloads itself after an update.
// With the ID of a dashboard it shows just that one to a signed-in user.
let screenOn = false;
function screenPage(boardId = "") {
  if (screenOn) return;
  screenOn = true;
  addEventListener("hashchange", () => location.reload());
  const token = location.hash.slice(1).trim(), root = document.documentElement;
  const EVERY = 60000, RETRY = 10000, STALE = 150000, PAGE = 10000; // PAGE: a page of a long list
  const paths = boardId ? { cfg: `/api/dashboards/${enc(boardId)}/screen`, data: () => `/api/dashboards/${enc(boardId)}/data` } : { cfg: "/api/screen", data: (id) => "/api/screen/boards/" + enc(id) };
  const close = () => { location.href = "/dashboards/" + enc(boardId); };
  let cfg = null, at = 0, ok = 0, locked = "", failed = "", turn = 0, values = new Map(), shown = "";
  let since = Date.now(), page = 0;
  const pageNo = () => Math.floor((Date.now() - since) / PAGE);
  let pose = "", roll = null, due = Infinity; // what stands on the screen and how, its scrolling, when the next dashboard comes
  tvPage = 0;
  document.body.classList.add("ze-screen");
  mount(`<header class="ze-tvbar"><img src="/ui/logos/zentrale.svg" alt=""><b data-s-inst></b><span data-s-name></span><span class="ze-dots" data-s-dots></span>
    <span class="ze-tvbar__state" data-s-state role="status"></span><time data-s-time></time>${boardId ? `<button class="pk-iconbtn" type="button" data-s-close ${tip("Vollbild beenden (Esc)")}>${icon("x")}</button>` : ""}</header><main class="ze-view" data-s-view><div class="ze-view__msg"><span class="pk-spinner"></span></div></main>`);
  if (boardId) {
    qs("[data-s-close]").onclick = close;
    addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  }
  const put = (sel, html) => { const n = qs(sel); if (n.innerHTML !== html) n.innerHTML = html; };
  const get = async (path) => {
    let res;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000); // a dead connection must not stop the page
    try { res = await fetch(path, { signal: ctl.signal, cache: "no-store", ...(boardId ? { credentials: "same-origin" } : { headers: { Authorization: "Bearer " + token }, credentials: "omit" }) }); } catch (e) { throw new Error("Server nicht erreichbar."); } finally { clearTimeout(timer); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `Fehler ${res.status}`), { status: res.status });
    return data;
  };
  const message = (title, text) => { shown = ""; put("[data-s-view]", `<div class="ze-view__msg">${icon("tv")}<b>${esc(title)}</b><p>${esc(text)}</p></div>`); };

  const bar = () => {
    const now = Date.now(), b = cfg && cfg.boards[at], lost = !locked && (failed || (ok && now - ok > STALE));
    document.body.classList.toggle("ze-screen--lost", !!lost);
    put("[data-s-inst]", esc((cfg && cfg.instance) || "PK95 Zentrale"));
    put("[data-s-name]", b ? esc(b.name) : "");
    put("[data-s-dots]", cfg && cfg.boards.length > 1 ? dots(cfg.boards.length, at) : "");
    const n = (v, t, one, many) => (v ? pill(plural(int(v), one, many), t) : "");
    put("[data-s-state]", locked ? "" : lost ? `<b>${icon("signal")} Keine Verbindung${ok ? `, Stand ${CLOCK_F.t.format(ok)}` : ""}</b>`
      : !cfg ? "" : n(cfg.crit, "red", "kritisch", "kritisch") + n(cfg.warn, "yellow", "Warnung", "Warnungen") || pill("Alles in Ordnung", "green"));
    put("[data-s-time]", esc(CLOCK_F.t.format(now)));
    if (b) b.tiles.forEach((t) => { const s = t.kind === "clock" && qs(`[data-tile="${CSS.escape(t.id)}"]`); if (s && qs(".ze-clock", s)) tickClock(s, t); });
  };
  // arrange starts what stands on the screen anew when it changed: scrolls by dist px (0 = it
  // fits) and says when the next dashboard comes, never in the middle of a pass.
  const arrange = (now, dist) => {
    if (pose === now) return;
    pose = now; since = Date.now(); page = tvPage = 0;
    if (roll) { roll.cancel(); roll = null; }
    let stay = (cfg ? cfg.seconds : 30) * 1000;
    if (dist > 0) {
      const HOLD = 6000, BACK = 1500, down = (dist / qs("[data-s-view]").clientHeight) * 25000, all = HOLD + down + HOLD + BACK;
      const top = { transform: "translateY(0)" }, end = { transform: `translateY(${-dist}px)` };
      roll = qs(".ze-roll").animate([top, { ...top, offset: HOLD / all }, { ...end, offset: (HOLD + down) / all }, { ...end, offset: (all - BACK) / all, easing: "ease-in-out" }, top], { duration: all, iterations: Infinity });
      stay = Math.max(1, Math.ceil(stay / all)) * all - BACK;
    }
    due = Date.now() + stay;
  };
  // draw fits the whole dashboard on the screen: it is laid out in its usual size on a page just
  // wide enough for the shape of the screen, which is then enlarged or reduced. A long one would
  // become too small to read (page wider than 2200 px): it keeps a readable size and scrolls.
  const draw = () => {
    bar();
    const cur = cfg && cfg.boards[at];
    if (!cur || !cur.tiles.length) arrange("msg:" + (cur ? cur.id : ""), 0);
    if (locked) return message(locked, boardId ? "Bitte in der Zentrale neu anmelden." : "In der Zentrale unter „Dashboards“, „Fernseher“ gibt es einen neuen Link.");
    if (!cfg) return failed ? message("Keine Verbindung", failed + " Es wird weiter versucht.") : undefined;
    const b = cfg.boards[at], view = qs("[data-s-view]");
    if (!b) return message("Kein Dashboard ausgewählt", "Wähle in der Zentrale unter „Dashboards“, „Fernseher“ welche aus.");
    if (!b.tiles.length) return message(b.name, "Dieses Dashboard hat noch keine Kacheln.");
    const key = `${b.id}:${b.rev}:${b.anonymous}`;
    if (shown !== key) {
      view.innerHTML = `<div class="ze-roll"><div class="ze-board ze-board--free">${b.tiles.map((t) => tileSection(t)).join("")}</div></div>`;
      b.tiles.forEach((t, i) => putTile(qsa(".ze-tile", view)[i], t));
      shown = key;
    }
    const grid = qs(".ze-board", view), high = Math.max(...b.tiles.map((t) => t.y + t.h)) * GRID_ROW + 8;
    const W = view.clientWidth, fit = Math.min(view.clientHeight / high, W / 960), scale = W / fit > 2200 ? W / 1700 : fit;
    grid.style.width = W / scale + "px";
    grid.style.transform = `scale(${scale})`;
    const dist = scale > fit ? Math.round(high * scale - view.clientHeight) : 0;
    arrange([key, scale, dist, cfg.seconds].join(":"), dist);
    fill();
    const pages = Math.max(0, ...qsa("[data-pages]", view).map((x) => +x.dataset.pages));
    due = Math.max(due, since + pages * PAGE); // long lists are shown to their end
  };
  const fill = (only) => {
    const b = cfg.boards[at], d = values.get(b.id) || {}, secs = qsa("[data-s-view] .ze-tile");
    b.tiles.forEach((t, i) => { if (secs[i] && (!only || qs(only, secs[i]))) fillTile(secs[i], t, d[t.id], failed); });
  };
  // show reads the values of a dashboard and then changes to it
  const show = async (i) => {
    const my = ++turn, b = cfg.boards[i];
    if (b) {
      try { const v = (await get(paths.data(b.id))).tiles || {}; values.set(b.id, v); ok = Date.now(); failed = ""; boardLive = { at: ok, err: false }; }
      catch (e) { if (e.status === 401) throw e; failed = e.message; boardLive.err = true;
        if (!values.has(b.id) && values.has((cfg.boards[at] || {}).id)) i = at; // better the last values of this one than an empty one
      }
    }
    if (my !== turn) return;
    at = i; draw();
  };
  // trouble: without access the values disappear, otherwise the last ones stay
  const trouble = (e) => {
    if (e.status === 401 || e.status === 404) { locked = e.message; cfg = null; values = new Map(); turn++; } else { failed = e.message; boardLive.err = true; }
    draw();
  };
  const load = async () => {
    try {
      const n = await get(paths.cfg);
      if (cfg && n.version !== cfg.version) { location.reload(); return; }
      const cur = cfg && cfg.boards[at], i = cur ? n.boards.findIndex((b) => b.id === cur.id) : 0;
      cfg = n; locked = failed = "";
      for (const id of values.keys()) if (!cfg.boards.some((b) => b.id === id)) values.delete(id);
      if (cfg.theme) { root.classList.toggle("dark", cfg.theme === "dark"); root.classList.toggle("light", cfg.theme === "light"); }
      document.title = ["PK95 Zentrale", cfg.name, cfg.instance].filter(Boolean).join(" - ");
      await show(Math.max(0, i));
    } catch (e) { trouble(e); }
  };
  let again = 0;
  const loop = async () => { clearTimeout(again); await load(); clearTimeout(again); again = setTimeout(loop, failed ? RETRY : EVERY); };
  const rotate = async () => {
    due = Infinity;
    try { await show((at + 1) % cfg.boards.length); } catch (e) { trouble(e); }
    if (due === Infinity) due = Date.now() + 2000; // load() came in between
  };
  const tick = () => {
    bar();
    if (page !== pageNo()) { page = tvPage = pageNo(); if (cfg && shown) fill("[data-pages]"); }
    if (cfg && cfg.boards.length > 1 && Date.now() >= due) rotate();
    setTimeout(tick, 1000 - (Date.now() % 1000));
  };
  let hide = 0;
  const mouse = () => { document.body.classList.remove("ze-idle"); clearTimeout(hide); hide = setTimeout(() => document.body.classList.add("ze-idle"), 4000); };
  addEventListener("pointermove", mouse);
  let size = 0;
  addEventListener("resize", () => { clearTimeout(size); size = setTimeout(draw, 150); });
  addEventListener("online", loop);
  const awake = () => { if (navigator.wakeLock && !document.hidden) navigator.wakeLock.request("screen").catch(() => {}); }; // a tablet or TV browser
  document.addEventListener("visibilitychange", awake);
  mouse(); awake(); tick();
  loop();
}

// ---------- the list of the screens ----------
const boardScopeText = (b, names) => {
  const list = (l) => (l.length > 3 ? `${l.slice(0, 3).join(", ")} und ${l.length - 3} weitere` : l.join(", "));
  return (b.scope === "instances" ? list(b.instances.map((id) => names.get(id) || "gelöschter Kunde")) : b.scope === "folders" ? list(b.folders) : "Alle Kunden") + (b.anonymous ? ", ohne Kundennamen" : "");
};
const boardNames = (rows) => new Map((rows || []).map((x) => [x.id, x.name]));
// pickField is a list of checkboxes; items are [value, label, small text].
const pickField = (name, label, items, chosen, none = "", hint = "") => ({ type: "html", name, wide: true, html: `<fieldset class="pk-group"><legend class="pk-label">${esc(label)}</legend>
    <div class="ze-pick">${items.map(([v, l, s]) => `<label class="pk-check"><input type="checkbox" data-pick="${esc(name)}" value="${esc(v)}"${chosen.includes(v) ? " checked" : ""}><span>${esc(l)}${s ? `<small>${esc(s)}</small>` : ""}</span></label>`).join("") || `<span class="pk-muted">${esc(none)}</span>`}</div>
    ${hint ? `<span class="pk-help">${esc(hint)}</span>` : ""}<span class="pk-error" data-error="${esc(name)}" hidden></span></fieldset>` });
const picked = (root, name) => qsa(`[data-pick="${name}"]`, root).filter((x) => x.checked).map((x) => x.value);

PAGES["/screens"] = async (el, token) => {
  const [sl, bl, il] = await Promise.all([GET("/api/screens"), GET("/api/dashboards"), GET("/api/instances")]);
  if (token !== pageToken) return;
  const boards = bl.dashboards || [], names = boardNames(il.instances);
  const nameOf = (id) => { const b = boards.find((x) => x.id === id); return b ? `${esc(b.name)}${b.anonymous ? ` <span class="pk-tag">ohne Namen</span>` : ""}` : '<span class="pk-muted">gelöscht</span>'; };
  const linkDialog = (r, name) => setTimeout(() => {
    const link = (r.base || location.origin) + r.path;
    // Chromium takes the pin only together with a profile folder of its own
    const pin = r.pin ? ` --user-data-dir=$HOME/.config/pk95-tv --ignore-certificate-errors-spki-list=${r.pin}` : "";
    const d = openDialog(dialogHTML({
      title: `Link für ${name}`,
      body: `<p>Öffne ihn im Browser des Fernsehers. Er wird nur dieses eine Mal angezeigt, später bekommst du nur einen neuen.</p>${codeBlock(link)}
        <details class="pk-more"><summary>${icon("chevron-down")} Raspberry Pi beim Einschalten im Vollbild starten</summary><div class="pk-stack">
          <p class="pk-help">Raspberry Pi OS mit Desktop und automatischer Anmeldung. Im Terminal des Raspberry Pi einfügen, er startet danach neu:</p>
          ${codeBlock(`mkdir -p ~/.config/labwc\necho "chromium '${link}' --kiosk --noerrdialogs --disable-infobars --no-first-run --password-store=basic${pin} &" >> ~/.config/labwc/autostart\nsudo raspi-config nonint do_blanking 1\nsudo reboot`)}</div></details>
        ${callout("yellow", "Wie ein Passwort behandeln", "Wer den Link hat, sieht die gewählten Dashboards, sonst nichts. Ist er in falsche Hände geraten, erzeuge einen neuen.")}`,
      foot: `<a class="pk-btn pk-btn--plain" href="${esc(link)}" target="_blank" rel="noopener">${icon("eye")} Ansehen</a><button class="pk-btn" type="button" data-pk-close>Fertig</button>`,
    }), "pk-dialog--wide");
    qs("[data-pk-copy]", d).focus();
  }, 0);
  const edit = (s) => formDialog({
    title: s ? `${s.name} bearbeiten` : "Fernseher einrichten", button: s ? "Speichern" : "Weiter",
    fields: [{ name: "name", label: "Name", required: true, wide: true, value: s ? s.name : "", placeholder: "z. B. Leitstand oder Empfang" },
      pickField("boards", "Dashboards", boards.map((b) => [b.id, b.name, boardScopeText(b, names)]), s ? s.boards : boards.length === 1 ? [boards[0].id] : [], "", "Mehrere wechseln sich ab."),
      { name: "anonymous", label: "Immer ohne Kundennamen", type: "checkbox", wide: true, value: s ? s.anonymous : false, hint: "Für Fernseher, die Besucher sehen: Auch Dashboards mit Namen erscheinen hier anonymisiert." },
      { name: "seconds", label: "Wechsel nach (Sekunden)", type: "number", min: 10, max: 3600, value: s ? s.seconds : 30 },
      { name: "theme", label: "Erscheinungsbild", type: "select", value: s ? s.theme : "dark", options: [["dark", "Dunkel"], ["light", "Hell"]] }],
    submit: async (v, d) => {
      const body = { name: v.name.trim(), boards: picked(d, "boards"), seconds: Number(v.seconds) || 0, theme: v.theme, anonymous: v.anonymous };
      const r = s ? await PUT(`/api/screens/${enc(s.id)}`, body) : await POST("/api/screens", body);
      draw(r.screens);
      if (s) toast("Gespeichert. Der Fernseher übernimmt es spätestens in einer Minute."); else linkDialog(r, body.name);
    },
  });
  const draw = (list) => {
    if (token !== pageToken) return;
    const add = boards.length ? `<button class="pk-btn" type="button" data-s-add>${icon("plus")} Fernseher einrichten</button>` : "";
    const row = (s) => {
      const on = s.last_seen && nowSec() - s.last_seen < 180;
      const ib = (act, ic, l, red) => iconBtn(`data-s-${act}="${esc(s.id)}"`, ic, `${s.name}: ${l}`, red);
      const secs = s.boards.length > 1 ? `alle ${int(s.seconds)} s` : "";
      return `<tr><td class="pk-break--any"><b>${esc(s.name)}</b>${s.anonymous ? '<small>immer ohne Kundennamen</small>' : ""}${secs ? `<small class="pk-alt-1280">wechselt ${secs}</small>` : ""}</td><td data-label="Dashboards" class="pk-break--any">${s.boards.map(nameOf).join(", ")}</td>
        <td data-label="Wechsel" class="pk-nowrap pk-col-1280">${secs || NONE}</td>
        <td data-label="Verbindung" data-value="${int(s.last_seen)}">${on ? pill("Online", "green") : pill("Offline")}${on ? "" : `<small>${s.last_seen ? `zuletzt ${esc(fmtAgo(s.last_seen))}` : "noch nie geöffnet"}</small>`}</td>
        <td class="pk-table__act">${ib("edit", "pencil", "Bearbeiten")}${ib("link", "link", "Neuer Link")}${ib("del", "trash", "Löschen", true)}</td></tr>`;
    };
    el.innerHTML = pageHead("Fernseher", "Dashboards im Vollbild, ohne Anmeldung. Jeder Fernseher hat seinen eigenen geheimen Link und zeigt nur die gewählten Dashboards.", list.length ? add : "", ["/dashboards", "Dashboards"]) +
      (list.length ? panel("Eingerichtete Fernseher", tableWrap(sortTh("Name") + sortTh("Dashboards") + sortTh("Wechsel", "pk-col-1280") + sortTh("Verbindung") + th('<span class="pk-sr">Aktionen</span>', "pk-table__act"), list.map(row).join("")), { flush: true, foot: plural(list.length, "Fernseher", "Fernseher") })
        : boards.length ? empty("Noch kein Fernseher", "Zeig deine Dashboards dauerhaft an der Wand, zum Beispiel mit einem Raspberry Pi am Fernseher.", add, "tv")
          : empty("Erst ein Dashboard bauen", "Ein Fernseher zeigt deine eigenen Dashboards. Leg zuerst eines an.", `<a class="pk-btn" href="/dashboards" data-go>Zu den Dashboards</a>`, "apps"));
    const by = (b, k) => list.find((s) => String(s.id) === b.getAttribute("data-s-" + k));
    const on = (k, fn) => qsa(`[data-s-${k}]`, el).forEach((b) => b.onclick = () => fn(by(b, k), b));
    on("add", () => edit(null));
    on("edit", edit);
    on("link", async (s, b) => {
      if (!await confirmDialog({ title: `Neuer Link für ${s.name}?`, text: "Der bisherige gilt sofort nicht mehr. Auf dem Fernseher musst du den neuen eintragen.", button: "Erzeugen", tone: "" })) return;
      run(b, async () => { const r = await POST(`/api/screens/${enc(s.id)}/link`); draw(r.screens); linkDialog(r, s.name); });
    });
    on("del", async (s, b) => {
      if (await confirmDialog({ title: `Fernseher ${s.name} löschen?`, text: "Der Link gilt sofort nicht mehr, der Fernseher zeigt dann keine Daten mehr. Die Dashboards bleiben." }))
        run(b, async () => draw((await DEL(`/api/screens/${enc(s.id)}`)).screens), "Fernseher gelöscht.");
    });
  };
  draw(sl.screens || []);
};

// ---------- create a dashboard, change its customers ----------
const TEMPLATES = [["overview", "Leitstand", "Zustand, Kundenfelder, offene Probleme und Verlauf auf einen Blick."], ["wall", "Kundenwand", "Ein großes Feld je Kunde, auch aus der Ferne lesbar."],
  ["customer", "Ein Kunde", "Probleme, Geräte, Erreichbarkeit und Auslastung eines Kunden."], ["", "Leer", "Selbst zusammenstellen."]];
// boardForm creates a dashboard (b without id, may choose customers beforehand) or changes the
// name, customers and names of one.
function boardForm(b, rows, submit) {
  const isNew = !b.id, list = (rows || []).slice().sort(byName);
  const folders = [...new Set(list.flatMap((x) => { const p = (x.group || "").split("/").filter(Boolean); return p.map((_, i) => p.slice(0, i + 1).join("/")); }))].sort((x, y) => x.localeCompare(y, "de"));
  return formDialog({
    title: isNew ? "Dashboard anlegen" : `${b.name} einstellen`, button: isNew ? "Anlegen" : "Speichern",
    fields: [
      { name: "name", label: "Name", required: true, wide: true, value: b.name || "", placeholder: "z. B. Leitstand" },
      ...(isNew ? [{ name: "template", label: "Womit anfangen?", type: "radio", value: b.scope === "instances" ? "customer" : "overview", options: TEMPLATES }] : []),
      { name: "scope", label: "Welche Kunden?", type: "radio", value: b.scope || "all", options: [["all", "Alle Kunden", "Neue Kunden kommen von selbst dazu."], ["folders", "Kunden in Ordnern", "Mit allen Unterordnern."], ["instances", "Bestimmte Kunden", "Einer oder mehrere."]] },
      pickField("folders", "Ordner", folders.map((f) => [f, f]), b.folders || [], "Noch keine Ordner. Du vergibst sie am Kunden."),
      pickField("instances", "Kunden", list.map((x) => [x.id, x.name, x.group]), b.instances || [], "Noch keine Kunden."),
      { name: "anonymous", label: "Ohne Kundennamen", type: "checkbox", wide: true, value: !!b.anonymous, hint: "Statt der Namen steht „Kunde 1“, „Kunde 2“ oder das Kürzel, das du am Kunden einträgst. Gerätenamen, Adressen und Meldungen fallen weg, es bleibt nur die Art, z. B. „Server 2 · Festplatte“." },
    ],
    submit: (v, d) => submit({ name: v.name.trim(), scope: v.scope, folders: picked(d, "folders"), instances: picked(d, "instances"), anonymous: v.anonymous, ...(isNew ? { template: v.template } : {}) }),
    onMount: (d) => {
      const sync = () => { const s = (qs('[name="scope"]:checked', d) || {}).value; ["folders", "instances"].forEach((n) => { qs(`[data-field="${n}"]`, d).hidden = s !== n; }); };
      qsa('[name="scope"]', d).forEach((x) => x.onchange = sync);
      sync();
    },
  });
}
const newBoard = async (preset = {}) => {
  try {
    const rows = (await GET("/api/instances")).instances || [];
    boardForm(preset, rows, async (v) => { const b = await POST("/api/dashboards", v); boardEdit = b.tiles.length ? "" : b.id; go("/dashboards/" + enc(b.id)); toast("Dashboard angelegt."); });
  } catch (e) { toastErr(e); }
};

// ---------- add or change a tile ----------
function tileDialog(b, t, submit) {
  const isNew = !t;
  let cur = t ? { ...t, show: [...(t.show || [])] } : null;
  const fresh = (kind) => ({ kind, title: "", show: (SHOWS[kind] || []).filter((x) => x[2]).map((x) => x[0]), measure: MEASURES[kind] ? Object.keys(MEASURES[kind])[0] : "", range: kind === "timeline" ? "7d" : "30d", sort: SORTS[kind] ? SORTS[kind][0][0] : "", limit: defaultLimit(kind), size: "m", text: "", align: "left" });
  if (!cur) cur = fresh("customers");
  const kinds = `<fieldset class="pk-group"><legend class="pk-label">Art</legend><div class="ze-kinds">${Object.entries(KINDS).map(([k, x]) => `<label class="ze-kind"><input type="radio" name="kind" value="${k}"${k === cur.kind ? " checked" : ""}>${icon(x.ic)}<span>${esc(x.l)}</span></label>`).join("")}</div></fieldset>`;
  const d = openDialog(`<form method="dialog" novalidate>${dialogHTML({
    title: isNew ? "Kachel hinzufügen" : `Kachel ${tileTitle(t)} bearbeiten`,
    body: `${formError()}<div class="ze-tiledlg__cols"><div class="pk-stack">${isNew ? kinds : ""}<p class="pk-muted" data-k-desc></p><div class="pk-form" data-opts></div></div>
      <div class="ze-preview"><span class="pk-label">Vorschau</span><div data-pv></div></div></div>`,
    foot: `<button class="pk-btn pk-btn--plain" type="button" data-pk-close>Abbrechen</button><button class="pk-btn" type="submit">${isNew ? "Hinzufügen" : "Speichern"}</button>`,
  })}</form>`, "ze-tiledlg");
  const form = qs("form", d), opts = qs("[data-opts]", d), pv = qs("[data-pv]", d);
  let my = 0, timer = 0;
  const preview = async () => {
    const no = ++my, tile = { ...cur, id: "preview" }, [w, h] = isNew ? KINDS[cur.kind].size : [t.w, t.h];
    pv.innerHTML = tileSection(tile);
    const sec = qs(".ze-tile", pv);
    sec.style.setProperty("--th", Math.min(420, Math.max(110, h * GRID_ROW * Math.min(1, 420 / (w * 45)) + 40)) + "px");
    if (noData(cur)) { fillTile(sec, tile, {}); return; }
    fillTile(sec, tile, null);
    try {
      const data = await GET(`/api/dashboards/${enc(b.id)}/preview?tile=${enc(JSON.stringify(cur))}`);
      if (no === my && d.isConnected) fillTile(sec, tile, data);
    } catch (e) { if (no === my) fillTile(sec, tile, null, (e.fields && Object.values(e.fields)[0]) || e.message); }
  };
  const read = () => {
    const v = formValues(opts);
    cur = { ...cur, ...v, title: (v.title || "").trim(), limit: Number(v.limit) || defaultLimit(cur.kind), show: (SHOWS[cur.kind] || []).map((x) => x[0]).filter((k) => v["show_" + k]) };
    for (const k of Object.keys(cur)) if (k.startsWith("show_")) delete cur[k];
  };
  const options = () => {
    const k = cur.kind, ms = MEASURES[k];
    qs("[data-k-desc]", d).textContent = KINDS[k].d + ".";
    opts.innerHTML = [
      ms && { name: "measure", label: "Was anzeigen?", type: "select", value: cur.measure, wide: true, options: Object.entries(ms) },
      k === "text" && { name: "text", label: "Text", type: "textarea", rows: 3, wide: true, value: cur.text },
      hasRange(cur) && { name: "range", label: "Zeitraum", type: "select", value: cur.range, options: Object.entries(RANGE_L) },
      SORTS[k] && { name: "sort", label: "Reihenfolge", type: "select", value: cur.sort, options: SORTS[k] },
      hasSize(cur) && { name: "size", label: "Schriftgröße", type: "select", value: cur.size, options: SIZES },
      k === "text" && { name: "align", label: "Ausrichtung", type: "select", value: cur.align, options: [["left", "Links"], ["center", "Mitte"], ["right", "Rechts"]] },
      hasLimit(cur) && { name: "limit", label: "Höchstens anzeigen", type: "number", min: 1, max: 100, value: cur.limit },
      { name: "title", label: "Überschrift", value: cur.title, wide: true, placeholder: bareTile({ ...cur, title: "" }) ? "ohne" : tileTitle({ ...cur, title: "" }) },
      SHOWS[k] && { type: "html", name: "show", wide: true, html: `<fieldset class="pk-group"><legend class="pk-label">Anzeigen</legend><div class="ze-shows">${SHOWS[k].map(([s, l]) => `<label class="pk-check"><input type="checkbox" name="show_${s}"${cur.show.includes(s) ? " checked" : ""}><span>${esc(l)}</span></label>`).join("")}</div><span class="pk-error" data-error="show" hidden></span></fieldset>` },
    ].filter(Boolean).map(field).join("");
    preview();
  };
  opts.addEventListener("input", (e) => {
    const m = cur.measure;
    read();
    if (e.target.name === "measure" && m !== cur.measure) { setTimeout(() => { options(); qs('[name="measure"]', opts).focus(); }); return; } // other fields
    clearTimeout(timer); timer = setTimeout(preview, 250);
  });
  qsa('[name="kind"]', d).forEach((x) => x.onchange = () => { cur = { ...fresh(x.value), title: cur.title }; options(); });
  const clock = setInterval(() => { if (cur.kind === "clock") tickClock(pv, cur); }, 1000);
  d.addEventListener("close", () => { clearInterval(clock); clearTimeout(timer); });
  form.onsubmit = async (e) => {
    e.preventDefault();
    read();
    try { showErrors(d, null); await busy(qs('button[type="submit"]', d), () => submit(cur)); d.close(); }
    catch (err) { showErrors(d, err); }
  };
  options();
  const kind = isNew && qs("input[type=radio]:checked", d);
  if (kind) kind.focus(); else focusFirst(d);
}

// ---------- the dashboards ----------
let boardEdit = ""; // id of the dashboard in edit mode
PAGES["/dashboards"] = async (el, token) => {
  const intro = "Übersichten aus Kacheln für den Bildschirm und den Fernseher, mit Kundennamen oder ohne.";
  const wanted = decodeURIComponent(location.pathname.split("/")[2] || "");
  const [bl, il] = await Promise.all([GET("/api/dashboards"), GET("/api/instances")]);
  if (token !== pageToken) return;
  const boards = bl.dashboards || [], rows = il.instances || [], names = boardNames(rows);
  let b = boards.find((x) => x.id === wanted) || boards.find((x) => x.id === lsGet("pk95zen-board")) || boards[0];
  if (!b) {
    if (wanted) history.replaceState({}, "", "/dashboards");
    el.innerHTML = pageHead("Dashboards", intro) + empty("Noch kein Dashboard", "Fang mit einer Vorlage an, zum Beispiel dem Leitstand mit allen Kunden, und pass sie an.", `<button class="pk-btn" type="button" data-b-new data-op>${icon("plus")} Dashboard anlegen</button>`, "chart");
    qs("[data-b-new]", el).onclick = () => newBoard();
    return;
  }
  if (b.id !== wanted) history.replaceState({}, "", "/dashboards/" + enc(b.id));
  lsSet("pk95zen-board", b.id);
  if (boardEdit !== b.id) boardEdit = "";
  const url = `/api/dashboards/${enc(b.id)}`;
  let data = {}, failed = "", dragId = "", chain = Promise.resolve();
  let lay = [], layTimer = 0, watch = null; // lay: the places on the page, ahead of b while they are being saved
  boardLive = { at: 0, err: false };

  const section = (id) => qs(`[data-tile="${CSS.escape(id)}"]`, el);
  const drawOne = (t) => { const sec = section(t.id); if (sec) fillTile(sec, t, data[t.id], failed); };
  const drawTiles = () => b.tiles.forEach(drawOne);
  const refresh = async () => {
    const rev = b.rev;
    try { const r = await GET(url + "/data"); failed = ""; if (rev === b.rev) data = r.tiles || {}; boardLive = { at: Date.now(), err: false }; }
    catch (e) { failed = e.message; boardLive.err = true; }
    if (token === pageToken && !dragId) drawTiles();
  };
  // change stores new tiles or settings: one request after the other, each based on the last answer
  const change = (fn) => {
    flushLayout();
    const p = chain.then(async () => {
      const nb = await PUT(url, fn({ ...b, tiles: b.tiles.slice() }));
      if (token !== pageToken) return;
      b = nb;
      draw(); drawTiles(); await refresh();
    });
    chain = p.catch(() => {});
    return p;
  };
  const back = (e) => { toastErr(e); if (token === pageToken) { draw(); drawTiles(); } };
  // saveLayout stores the places without drawing the page again
  const saveLayout = () => {
    const want = new Map(lay.map((t) => [t.id, t])), moved = (t) => { const n = want.get(t.id); return n && ["x", "y", "w", "h"].some((k) => n[k] !== t[k]); };
    chain = chain.then(async () => {
      if (!b.tiles.some(moved)) return;
      const nb = await PUT(url, { ...b, tiles: b.tiles.map((t) => ({ ...t, ...want.get(t.id) })) });
      if (token === pageToken) b = nb;
    }).catch(back);
  };
  function flushLayout() { if (layTimer) { clearTimeout(layTimer); layTimer = 0; saveLayout(); } }
  const editTile = (t) => tileDialog(b, t, async (nt) => {
    let idx = 0;
    const known = new Set(b.tiles.map((x) => x.id));
    try {
      await change((nb) => {
        idx = t ? nb.tiles.findIndex((x) => x.id === t.id) : nb.tiles.length;
        if (!t || idx < 0) { idx = nb.tiles.length; nb.tiles.push({ ...nt, id: "", ...freeSpot(nb.tiles, ...KINDS[nt.kind].size) }); return nb; }
        nb.tiles[idx] = { ...nb.tiles[idx], ...nt };
        return nb;
      });
    } catch (err) { throw stripErr(err, `tiles.${idx}`); }
    const added = !t && b.tiles.find((x) => !known.has(x.id));
    if (added && section(added.id)) section(added.id).scrollIntoView({ block: "nearest", behavior: "smooth" });
  });

  const tools = (t) => {
    const ib = (act, ic, l, red) => iconBtn(`data-act="${act}"`, ic, `${tileTitle(t)}: ${l}`, red);
    return `<div class="ze-tools">${ib("move", "move", "verschieben mit Ziehen oder Pfeiltasten, mit Umschalt die Größe")}${ib("copy", "copy", "duplizieren")}${ib("edit", "pencil", "bearbeiten")}${ib("del", "trash", "entfernen", true)}</div><span class="ze-size" data-size data-pk-tip="Größe ändern"></span>`;
  };
  const draw = () => {
    const edit = boardEdit === b.id, list = boards.map((x) => (x.id === b.id ? b : x));
    setTitle(b.name);
    const plain = (attr, ic, label, more = "") => `<button class="pk-btn pk-btn--plain${more}" type="button" ${attr}>${icon(ic)} ${label}</button>`;
    el.innerHTML = pageHead("Dashboards", intro, edit
      ? plain("data-b-tile data-op", "plus", "Kachel hinzufügen") + `<button class="pk-btn" type="button" data-b-edit data-op>${icon("check")} Fertig</button>`
      : `<a class="pk-btn pk-btn--plain" href="/tv/${enc(b.id)}">${icon("enlarge")} Vollbild</a><a class="pk-btn pk-btn--plain" href="/screens" data-go data-adm>${icon("tv")} Fernseher</a>${plain("data-b-edit data-op", "pencil", "Bearbeiten")}<button class="pk-btn" type="button" data-b-new data-op>${icon("plus")} Dashboard anlegen</button>`) +
      `<div data-boards>${tabBar("Dashboards", list.map((x) => [x.id, x.name]), b.id)}</div>` +
      `<div class="ze-toolbar"><span class="pk-muted">${esc(boardScopeText(b, names))}</span>${edit ? `<span class="pk-muted" data-b-hint></span><div class="pk-actions">${plain("data-b-gaps", "reduce", "Lücken schließen", " pk-btn--small")}${plain("data-b-set", "cog", "Kunden und Name", " pk-btn--small")}${plain("data-b-copy", "copy", "Duplizieren", " pk-btn--small")}${plain("data-b-del", "trash", "Löschen", " pk-btn--small")}</div>` : ""}</div>` +
      (b.tiles.length ? `<div class="ze-boardwrap"><div class="ze-board${edit ? " ze-board--edit" : ""}">${b.tiles.slice().sort(byPlace).map((t) => tileSection(t, edit ? tools(t) : "")).join("")}</div></div>`
        : empty("Dieses Dashboard ist leer", "Füg die erste Kachel hinzu: Kundenfelder, offene Probleme, eine Zahl oder die Uhrzeit.", `<button class="pk-btn" type="button" data-b-tile data-op>${icon("plus")} Kachel hinzufügen</button>`, "apps"));
    lay = b.tiles.map(place);
    applyLayout();
    if (watch) watch.disconnect();
    const wrap = qs(".ze-boardwrap", el);
    if (wrap) {
      let w = wrap.clientWidth;
      watch = new ResizeObserver(() => { if (token !== pageToken) { watch.disconnect(); return; } if (Math.abs(wrap.clientWidth - w) < 2) return; w = wrap.clientWidth; applyLayout(); drawTiles(); });
      watch.observe(wrap);
    }
    const on = (s, fn) => qsa(s, el).forEach((x) => x.onclick = () => fn(x));
    on("[data-b-gaps]", () => { lay = closeGaps(lay); applyLayout(); saveLayout(); });
    bindTabs(qs("[data-boards]", el), (id) => { if (id !== b.id) go("/dashboards/" + enc(id)); });
    on("[data-b-new]", () => newBoard());
    on("[data-b-edit]", async () => { flushLayout(); await chain; if (token !== pageToken) return; boardEdit = edit ? "" : b.id; draw(); drawTiles(); qs("[data-b-edit]", el).focus(); });
    on("[data-b-tile]", () => { if (boardEdit !== b.id) { boardEdit = b.id; draw(); drawTiles(); } editTile(null); });
    on("[data-b-set]", () => boardForm(b, rows, (v) => change((nb) => ({ ...nb, ...v }))));
    on("[data-b-copy]", (x) => run(x, async () => { const n = await POST("/api/dashboards", { ...b, id: "", name: `${b.name} (Kopie)`.slice(0, 80) }); boardEdit = n.id; go("/dashboards/" + enc(n.id)); }, "Dashboard dupliziert."));
    on("[data-b-del]", async (x) => {
      if (!await confirmDialog({ title: `Dashboard ${b.name} löschen?`, text: "Es verschwindet auch von den Fernsehern, die es zeigen." })) return;
      run(x, async () => { await DEL(url); go("/dashboards"); }, "Dashboard gelöscht.");
    });
    if (edit) bindEdit();
  };
  // applyLayout puts the tiles where lay says; on a narrow page they follow each other
  const isFree = () => { const g = qs(".ze-board", el); return !!g && g.classList.contains("ze-board--free"); };
  const applyLayout = () => {
    const g = qs(".ze-board", el);
    if (!g) return;
    g.classList.toggle("ze-board--free", g.clientWidth >= GRID_MIN);
    lay.forEach((t) => { const s = section(t.id); if (s) putTile(s, t); });
    const hint = qs("[data-b-hint]", el);
    if (hint) hint.textContent = isFree() ? "Kacheln ziehen, an der Ecke unten rechts die Größe ändern. Wird sofort gespeichert." : "Zum Verschieben ist das Fenster zu schmal.";
    const gaps = qs("[data-b-gaps]", el);
    if (gaps) gaps.hidden = !isFree();
  };
  // moveTile gives a tile a new place or size, starting from the layout list
  const moveTile = (list, n) => {
    const t = b.tiles.find((x) => x.id === n.id), o = list.find((x) => x.id === n.id), [mw, mh] = KINDS[t.kind].min, lim = (v, a, z) => Math.max(a, Math.min(z, v));
    const x = lim(n.x, 0, GRID - o.w), w = lim(n.w, Math.min(mw, o.w), GRID - x), h = lim(n.h, Math.min(mh, o.h), 60), at = { id: n.id, x, y: Math.max(0, n.y), w, h };
    const old = lay.find((x) => x.id === n.id);
    if (["x", "y", "w", "h"].every((k) => old[k] === at[k])) return;
    lay = settle(list.map((x) => (x.id === n.id ? at : x)), n.id);
    applyLayout();
    if (old.w !== w || old.h !== h) drawOne(t);
  };
  const bindEdit = () => {
    const grid = qs(".ze-board", el);
    if (!grid) return;
    grid.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) { if (e.target.closest("a")) { e.preventDefault(); e.stopPropagation(); } return; }
      const id = btn.closest("[data-tile]").dataset.tile, act = btn.dataset.act, t = b.tiles.find((x) => x.id === id);
      if (act === "edit") editTile(t);
      if (act === "del" && await confirmDialog({ title: `Kachel ${tileTitle(t)} entfernen?`, text: "Sie verschwindet aus diesem Dashboard. Die Daten bleiben.", button: "Entfernen" })) change((nb) => ({ ...nb, tiles: nb.tiles.filter((x) => x.id !== id) })).catch(back);
      if (act === "copy") change((nb) => { nb.tiles.push({ ...t, id: "", ...freeSpot(nb.tiles, t.w, t.h, t.y) }); return nb; }).catch(back);
    });
    grid.onkeydown = (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d || !isFree() || !e.target.closest('[data-act="move"]')) return;
      e.preventDefault();
      const t = lay.find((x) => x.id === e.target.closest("[data-tile]").dataset.tile);
      moveTile(lay, e.shiftKey ? { ...t, w: t.w + d[0], h: t.h + d[1] } : { ...t, x: t.x + d[0], y: t.y + d[1] });
      clearTimeout(layTimer);
      layTimer = setTimeout(flushLayout, 600);
    };
    // A tile follows the pointer in steps of the grid; the others make room and go back when it
    // moves on, as every step starts from the layout before. With a finger only the handles move it.
    grid.onpointerdown = (e) => {
      const sec = e.target.closest("[data-tile]"), size = e.target.closest("[data-size]"), handle = e.target.closest('[data-act="move"]');
      if (!sec || !isFree() || e.button || dragId || (!size && !handle && (e.pointerType === "touch" || e.target.closest("button")))) return;
      e.preventDefault();
      if (handle) handle.focus();
      flushLayout();
      const id = sec.dataset.tile, before = lay, o = lay.find((x) => x.id === id), sx = e.clientX, sy = e.clientY + scrollY, pid = e.pointerId;
      let px = e.clientX, py = e.clientY, timer = 0;
      const step = () => {
        const dx = px - sx, dy = py + scrollY - sy;
        if (!dragId) {
          if (Math.hypot(dx, dy) < 5) return;
          dragId = id;
          sec.classList.add("ze-drag"); grid.classList.add(size ? "ze-sizing" : "ze-moving");
          timer = setInterval(() => { const v = py > innerHeight - 50 ? 14 : py < 110 ? -14 : 0; if (v) { scrollBy(0, v); step(); } }, 16);
        }
        const c = Math.round(dx / (grid.clientWidth / GRID)), r = Math.round(dy / GRID_ROW);
        moveTile(before, size ? { ...o, w: o.w + c, h: o.h + r } : { ...o, x: o.x + c, y: o.y + r });
      };
      const move = (ev) => { if (ev.pointerId === pid) { px = ev.clientX; py = ev.clientY; step(); } };
      const end = (keep) => {
        for (const [n, f] of [["pointermove", move], ["pointerup", up], ["pointercancel", cancel], ["keydown", esc1]]) removeEventListener(n, f, true);
        clearInterval(timer);
        if (!dragId) return;
        dragId = "";
        sec.classList.remove("ze-drag"); grid.classList.remove("ze-moving", "ze-sizing");
        if (token !== pageToken) return;
        if (keep) saveLayout(); else { lay = before; applyLayout(); drawOne(b.tiles.find((t) => t.id === id)); }
      };
      const up = (ev) => { if (ev.pointerId === pid) { move(ev); end(true); } }, cancel = () => end(false), esc1 = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); end(false); } };
      for (const [n, f] of [["pointermove", move], ["pointerup", up], ["pointercancel", cancel], ["keydown", esc1]]) addEventListener(n, f, true);
    };
  };
  draw(); drawTiles();
  const tick = () => {
    if (token !== pageToken) return;
    b.tiles.forEach((t) => { const s = t.kind === "clock" && section(t.id); if (s && qs(".ze-clock", s)) tickClock(s, t); });
    setTimeout(tick, 1000 - (Date.now() % 1000));
  };
  tick();
  await refresh();
  every(60000, token, refresh);
};

// ---------- central thresholds ----------
function splitMetric(s) { const i = String(s || "").indexOf(":"); return i < 0 ? [s || "", ""] : [s.slice(0, i), s.slice(i + 1)]; }
const fmtLimit = (v, u) => `${Number(v).toLocaleString("de-DE", { maximumFractionDigits: 2 })}${u ? (u === "%" ? NNBSP : "\u00a0") + ({ d: Number(v) === 1 ? "Tag" : "Tage", h: "Std.", min: "Min.", rpm: "U/min" }[u] || u) : ""}`;
function thrText(t) {
  if (!t) return "";
  const u = metricUnitOf(splitMetric(t.metric)[0]), op = t.below ? "≤" : "≥", parts = [];
  if (t.disabled) return "aus";
  if (isNum(t.warn)) parts.push(`Warnung ${op} ${fmtLimit(t.warn, u)}`);
  if (isNum(t.crit)) parts.push(`Kritisch ${op} ${fmtLimit(t.crit, u)}`);
  if (t.count > 1) parts.push(`nach ${t.count} Werten`);
  return parts.join(" · ") || "keine Grenze";
}
const findThr = (list, metric) => (list || []).find((t) => t.metric === metric) || (list || []).find((t) => t.metric === splitMetric(metric)[0]) || null;

// thresholdEditor lists thresholds; every change is stored at once with save(list), which
// returns the stored list. fallback(metric) → [threshold, where it comes from] without an entry.
// title is text, intro and foot are HTML around the table.
function thresholdEditor(box, { title, intro = "", foot = "", rows, fallback, none, save }) {
  let list = rows || [];
  const limit = (t, k) => (t.disabled || !isNum(t[k]) ? NONE : `${t.below ? "≤" : "≥"} ${esc(fmtLimit(t[k], metricUnitOf(splitMetric(t.metric)[0])))}`);
  const store = async (next) => { list = await save(next); draw(); };
  const nameOf = (t) => { const [n, inst] = splitMetric(t.metric); return metricLabel(n) + (inst ? ` (${inst})` : ""); };
  const dialog = (i) => {
    const add = i === undefined, used = new Set(list.map((t) => t.metric));
    const names = Object.keys(METRIC_LABELS).filter((n) => n !== "custom").sort((a, b) => metricLabel(a).localeCompare(metricLabel(b), "de"));
    const first = ["disk.usage", "mem.usage", "cpu.usage", "cert.days"].find((n) => !used.has(n)) || "disk.usage";
    const t = add ? { metric: first, below: !!(fallback(first)[0] || {}).below } : list[i], [n, inst] = splitMetric(t.metric), idx = add ? list.length : i;
    // "1.500,5" and "1500.5" both mean the same number
    const num = (v) => { v = String(v ?? "").trim(); if (v.includes(",")) v = v.replace(/\./g, "").replace(",", "."); return v === "" ? undefined : Number(v); };
    formDialog({
      title: add ? "Schwellwert hinzufügen" : `Schwellwert ${nameOf(t)} bearbeiten`, button: add ? "Hinzufügen" : "Speichern",
      fields: [
        { name: "metric", label: "Messwert", type: "select", value: n, wide: true, options: (names.includes(n) ? names : [n, ...names]).map((x) => [x, `${metricLabel(x)} (${x})`]) },
        { name: "warn", label: "Warnung ab", value: isNum(t.warn) ? String(t.warn).replace(".", ",") : "" },
        { name: "crit", label: "Kritisch ab", value: isNum(t.crit) ? String(t.crit).replace(".", ",") : "" },
        { name: "count", label: "Anzahl", type: "number", min: 1, max: 100, value: t.count > 1 ? t.count : "", placeholder: "1", hint: "So viele Werte in Folge, bevor der Zustand wechselt." },
        { name: "instance", label: "Nur für", value: inst, mono: true, placeholder: "alle", hint: "Eine bestimmte Platte oder ein Dienst, z. B. C: oder /var." },
        { name: "below", label: "Schlecht, wenn der Wert kleiner ist", type: "checkbox", value: t.below, hint: "Z. B. Akkuladung oder Resttage eines Zertifikats." },
        { name: "disabled", label: "Diesen Messwert nicht bewerten", type: "checkbox", value: t.disabled },
      ],
      extra: `<p class="pk-help" data-th-def></p>`,
      onMount: (d) => {
        const hint = (change) => {
          const m = qs('[name="metric"]', d).value, [f, src] = fallback(m), u = metricUnitOf(m);
          qs("[data-th-def]", d).textContent = f ? `Ohne diesen Eintrag gilt (${src}): ${thrText(f)}` : "Ohne diesen Eintrag gibt es für den Messwert keine Grenze.";
          ["warn", "crit"].forEach((k) => { qs(`[data-field="${k}"] .pk-label`, d).textContent = `${k === "warn" ? "Warnung" : "Kritisch"} ab${u ? ` (${{ d: "Tage", h: "Std.", min: "Min.", rpm: "U/min" }[u] || u})` : ""}`; });
          if (change) qs('[name="below"]', d).checked = !!(f && f.below);
        };
        qs('[name="metric"]', d).onchange = () => hint(true);
        hint(false);
      },
      submit: async (v) => {
        const nt = { metric: v.metric + (v.instance.trim() ? ":" + v.instance.trim() : "") }, w = num(v.warn), c = num(v.crit), bad = {};
        if (w !== undefined && !isFinite(w)) bad.warn = "Bitte eine Zahl eingeben.";
        if (c !== undefined && !isFinite(c)) bad.crit = "Bitte eine Zahl eingeben.";
        if (Object.keys(bad).length) throw Object.assign(new Error("Bitte die markierten Felder prüfen."), { fields: bad });
        if (w !== undefined) nt.warn = w;
        if (c !== undefined) nt.crit = c;
        if (v.count > 1) nt.count = v.count;
        if (v.below) nt.below = true;
        if (v.disabled) nt.disabled = true;
        const next = list.slice();
        next[idx] = nt;
        try { await store(next); } catch (err) { throw stripErr(err, `thresholds.${idx}`); }
        toast("Schwellwert gespeichert.");
      },
    });
  };
  const draw = () => {
    redraw(box, panel(title, (intro ? `<div class="pk-pad">${intro}</div>` : "") + (list.length ? tableWrap(sortTh("Messwert") + sortTh("Nur für") + th("Warnung", "pk-table__num") + th("Kritisch", "pk-table__num") + sortTh("Anzahl", "pk-table__num pk-col-800") + th('<span class="pk-sr">Aktionen</span>', "pk-table__act"),
      list.map((t, i) => {
        const [n, inst] = splitMetric(t.metric), [f, src] = fallback(t.metric);
        return `<tr><td class="pk-break--any"><b>${esc(metricLabel(n))}</b>${t.disabled ? ` ${pill("Deaktiviert")}` : ""}<small>${f ? `sonst (${esc(src)}): ${esc(thrText(f))}` : "sonst keine Grenze"}</small></td>
        <td data-label="Nur für" class="pk-break--any">${inst ? `<span class="pk-mono">${esc(inst)}</span>` : '<span class="pk-muted">alle</span>'}</td><td data-label="Warnung" class="pk-table__num">${limit(t, "warn")}</td><td data-label="Kritisch" class="pk-table__num">${limit(t, "crit")}</td>
        <td data-label="Anzahl" data-value="${int(t.count)}" class="pk-table__num pk-col-800">${t.count > 1 && !t.disabled ? `${int(t.count)} Werte` : NONE}</td>
        <td class="pk-table__act">${iconBtn(`data-adm data-t-edit="${i}"`, "pencil", `${nameOf(t)} bearbeiten`)}${iconBtn(`data-adm data-t-del="${i}"`, "trash", `${nameOf(t)} entfernen`, true)}</td></tr>`;
      }).join("")) : nothing(none)) + foot, { flush: true, actions: `<button class="pk-btn pk-btn--plain" type="button" data-t-add data-adm>${icon("plus")} Schwellwert hinzufügen</button>` }));
    qs("[data-t-add]", box).onclick = () => dialog();
    qsa("[data-t-edit]", box).forEach((x) => x.onclick = () => dialog(+x.dataset.tEdit));
    qsa("[data-t-del]", box).forEach((x) => x.onclick = async () => {
      const i = +x.dataset.tDel, [f] = fallback(list[i].metric);
      if (await confirmDialog({ title: `Schwellwert ${nameOf(list[i])} entfernen?`, button: "Entfernen", text: f ? `Danach gilt: ${esc(thrText(f))}.` : "Danach gibt es für diesen Messwert keine Grenze der Zentrale." })) run(x, () => store(list.filter((_, j) => j !== i)), "Schwellwert entfernt.");
    });
  };
  draw();
}

// what became of the central thresholds at a customer (core.PolicyStatus)
const POLICY = {
  __proto__: null,
  active: ["Aktiv", "green", "Der Container verwendet sie."], pending: ["Wird übertragen", "blue", "Der Container bekommt sie mit seiner nächsten Meldung."],
  waiting: ["Wartet auf Daten", "", "Der Container hat sich noch nie gemeldet."], old: ["Update nötig", "yellow", "Diese Version von PK95 Monitoring kennt zentrale Schwellwerte noch nicht."],
  refused: ["Im Container aus", "yellow", "Dort ist „Schwellwerte der Zentrale übernehmen“ abgeschaltet."], pull: ["Nur mit Push", "yellow", "Bei Abruf kann die Zentrale nichts an den Container übergeben. Stell auf Push um."],
  off: ["Ausgenommen", "", "Dieser Kunde bekommt keine Schwellwerte der Zentrale."], none: ["Keine", "", "Es sind keine zentralen Schwellwerte eingetragen."],
};
const policyPill = (p) => { const [l, t] = POLICY[p.state] || POLICY.none; return pill(l, t, p.state === "pending"); };
const localNote = (p) => ((p.local || []).length ? `Im Container überschrieben: ${p.local.map((m) => metricLabel(splitMetric(m)[0])).join(", ")}` : "");
const builtIn = (defs) => (m) => [findThr(defs, m), "Standard"];

PAGES["/thresholds"] = async (el, token) => {
  const r = await GET("/api/thresholds");
  if (token !== pageToken) return;
  const defs = r.defaults || [];
  el.innerHTML = pageHead("Schwellwerte", "Einmal festlegen, bei allen Kunden gültig. Die Zentrale übergibt sie jedem Container mit seiner nächsten Meldung.") +
    `<div data-th></div>${panel("Stand bei den Kunden", `<div data-pol></div>`, { flush: true })}`;
  const drawCustomers = (rows) => redraw(qs("[data-pol]", el), rows.length ? tableWrap(sortTh("Kunde") + sortTh("Zustand") + sortTh("Schwellwerte", "pk-table__num") + sortTh("Abweichungen", "pk-table__num") + th("Hinweis", "pk-col-1280"), rows.slice().sort(byName).map((x) => {
    const p = x.thresholds, note = esc(localNote(p) || (["old", "refused", "pull"].includes(p.state) ? POLICY[p.state][2] : ""));
    return `<tr data-href="${instHref(x.id, "thresholds")}"><td class="pk-break--any"><a href="${instHref(x.id, "thresholds")}" data-go><b>${esc(x.name)}</b></a>${note ? `<small class="pk-alt-1280">${note}</small>` : ""}</td><td data-label="Zustand">${policyPill(p)}</td>
      <td data-label="Schwellwerte" class="pk-table__num" data-value="${int(p.count)}">${int(p.count) || NONE}</td><td data-label="Abweichungen" class="pk-table__num" data-value="${int(p.own)}">${int(p.own) || NONE}</td><td data-label="Hinweis" class="pk-col-1280 pk-muted">${note}</td></tr>`;
  }).join("")) : nothing("Noch keine Kunden."));
  drawCustomers(r.instances || []);
  const load = async () => { const n = await GET("/api/thresholds"); if (token === pageToken) drawCustomers(n.instances || []); };
  thresholdEditor(qs("[data-th]", el), {
    title: "Für alle Kunden", rows: r.thresholds, fallback: builtIn(defs), none: "Noch keine. Es gelten die Werte der Container und der eingebaute Standard.",
    intro: `<p class="pk-muted">Es gilt der erste Treffer: eigene Schwellwerte im Container (Gerät, Profil, alle Geräte), dann die Abweichung für den Kunden, dann diese Liste, dann der eingebaute Standard.</p>`,
    foot: `<div class="pk-pad"><details class="pk-more" data-keep="defaults"><summary>${icon("chevron-down")} Eingebaute Standardwerte</summary>${tableWrap(th("Messwert") + th("Grenzen"), defs.map((t) => `<tr><td class="pk-break--any">${esc(metricLabel(splitMetric(t.metric)[0]))} <small class="pk-mono">${esc(t.metric)}</small></td><td data-label="Grenzen">${esc(thrText(t))}</td></tr>`).join(""))}</details></div>`,
    save: async (list) => { const s = await PUT("/api/settings", { thresholds: list }); load().catch(() => {}); return s.thresholds || []; },
  });
  every(30000, token, load);
};

// paneThresholds is the tab of a customer.
async function paneThresholds(pane, inst, alive, reload) {
  pane.innerHTML = loadingPanel();
  const r = await GET("/api/thresholds");
  if (!alive()) return;
  const row = (r.instances || []).find((x) => x.id === inst.id), p = row.thresholds, global = r.thresholds || [], defs = r.defaults || [], own = inst.thresholds || [];
  const put = (list, off) => PUT(`/api/instances/${enc(inst.id)}/thresholds`, { thresholds: list, off });
  const rest = global.filter((t) => !own.some((o) => o.metric === t.metric));
  pane.innerHTML = `<section class="pk-panel"><div class="pk-setting"><div>Schwellwerte der Zentrale ${policyPill(p)}<small>${esc((POLICY[p.state] || POLICY.none)[2])} ${esc(localNote(p))}</small></div><button class="pk-btn pk-btn--plain" type="button" data-off data-adm>${inst.no_thresholds ? "Wieder übernehmen" : "Kunden ausnehmen"}</button></div></section>
    ${inst.no_thresholds ? "" : `<div data-th></div>${panel("Von „Für alle Kunden“", rest.length ? `<ul class="pk-list">${rest.map((t) => { const [n, i] = splitMetric(t.metric); return `<li><div class="pk-break--any"><b>${esc(metricLabel(n))}</b>${i ? ` <span class="pk-mono">${esc(i)}</span>` : ""}</div><span>${esc(thrText(t))}</span></li>`; }).join("")}</ul>` : nothing("Keine."), { flush: true, count: rest.length, actions: `<a class="pk-btn pk-btn--plain pk-btn--small" href="/thresholds" data-go data-adm>Bearbeiten</a>` })}`}`;
  // the tab is drawn again with the new state; thresholds are not part of the customer's refresh
  const again = async () => { await reload(); if (alive()) await paneThresholds(pane, (await GET(`/api/instances/${enc(inst.id)}`)).instance, alive, reload); };
  qs("[data-off]", pane).onclick = (e) => run(e.currentTarget, async () => { await put(own, !inst.no_thresholds); await again(); });
  if (!inst.no_thresholds) thresholdEditor(qs("[data-th]", pane), {
    title: "Abweichend nur für diesen Kunden", rows: own, none: "Keine Abweichungen, es gilt die Liste für alle Kunden.",
    fallback: (m) => { const g = findThr(global, m); return g ? [g, "alle Kunden"] : builtIn(defs)(m); },
    save: async (list) => { const s = await put(list, false); setTimeout(() => again().catch(() => {}), 0); return s.thresholds; },
  });
}
