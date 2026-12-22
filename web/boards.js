// PK95 Monitoring Zentrale – dashboards, their page on a TV and the central thresholds.
// The grid (settle, freeSpot, closeGaps, dragging) and the page of a screen follow
// PK95 Monitoring (web/app.js there); the tiles are the Zentrale's own (internal/core/boards.go).
"use strict";

// ---------- grid ----------
const GRID = 24, GRID_ROW = 24; // columns, and height of a row in px (as in style.css)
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

// ---------- kinds of tiles ----------
// kind → label, icon, size of a new one, smallest size, what it shows
const KINDS = {
  status: { l: "Gesamtzustand", ic: "pulse", size: [18, 5], min: [6, 4], d: "Wie viele Kunden, Geräte und Alarme in Ordnung sind" },
  customers: { l: "Kundenfelder", ic: "apps", size: [14, 18], min: [5, 5], d: "Ein Feld je Kunde in der Farbe seines Zustands" },
  problems: { l: "Offene Probleme", ic: "warn", size: [12, 18], min: [6, 5], d: "Nicht erreichbare Kunden und offene Alarme" },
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
  number: { customers_bad: "Kunden mit Problemen", customers: "Kunden", customers_ok: "Kunden in Ordnung", offline: "Nicht erreichbare Kunden", devices: "Geräte", devices_ok: "Geräte in Ordnung", devices_warn: "Geräte mit Warnung", devices_crit: "Kritische Geräte", alerts: "Offene Alarme", alerts_crit: "Kritische Alarme", alerts_warn: "Warnungen", alerts_new: "Neue Alarme", availability: "Erreichbarkeit", checks: "Überwachte Checks" },
  donut: { devices: "Geräte nach Zustand", customers: "Kunden nach Zustand", alerts: "Offene Alarme", checks: "Checks nach Zustand" },
  bar: { alerts: "Offene Alarme je Kunde", alerts_new: "Neue Alarme je Kunde", devices_bad: "Geräte mit Problemen je Kunde", devices: "Geräte je Kunde", availability: "Erreichbarkeit je Kunde", cpu: "CPU-Auslastung der Geräte", mem: "Arbeitsspeicher der Geräte", disk: "Vollste Festplatte der Geräte" },
};
const SHOWS = { // key, label, on in a new tile
  status: [["customers", "Kunden", 1], ["devices", "Geräte", 1], ["alerts", "Alarme", 1]],
  customers: [["problem", "Schlimmstes Problem", 1], ["devices", "Zahl der Geräte", 1], ["seen", "Letzter Kontakt", 0], ["bad", "Nur Kunden mit Problemen", 0]],
  problems: [["offline", "Nicht erreichbare Kunden", 1], ["crit", "Kritische Alarme", 1], ["warn", "Warnungen", 1], ["acked", "Auch quittierte", 0]],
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
const S_CLS = { __proto__: null, offline: "off", crit: "crit", warn: "warn", ok: "ok", maintenance: "maint" };
const sCls = (s) => S_CLS[s] || "none";
const S_LABEL = { __proto__: null, offline: "Nicht erreichbar", crit: "Kritisch", warn: "Warnung", ok: "In Ordnung", maintenance: "Wartung", unknown: "Unbekannt", new: "Wartet auf Daten", disabled: "Deaktiviert", acked: "Quittiert" };
const S_ICON = { __proto__: null, offline: "signal", crit: "x", warn: "warn", ok: "check", maintenance: "wrench" }; // the state must not depend on the colour alone
const S_ORDER = ["offline", "crit", "warn", "acked", "unknown", "new", "maintenance", "ok"];
// itemTag wraps an entry in a link to its customer where there is one to follow.
const itemTag = (it, cls, html, tab = "", attrs = "") => (it.id && tvPage === null ? `<a class="${cls}" href="${instHref(it.id, tab)}" data-go ${attrs}>${html}</a>` : `<div class="${cls}" ${attrs}>${html}</div>`);
const nothing = (text, ic = "check") => `<div class="tile-empty${ic === "check" ? " good" : ""}">${icon(ic)}<span>${esc(text)}</span></div>`;

// paged cuts a list to what fits; on a TV the pages take turns, in the browser the tile scrolls.
function paged(box, items, per) {
  const pages = Math.ceil(items.length / Math.max(1, per));
  if (tvPage === null || pages <= 1) { delete box.dataset.pages; return { list: items, foot: "" }; }
  const p = tvPage % pages;
  box.dataset.pages = pages;
  return { list: items.slice(p * per, (p + 1) * per), foot: `<div class="t-pages">${Array.from({ length: pages }, (_, i) => `<i${i === p ? ' class="on"' : ""}></i>`).join("")}</div>` };
}

const DRAW = {
  status(box, t, d) {
    const L = { customers: "Kunden", devices: "Geräte", alerts: "Alarme" };
    box.innerHTML = `<div class="t-status">${t.show.map((k) => {
      const c = (d.status || {})[k] || {}, n = (s) => int(c[s]);
      const total = Object.entries(c).reduce((a, [s, v]) => a + (s === "disabled" ? 0 : int(v)), 0);
      const bad = n("offline") + n("crit") + n("warn");
      const tone = n("offline") || n("crit") ? "crit" : n("warn") ? "warn" : k === "alerts" || n("ok") ? "ok" : "none";
      const big = k === "alerts" ? String(bad) : `${n("ok")}<small>/${total}</small>`;
      const parts = [["offline", "nicht erreichbar"], ["crit", "kritisch"], ["warn", n("warn") === 1 ? "Warnung" : "Warnungen"], ["maintenance", "Wartung"], ["acked", "quittiert"]].filter(([s]) => n(s)).map(([s, l]) => `<span class="ts-${sCls(s)}">${n(s)} ${l}</span>`).join("");
      return `<div class="t-stat s-${tone}"><span class="ts-l">${L[k]}</span><b>${big}</b><span class="ts-p">${parts || (k === "alerts" ? "keine offen" : total ? "alle in Ordnung" : "noch keine")}</span></div>`;
    }).join("")}</div>`;
  },
  customers(box, t, d) {
    const items = d.items || [];
    if (!items.length) { box.innerHTML = nothing(t.show.includes("bad") ? "Alle Kunden in Ordnung" : "Noch keine Kunden", t.show.includes("bad") ? "check" : "apps"); return; }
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
    box.innerHTML = `<div class="t-cust z-${esc(t.size || "m")}" style="grid-template-columns:repeat(${useCols},minmax(0,1fr));grid-auto-rows:${rowH}px">${list.map((x) => {
      const sub = x.message || (["new", "maintenance", "unknown"].includes(x.state) ? S_LABEL[x.state] : "");
      const facts = [x.devices ? (x.bad ? `${int(x.bad)} von ${int(x.devices)} Geräten` : `${int(x.devices)} ${int(x.devices) === 1 ? "Gerät" : "Geräte"}`) : "", x.ts ? fmtAgo(x.ts) : ""].filter(Boolean).join(" · ");
      return itemTag(x, `t-cu s-${sCls(x.state)}`, `<b>${icon(S_ICON[x.state] || "clock")}${esc(x.name)}</b>${sub ? `<span class="tc-m">${esc(sub)}</span>` : ""}${facts ? `<span class="tc-f">${esc(facts)}</span>` : ""}`, "", `title="${esc(`${x.name}: ${S_LABEL[x.state] || ""}${x.message ? " – " + x.message : ""}`)}"`);
    }).join("")}</div>${foot}`;
  },
  list(box, t, d, none) {
    const items = d.items || [];
    if (!items.length) { box.innerHTML = nothing(none, t.kind === "problems" ? "check" : "bell"); return; }
    const narrow = box.clientWidth < 520, h = ({ s: 30, m: 38, l: 48, xl: 62 }[t.size] || 38) * (narrow ? 1.55 : 1);
    const { list, foot } = paged(box, items, Math.max(1, Math.floor((box.clientHeight - 14) / h)));
    box.innerHTML = `<div class="t-list z-${esc(t.size || "m")}${narrow ? " narrow" : ""}" style="--rh:${Math.round(h)}px">${list.map((x) => itemTag(x, `t-row s-${sCls(x.state)}${x.acked ? " acked" : ""}`,
      `<span class="tr-n">${esc(x.name)}</span><span class="tr-s">${esc(x.sub || "")}</span><span class="tr-m">${esc(x.message || "")}</span><span class="tr-t">${esc(x.ts ? (t.kind === "events" ? fmtAgo(x.ts) : fmtSince(x.ts).replace("weniger als ", "< ")) : "")}</span>`,
      t.kind === "problems" ? "alerts" : "", `title="${esc([x.name, x.sub, x.message].filter(Boolean).join(" · "))}"`)).join("")}</div>${foot}`;
  },
  problems(box, t, d) { DRAW.list(box, t, d, "Keine offenen Probleme"); },
  events(box, t, d) { DRAW.list(box, t, d, "In den letzten 24 Stunden ist nichts passiert"); },
  number(box, t, d) {
    const has = isNum(d.value), v = !has ? "—" : d.unit === "%" ? fmtAvail(d.value) : fmtNum(d.value, 0);
    const size = Math.max(22, Math.min(box.clientHeight * 0.72, (box.clientWidth / Math.max(2, v.length)) * 1.55, 160));
    box.innerHTML = `<div class="t-num s-${sCls(d.state)}"><b style="font-size:${Math.round(size)}px">${esc(v)}</b></div>`;
  },
  donut(box, t, d) {
    const c = d.counts || {}, parts = S_ORDER.map((s) => [s, int(c[s])]).filter(([, n]) => n > 0), total = parts.reduce((a, [, n]) => a + n, 0);
    if (!total) { box.innerHTML = nothing(t.measure === "alerts" ? "Keine offenen Alarme" : "Noch keine Daten", t.measure === "alerts" ? "check" : "chart"); return; }
    const R = 42, U = 2 * Math.PI * R;
    let at = 0;
    const arcs = parts.map(([s, n]) => { const len = (n / total) * U, a = `<circle class="sg-${sCls(s)}" cx="60" cy="60" r="${R}" stroke-dasharray="${Math.max(len - (parts.length > 1 ? 1.5 : 0), 0.8).toFixed(2)} ${U.toFixed(2)}" stroke-dashoffset="${(-at).toFixed(2)}"/>`; at += len; return a; }).join("");
    const side = box.clientWidth > box.clientHeight * 1.25;
    box.innerHTML = `<div class="t-donut${side ? " side" : ""}"><svg viewBox="0 0 120 120" role="img" aria-label="${esc(parts.map(([s, n]) => `${n} ${S_LABEL[s]}`).join(", "))}"><g transform="rotate(-90 60 60)" fill="none" stroke-width="15">${arcs}</g><text x="60" y="68" text-anchor="middle">${esc(fmtNum(total, 0))}</text></svg>
      <ul>${parts.map(([s, n]) => `<li><i class="bg-${sCls(s)}"></i><span>${esc(S_LABEL[s])}</span><b>${esc(fmtNum(n, 0))}</b></li>`).join("")}</ul></div>`;
  },
  bar(box, t, d) {
    const items = d.items || [];
    if (!items.length) { box.innerHTML = ["alerts", "alerts_new", "devices_bad"].includes(t.measure) ? nothing(t.measure === "devices_bad" ? "Kein Gerät hat Probleme" : "Keine Alarme") : nothing("Noch keine Werte", "chart"); return; }
    const pctM = d.unit === "%", max = pctM ? 100 : Math.max(1, ...items.map((x) => x.value));
    // availabilities lie close together: start the scale just below the lowest
    const low = t.measure === "availability" ? Math.max(0, Math.floor(Math.min(...items.map((x) => x.value))) - 1) : 0;
    const h = 30, fit = tvPage === null ? items.length : Math.max(1, Math.floor(box.clientHeight / h)), list = items.slice(0, fit);
    const oneCust = items.every((x) => x.sub === items[0].sub);
    box.innerHTML = `<div class="t-bars" style="grid-auto-rows:minmax(${h}px,${h * 1.7}px)">${list.map((x) => itemTag(x, "t-bar",
      `<span class="tb-l">${esc(x.name)}${x.sub && !oneCust ? ` <small>${esc(x.sub)}</small>` : ""}</span><span class="tb-t"><i class="bg-${x.state ? sCls(x.state) : "accent"}" style="width:${Math.max(0.8, (100 * (x.value - low)) / (max - low)).toFixed(1)}%"></i></span><b>${esc(t.measure === "availability" ? fmtAvail(x.value) : pctM ? fmtPct(x.value) : fmtNum(x.value, 0))}</b>`,
      "", `title="${esc([x.name, x.sub].filter(Boolean).join(" · "))}"`)).join("")}</div>`;
  },
  column(box, t, d) {
    const b = d.buckets || [], max = Math.max(1, ...b.map((x) => x.warn + x.crit));
    const hour = t.range === "24h", every = Math.ceil(b.length / Math.max(2, Math.floor(box.clientWidth / 62)));
    const lab = (ts) => { const x = new Date(ts * 1000); return hour ? x.getHours() + " Uhr" : x.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }); };
    box.innerHTML = `<div class="t-cols"><div class="tk-max">${max}</div><div class="tk-plot">${b.map((x) => `<span title="${esc(`${lab(x.ts)}: ${x.crit} kritisch, ${x.warn} Warnungen`)}"><i class="bg-crit" style="height:${((100 * x.crit) / max).toFixed(1)}%"></i><i class="bg-warn" style="height:${((100 * x.warn) / max).toFixed(1)}%"></i></span>`).join("")}</div>
      <div class="tk-axis">${b.map((x, i) => `<span>${(b.length - 1 - i) % every === 0 ? esc(lab(x.ts)) : ""}</span>`).join("")}</div>
      <div class="tk-legend"><span><i class="bg-crit"></i>Kritisch</span><span><i class="bg-warn"></i>Warnung</span><span class="spacer"></span><span>${esc(fmtNum(d.total, 0))} ${d.total === 1 ? "Alarm" : "Alarme"}</span></div></div>`;
  },
  timeline(box, t, d) {
    const items = d.items || [], span = Math.max(1, d.to - d.from);
    if (!items.length) { box.innerHTML = nothing("Noch keine Kunden", "clock"); return; }
    const { list, foot } = paged(box, items, Math.max(1, Math.floor((box.clientHeight - 32) / 30)));
    const ticks = Array.from({ length: 5 }, (_, i) => d.from + (span * i) / 5);
    const lab = (ts) => new Date(ts * 1000).toLocaleString("de-DE", t.range === "24h" ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit" });
    box.innerHTML = `<div class="t-tl">${list.map((x) => itemTag(x, "tt-row", `<span class="tt-n"><i class="bg-${sCls(x.state)}"></i>${esc(x.name)}</span><span class="tt-bar">${(x.bar || []).map((s) => `<i class="bg-${sCls(s.state)}" style="left:${((100 * (s.from - d.from)) / span).toFixed(2)}%;width:${Math.max(0.2, (100 * (s.to - s.from)) / span).toFixed(2)}%" title="${esc(`${S_LABEL[s.state] || ""}: ${fmtTime(s.from)} – ${fmtTime(s.to)}`)}"></i>`).join("")}</span><b>${esc(fmtAvail(x.value))}</b>`)).join("")}
      <div class="tt-row tt-axis"><span></span><span class="tt-ticks">${ticks.map((x, i) => `<span style="left:${i * 20}%">${esc(lab(x))}</span>`).join("")}</span><b></b></div></div>${foot}`;
  },
  text(box, t) {
    box.innerHTML = `<div class="tv-text z-${esc(t.size || "m")} a-${esc(t.align || "left")}"><div>${esc(t.text)}</div></div>`;
  },
  clock(box, t) {
    const on = (k) => (t.show || []).includes(k), W = box.clientWidth, H = box.clientHeight || 100;
    const lines = (on("date") ? 1 : 0) + (on("live") ? 1 : 0), size = Math.max(20, Math.min((W / (on("seconds") ? 8 : 5)) * 1.7, H - lines * 21 - 4, 150));
    box.innerHTML = `<div class="tv-clock${W < 230 ? " small" : ""}"><b style="font-size:${Math.round(size)}px"></b>${on("date") ? "<span data-c-date></span>" : ""}${on("live") ? `<span class="tc-live" data-c-live><i></i><span></span></span>` : ""}</div>`;
    tickClock(box, t);
  },
};
function tickClock(box, t) {
  const now = Date.now(), put = (n, s) => { if (n && n.textContent !== s) n.textContent = s; };
  put(qs(".tv-clock b", box), CLOCK_F[(t.show || []).includes("seconds") ? "s" : "t"].format(now));
  const small = !!qs(".tv-clock.small", box); // no room for the long texts
  put(qs("[data-c-date]", box), CLOCK_F[small ? "k" : "d"].format(now));
  const l = qs("[data-c-live]", box);
  if (!l) return;
  const ok = boardLive.at && !boardLive.err && now - boardLive.at < 150000; // read every 60 s
  l.classList.toggle("off", !ok);
  put(qs("span", l), boardLive.at ? `${ok ? "Live" : "Nicht live"} · ${small ? "" : "Stand "}${CLOCK_F.t.format(boardLive.at)}` : boardLive.err ? "Nicht live" : "Lädt …");
}

const tileSection = (t, tools = "") => `<section class="panel btile k-${esc(t.kind)}${bareTile(t) ? " bare" : ""}" data-tile="${esc(t.id)}">${bareTile(t) ? "" : `<div class="tile-head"><h2 title="${esc(tileTitle(t))}">${esc(tileTitle(t))}</h2><span class="muted small">${esc(tileSub(t))}</span></div>`}${tools}<div class="tile-body"></div></section>`;
function fillTile(sec, t, d, failed) {
  const box = qs(".tile-body", sec);
  if (!noData(t) && !d) { box.innerHTML = failed ? nothing(failed, "warn") : `<div class="tile-empty"><span class="spinner"></span></div>`; return; }
  (DRAW[t.kind] || DRAW.text)(box, { show: [], ...t }, d || {});
}

// ---------- dashboards on a TV (/screen#<secret>) and in full screen (/tv/<id>) ----------
// The page of a screen has no account: the secret behind the # opens only its dashboards
// (internal/api/screens.go). It runs for months without anybody touching it, so it keeps trying
// when the server is away, shows how old its values are and reloads itself after an update.
// With the ID of a dashboard it shows just that one to a signed-in user.
let screenOn = false;
function screenPage(boardId = "") {
  if (screenOn) return;
  screenOn = true;
  addEventListener("hashchange", () => location.reload());
  const token = location.hash.slice(1).trim(), root = document.documentElement;
  const EVERY = 60000, STALE = 150000, PAGE = 10000; // PAGE: a page of a long list
  const paths = boardId ? { cfg: `/api/dashboards/${enc(boardId)}/screen`, data: () => `/api/dashboards/${enc(boardId)}/data` } : { cfg: "/api/screen", data: (id) => "/api/screen/boards/" + enc(id) };
  const close = () => { location.href = "/dashboards/" + enc(boardId); };
  let cfg = null, at = 0, ok = 0, locked = "", failed = "", turn = 0, values = new Map(), shown = "";
  let since = Date.now(), page = 0;
  const pageNo = () => Math.floor((Date.now() - since) / PAGE);
  let pose = "", roll = null, due = Infinity; // what stands on the screen and how, its scrolling, when the next dashboard comes
  tvPage = 0;
  document.body.classList.add("screen");
  app.innerHTML = `<header class="scr-bar"><img src="/logo.svg" alt=""><b data-s-inst></b><span data-s-name></span><span class="scr-dots" data-s-dots></span>
    <span class="scr-state" data-s-state></span><time data-s-time></time>${boardId ? `<button class="bar-btn scr-close" type="button" title="Vollbild beenden (Esc)" aria-label="Vollbild beenden">${icon("x")}</button>` : ""}</header><main class="scr-view" data-s-view><div class="scr-msg"><span class="spinner"></span></div></main>`;
  if (boardId) {
    qs(".scr-close", app).onclick = close;
    addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  }
  const put = (sel, html) => { const n = qs(sel, app); if (n.innerHTML !== html) n.innerHTML = html; };
  const get = async (path) => {
    let res;
    try { res = await fetch(path, boardId ? { credentials: "same-origin", cache: "no-store" } : { headers: { Authorization: "Bearer " + token }, credentials: "omit", cache: "no-store" }); } catch (e) { throw new Error("Server nicht erreichbar."); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `Fehler ${res.status}`), { status: res.status });
    return data;
  };
  const message = (title, text) => { shown = ""; put("[data-s-view]", `<div class="scr-msg">${icon("desktop")}<b>${esc(title)}</b><p>${esc(text)}</p></div>`); };

  const bar = () => {
    const now = Date.now(), b = cfg && cfg.boards[at], stale = ok && now - ok > STALE;
    put("[data-s-inst]", esc((cfg && cfg.instance) || "PK95 Zentrale"));
    put("[data-s-name]", b ? esc(b.name) : "");
    put("[data-s-dots]", cfg && cfg.boards.length > 1 ? cfg.boards.map((_, i) => `<i${i === at ? ' class="on"' : ""}></i>`).join("") : "");
    const n = (v, tone, l) => (v ? pill(`${v} ${l}`, tone, true) : "");
    put("[data-s-state]", locked || !cfg ? "" : stale ? pill(`Nicht live · Stand ${CLOCK_F.t.format(ok)}`, "rose", true)
      : n(cfg.crit, "rose", "kritisch") + n(cfg.warn, "amber", cfg.warn === 1 ? "Warnung" : "Warnungen") || pill("Alles in Ordnung", "green", true));
    put("[data-s-time]", esc(CLOCK_F.t.format(now)));
    if (b) b.tiles.forEach((t) => { const s = t.kind === "clock" && qs(`[data-tile="${CSS.escape(t.id)}"]`, app); if (s && qs(".tv-clock", s)) tickClock(s, t); });
  };
  // arrange starts what stands on the screen anew when it changed: scrolls by dist px (0 = it
  // fits) and says when the next dashboard comes, never in the middle of a pass.
  const arrange = (now, dist) => {
    if (pose === now) return;
    pose = now; since = Date.now(); page = tvPage = 0;
    if (roll) { roll.cancel(); roll = null; }
    let stay = (cfg ? cfg.seconds : 30) * 1000;
    if (dist > 0) {
      const HOLD = 6000, BACK = 1500, down = (dist / qs("[data-s-view]", app).clientHeight) * 25000, all = HOLD + down + HOLD + BACK;
      const top = { transform: "translateY(0)" }, end = { transform: `translateY(${-dist}px)` };
      roll = qs(".scr-roll", app).animate([top, { ...top, offset: HOLD / all }, { ...end, offset: (HOLD + down) / all }, { ...end, offset: (all - BACK) / all, easing: "ease-in-out" }, top], { duration: all, iterations: Infinity });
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
    if (locked) return message(locked, boardId ? "Bitte in der Zentrale neu anmelden." : "In der Zentrale unter Dashboards → Fernseher gibt es einen neuen Link.");
    if (!cfg) return failed ? message("Noch keine Verbindung", failed + " Es wird weiter versucht.") : undefined;
    const b = cfg.boards[at], view = qs("[data-s-view]", app);
    if (!b) return message("Kein Dashboard ausgewählt", "Wähle in der Zentrale unter Dashboards → Fernseher welche aus.");
    if (!b.tiles.length) return message(b.name, "Dieses Dashboard hat noch keine Kacheln.");
    const key = `${b.id}:${b.rev}:${b.anonymous}`;
    if (shown !== key) {
      view.innerHTML = `<div class="scr-roll"><div class="board free">${b.tiles.map((t) => tileSection(t)).join("")}</div></div>`;
      b.tiles.forEach((t, i) => { qsa(".btile", view)[i].style.gridArea = `${t.y + 1} / ${t.x + 1} / span ${t.h} / span ${t.w}`; });
      shown = key;
    }
    const grid = qs(".board", view), high = Math.max(...b.tiles.map((t) => t.y + t.h)) * GRID_ROW + 8;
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
    const b = cfg.boards[at], d = values.get(b.id) || {}, secs = qsa("[data-s-view] .btile", app);
    b.tiles.forEach((t, i) => { if (secs[i] && (!only || qs(only, secs[i]))) fillTile(secs[i], t, d[t.id], failed); });
  };
  // show reads the values of a dashboard and then changes to it
  const show = async (i) => {
    const my = ++turn, b = cfg.boards[i];
    if (b) {
      try { values.set(b.id, (await get(paths.data(b.id))).tiles || {}); ok = Date.now(); failed = ""; boardLive = { at: ok, err: false }; }
      catch (e) { if (e.status === 401) throw e; failed = e.message; boardLive.err = true; }
    }
    if (my !== turn) return;
    at = i; draw();
  };
  // trouble: without access the values disappear, otherwise the last ones stay
  const trouble = (e) => {
    if (e.status === 401 || e.status === 404) { locked = e.message; cfg = null; values = new Map(); turn++; } else failed = e.message;
    draw();
  };
  const load = async () => {
    try {
      const n = await get(paths.cfg);
      if (cfg && n.version !== cfg.version) { location.reload(); return; }
      const cur = cfg && cfg.boards[at], i = cur ? n.boards.findIndex((b) => b.id === cur.id) : 0;
      cfg = n; locked = failed = "";
      if (cfg.theme) root.setAttribute("data-theme", cfg.theme);
      document.title = `${cfg.name} – PK95 Zentrale`;
      await show(Math.max(0, i));
    } catch (e) { trouble(e); }
  };
  const loop = async () => { await load(); setTimeout(loop, EVERY); };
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
  const mouse = () => { document.body.classList.remove("idle"); clearTimeout(hide); hide = setTimeout(() => document.body.classList.add("idle"), 4000); };
  addEventListener("pointermove", mouse);
  let size = 0;
  addEventListener("resize", () => { clearTimeout(size); size = setTimeout(draw, 150); });
  const awake = () => { if (navigator.wakeLock && !document.hidden) navigator.wakeLock.request("screen").catch(() => {}); }; // a tablet or TV browser
  document.addEventListener("visibilitychange", awake);
  mouse(); awake(); tick();
  loop();
}

// ---------- the list of the screens ----------
const boardScopeText = (b, names) => {
  const list = (l) => (l.length > 3 ? `${l.slice(0, 3).join(", ")} und ${l.length - 3} weitere` : l.join(", "));
  return (b.scope === "instances" ? list(b.instances.map((id) => names.get(id) || "gelöschter Kunde")) : b.scope === "folders" ? list(b.folders) : "Alle Kunden") + (b.anonymous ? " · anonym" : "");
};
const boardNames = (rows) => new Map((rows || []).map((x) => [x.id, x.name]));

PAGES["/screens"] = async (el, token) => {
  const [sl, bl, il] = await Promise.all([GET("/api/screens"), GET("/api/dashboards"), GET("/api/instances")]);
  if (token !== pageToken) return;
  const boards = bl.dashboards || [], names = boardNames(il.instances);
  const nameOf = (id) => { const b = boards.find((x) => x.id === id); return b ? `${esc(b.name)}${b.anonymous ? ` <span class="tag">anonym</span>` : ""}` : '<span class="muted">gelöscht</span>'; };
  const linkDialog = (r, name) => setTimeout(() => {
    const link = (r.base || location.origin) + r.path;
    // Chromium takes the pin only together with a profile folder of its own
    const pin = r.pin ? ` --user-data-dir=$HOME/.config/pk95-tv --ignore-certificate-errors-spki-list=${r.pin}` : "";
    const d = openDialog(`<div class="dlg-head"><span class="dlg-ic">${icon("desktop")}</span><div class="grow"><div class="dlg-title">Link für „${esc(name)}“</div>
        <p class="dlg-text">Öffne ihn im Browser des Fernsehers. Er wird nur dieses eine Mal angezeigt, später bekommst du nur einen neuen.</p></div></div>
      <div class="dlg-body">${codeBlock(link)}
        <details class="howto"><summary>Raspberry Pi: beim Einschalten im Vollbild starten</summary>
          <p class="hint">Raspberry Pi OS mit Desktop und automatischer Anmeldung. Im Terminal des Raspberry Pi einfügen und neu starten:</p>
          ${codeBlock(`mkdir -p ~/.config/labwc\necho "chromium '${link}' --kiosk --noerrdialogs --disable-infobars --no-first-run --password-store=basic${pin} &" >> ~/.config/labwc/autostart\nsudo raspi-config nonint do_blanking 1\nsudo reboot`)}</details>
        ${callout("yellow", "Wie ein Passwort behandeln", "Wer den Link hat, sieht die gewählten Dashboards, sonst nichts. Ist er in falsche Hände geraten, erzeuge einen neuen.")}</div>
      <div class="dlg-foot"><a class="btn gray" href="${esc(link)}" target="_blank" rel="noopener">${icon("eye")} Ansehen</a><span class="spacer"></span><button class="btn" type="button" data-close>Fertig</button></div>`, "wide");
    bindCopy(d);
    qs("[data-close]", d).onclick = () => d.close();
    qs("[data-copy]", d).focus();
  }, 0);
  const edit = (s) => formDialog({
    title: s ? `${s.name} bearbeiten` : "Fernseher einrichten", ic: "desktop", cls: "", button: s ? "Speichern" : "Weiter",
    fields: [{ name: "name", label: "Name", required: true, wide: true, value: s ? s.name : "", placeholder: "z. B. Leitstand oder Empfang" },
      { type: "html", name: "boards", wide: true, html: `<span class="fl">Dashboards</span><div class="pick-list">${boards.map((b) => `<label class="check"><input type="checkbox" data-sb="${esc(b.id)}" ${(s ? s.boards.includes(b.id) : boards.length === 1) ? "checked" : ""}><span class="ct"><span>${esc(b.name)}</span><small>${esc(boardScopeText(b, names))}</small></span></label>`).join("")}</div><span class="hint">Mehrere wechseln sich ab.</span><span class="err" hidden></span>` },
      { name: "anonymous", label: "Immer ohne Kundennamen", type: "checkbox", wide: true, value: s ? s.anonymous : false, hint: "Für Fernseher, die Besucher sehen: Auch Dashboards mit Namen erscheinen hier anonymisiert." },
      { name: "seconds", label: "Wechsel nach (Sekunden)", type: "number", min: 10, max: 3600, value: s ? s.seconds : 30 },
      { name: "theme", label: "Erscheinungsbild", type: "select", value: s ? s.theme : "dark", options: [["dark", "Dunkel"], ["light", "Hell"]] }],
    submit: async (v, d) => {
      const body = { name: v.name.trim(), boards: qsa("[data-sb]", d).filter((x) => x.checked).map((x) => x.dataset.sb), seconds: Number(v.seconds) || 0, theme: v.theme, anonymous: v.anonymous };
      const r = s ? await PUT(`/api/screens/${enc(s.id)}`, body) : await POST("/api/screens", body);
      draw(r.screens);
      if (s) toast("Gespeichert – auf dem Fernseher spätestens in einer Minute."); else linkDialog(r, body.name);
    },
  });
  const draw = (list) => {
    if (token !== pageToken) return;
    const add = boards.length ? `<button class="btn" type="button" data-s-add>${icon("plus")} Fernseher einrichten</button>` : "";
    el.innerHTML = pageHead("Fernseher", "Dashboards im Vollbild, ohne Anmeldung: Jeder Fernseher hat seinen eigenen geheimen Link und zeigt nur die gewählten Dashboards.", list.length ? add : "", ["/dashboards", "Dashboards"]) +
      (list.length ? `<div class="panel flush"><div class="table-wrap"><table class="resp"><thead><tr><th>Name</th><th>Dashboards</th><th>Kundennamen</th><th>Wechsel</th><th>Zuletzt gesehen</th><th><span class="sr-only">Aktionen</span></th></tr></thead><tbody>
        ${list.map((s) => {
          const on = s.last_seen && nowSec() - s.last_seen < 180;
          const ib = (act, ic, l, red) => `<button class="ib${red ? " red" : ""}" type="button" data-s-${act}="${esc(s.id)}" title="${l}" aria-label="${esc(`${s.name}: ${l}`)}">${icon(ic)}</button>`;
          return `<tr><td data-l="Name" class="t-main">${esc(s.name)}</td><td data-l="Dashboards">${s.boards.map(nameOf).join(", ")}</td>
          <td data-l="Kundennamen">${s.anonymous ? pill("nie", "blue") : '<span class="muted">wie im Dashboard</span>'}</td>
          <td data-l="Wechsel" class="nowrap">${s.boards.length > 1 ? `alle ${int(s.seconds)} s` : "—"}</td>
          <td data-l="Zuletzt gesehen" class="nowrap">${on ? pill("läuft", "green", true) : s.last_seen ? esc(fmtAgo(s.last_seen)) : '<span class="muted">noch nie</span>'}</td>
          <td class="act nowrap">${ib("edit", "pencil", "Bearbeiten")} ${ib("link", "link", "Neuer Link")} ${ib("del", "trash", "Löschen", true)}</td></tr>`;
        }).join("")}</tbody></table></div></div>`
        : boards.length ? empty("Noch kein Fernseher", "Zeige deine Dashboards dauerhaft an der Wand, zum Beispiel mit einem Raspberry Pi am Fernseher.", add, "desktop")
          : empty("Erst ein Dashboard bauen", "Ein Fernseher zeigt deine eigenen Dashboards. Lege zuerst eines an.", `<a class="btn" href="/dashboards" data-go>Zu den Dashboards</a>`, "apps"));
    const by = (b, k) => list.find((s) => String(s.id) === b.getAttribute("data-s-" + k));
    const on = (k, fn) => qsa(`[data-s-${k}]`, el).forEach((b) => b.onclick = () => fn(by(b, k), b));
    on("add", () => edit(null));
    on("edit", edit);
    on("link", async (s, b) => {
      if (!await confirmDialog({ title: `Neuer Link für „${s.name}“?`, text: "Der bisherige Link gilt sofort nicht mehr. Auf dem Fernseher musst du den neuen eintragen.", button: "Neuer Link", tone: "", ic: "link" })) return;
      run(b, async () => { const r = await POST(`/api/screens/${enc(s.id)}/link`); draw(r.screens); linkDialog(r, s.name); });
    });
    on("del", async (s, b) => {
      if (await confirmDialog({ title: `„${s.name}“ löschen?`, text: "Der Link gilt sofort nicht mehr, der Fernseher zeigt dann keine Daten mehr. Die Dashboards bleiben." }))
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
  const pick = (name, items, chosen, none) => ({ type: "html", name, wide: true, html: `<span class="fl">${name === "folders" ? "Ordner" : "Kunden"}</span><div class="pick-list">${items.map(([v, l, s]) => `<label class="check"><input type="checkbox" data-pick="${name}" value="${esc(v)}" ${chosen.includes(v) ? "checked" : ""}><span class="ct"><span>${esc(l)}</span>${s ? `<small>${esc(s)}</small>` : ""}</span></label>`).join("") || `<span class="muted small">${none}</span>`}</div><span class="err" hidden></span>` });
  return formDialog({
    title: isNew ? "Neues Dashboard" : "Dashboard einstellen", ic: "desktop", button: isNew ? "Anlegen" : "Speichern",
    fields: [
      { name: "name", label: "Name", required: true, wide: true, value: b.name || "", placeholder: "z. B. Leitstand" },
      ...(isNew ? [{ name: "template", label: "Womit anfangen?", type: "radio", value: b.scope === "instances" ? "customer" : "overview", options: TEMPLATES }] : []),
      { name: "scope", label: "Welche Kunden?", type: "radio", value: b.scope || "all", options: [["all", "Alle Kunden", "Neue Kunden kommen von selbst dazu."], ["folders", "Kunden in Ordnern", "Mit allen Unterordnern."], ["instances", "Bestimmte Kunden", "Einer oder mehrere."]] },
      pick("folders", folders.map((f) => [f, f]), b.folders || [], "Noch keine Ordner. Du vergibst sie am Kunden."),
      pick("instances", list.map((x) => [x.id, x.name, x.group]), b.instances || [], "Noch keine Kunden."),
      { name: "anonymous", label: "Ohne Kundennamen (anonymisiert)", type: "checkbox", wide: true, value: !!b.anonymous, hint: "Statt der Namen steht „Kunde 1“, „Kunde 2“ … oder das Kürzel, das du am Kunden einträgst. Gerätenamen, Adressen und Meldungen fallen weg, es bleibt nur die Art, z. B. „Server 2 · Festplatte“." },
    ],
    submit: async (v, d) => {
      const picked = (n) => qsa(`[data-pick="${n}"]`, d).filter((x) => x.checked).map((x) => x.value);
      await submit({ name: v.name.trim(), scope: v.scope, folders: picked("folders"), instances: picked("instances"), anonymous: v.anonymous, ...(isNew ? { template: v.template } : {}) });
    },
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
  const d = openDialog(`<form method="dialog" novalidate><div class="dlg-head"><span class="dlg-ic">${icon(isNew ? "plus" : "pencil")}</span><div class="grow"><div class="dlg-title">${isNew ? "Kachel hinzufügen" : "Kachel bearbeiten"}</div></div></div>
    <div class="dlg-body"><div><div class="form-error" hidden></div>${isNew ? `<div class="kind-cards" role="radiogroup" aria-label="Art der Kachel">${Object.entries(KINDS).map(([k, x]) => `<label class="radio-card" title="${esc(x.d)}"><input type="radio" name="kind" value="${k}" ${k === cur.kind ? "checked" : ""}>${icon(x.ic)}<b>${esc(x.l)}</b></label>`).join("")}</div>` : ""}<p class="hint" data-k-desc></p><div data-opts></div></div>
      <div class="tile-pv"><span class="fl">Vorschau</span><div data-pv></div></div></div>
    <div class="dlg-foot"><span class="spacer"></span><button class="btn gray" type="button" data-cancel>Abbrechen</button><button class="btn" type="submit">${isNew ? "Hinzufügen" : "Speichern"}</button></div></form>`, "xwide tile-dlg");
  const form = qs("form", d), opts = qs("[data-opts]", d), pv = qs("[data-pv]", d);
  let my = 0, timer = 0;
  const preview = async () => {
    const no = ++my, tile = { ...cur, id: "preview" }, [w, h] = isNew ? KINDS[cur.kind].size : [t.w, t.h];
    pv.innerHTML = tileSection(tile);
    const sec = qs(".btile", pv);
    sec.style.height = Math.min(420, Math.max(110, h * GRID_ROW * Math.min(1, 420 / (w * 45)) + 40)) + "px";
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
  const mount = () => {
    const k = cur.kind, ms = MEASURES[k];
    qs("[data-k-desc]", d).textContent = KINDS[k].d + ".";
    opts.innerHTML = `<div class="form-grid">${[
      ms && { name: "measure", label: "Was anzeigen?", type: "select", value: cur.measure, wide: true, options: Object.entries(ms) },
      k === "text" && { name: "text", label: "Text", type: "textarea", rows: 3, wide: true, value: cur.text },
      hasRange(cur) && { name: "range", label: "Zeitraum", type: "select", value: cur.range, options: Object.entries(RANGE_L) },
      SORTS[k] && { name: "sort", label: "Reihenfolge", type: "select", value: cur.sort, options: SORTS[k] },
      hasSize(cur) && { name: "size", label: "Schriftgröße", type: "select", value: cur.size, options: SIZES },
      k === "text" && { name: "align", label: "Ausrichtung", type: "select", value: cur.align, options: [["left", "Links"], ["center", "Mitte"], ["right", "Rechts"]] },
      hasLimit(cur) && { name: "limit", label: "Höchstens anzeigen", type: "number", min: 1, max: 100, value: cur.limit },
      { name: "title", label: "Überschrift", value: cur.title, wide: true, placeholder: bareTile({ ...cur, title: "" }) ? "ohne" : tileTitle({ ...cur, title: "" }) },
      SHOWS[k] && { type: "html", name: "show", wide: true, html: `<span class="fl">Anzeigen</span><div class="t-shows">${SHOWS[k].map(([s, l]) => `<label class="check"><input type="checkbox" name="show_${s}" ${cur.show.includes(s) ? "checked" : ""}><span>${esc(l)}</span></label>`).join("")}</div><span class="err" hidden></span>` },
    ].filter(Boolean).map(field).join("")}</div>`;
    preview();
  };
  opts.addEventListener("input", (e) => {
    const m = cur.measure;
    read();
    if (e.target.name === "measure" && m !== cur.measure) { mount(); qs('[name="measure"]', opts).focus(); return; } // other fields
    clearTimeout(timer); timer = setTimeout(preview, 250);
  });
  qsa('[name="kind"]', d).forEach((x) => x.onchange = () => { cur = { ...fresh(x.value), title: cur.title }; mount(); });
  const clock = setInterval(() => { if (cur.kind === "clock") tickClock(pv, cur); }, 1000);
  d.addEventListener("close", () => clearInterval(clock));
  qs("[data-cancel]", d).onclick = () => d.close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    read();
    const btn = qs('button[type="submit"]', d);
    btn.disabled = true;
    try { showErrors(d, null); await submit(cur); d.close(); }
    catch (err) { showErrors(d, err); }
    finally { btn.disabled = false; }
  };
  mount();
}

// ---------- the dashboards ----------
let boardEdit = ""; // id of the dashboard in edit mode
PAGES["/dashboards"] = async (el, token) => {
  const intro = "Übersichten aus Kacheln für den Bildschirm und den Fernseher: für alle Kunden, einen Ordner oder einen einzelnen Kunden, mit Namen oder anonymisiert.";
  const wanted = decodeURIComponent(location.pathname.split("/")[2] || "");
  const [bl, il] = await Promise.all([GET("/api/dashboards"), GET("/api/instances")]);
  if (token !== pageToken) return;
  const boards = bl.dashboards || [], rows = il.instances || [], names = boardNames(rows);
  let b = boards.find((x) => x.id === wanted) || boards.find((x) => x.id === lsGet("pk95zen-board")) || boards[0];
  if (!b) {
    if (wanted) history.replaceState({}, "", "/dashboards");
    el.innerHTML = pageHead("Dashboards", intro) + empty("Noch kein Dashboard", "Fang mit einer Vorlage an, zum Beispiel dem Leitstand mit allen Kunden, und passe sie an.", `<button class="btn" type="button" data-b-new data-op>${icon("plus")} Neues Dashboard</button>`, "desktop");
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
    const ib = (act, ic, l, red) => `<button class="ib sm-ib${red ? " red" : ""}" type="button" data-act="${act}" title="${l}" aria-label="${esc(`${tileTitle(t)}: ${l}`)}">${icon(ic)}</button>`;
    return `<div class="tile-tools">${ib("move", "move", "Verschieben: ziehen oder Pfeiltasten, mit Umschalt die Größe")}${ib("copy", "copy", "Duplizieren")}${ib("edit", "pencil", "Bearbeiten")}${ib("del", "trash", "Entfernen", true)}</div><span class="tile-size" data-size title="Größe ändern"></span>`;
  };
  const draw = () => {
    const edit = boardEdit === b.id, list = boards.map((x) => (x.id === b.id ? b : x));
    setTitle(b.name);
    el.innerHTML = pageHead("Dashboards", intro, edit
      ? `<button class="btn gray" type="button" data-b-tile data-op>${icon("plus")} Kachel hinzufügen</button><button class="btn" type="button" data-b-edit data-op>${icon("check")} Fertig</button>`
      : `<a class="btn gray" href="/tv/${enc(b.id)}">${icon("enlarge")} Vollbild</a><a class="btn gray" href="/screens" data-go data-adm>${icon("desktop")} Fernseher</a><button class="btn gray" type="button" data-b-edit data-op>${icon("pencil")} Bearbeiten</button><button class="btn" type="button" data-b-new data-op>${icon("plus")} Neues Dashboard</button>`) +
      `<nav class="tabs" aria-label="Dashboards" role="tablist">${list.map((x) => `<button type="button" role="tab" data-b="${esc(x.id)}" aria-selected="${x.id === b.id}" tabindex="${x.id === b.id ? 0 : -1}">${esc(x.name)}</button>`).join("")}</nav>` +
      `<div class="board-bar"><span class="muted small">${esc(boardScopeText(b, names))}</span>${edit ? `<span class="muted small" data-b-hint></span><span class="spacer"></span><button class="btn gray sm" type="button" data-b-gaps>${icon("reduce")} Lücken schließen</button><button class="btn gray sm" type="button" data-b-set>${icon("cog")} Kunden und Name</button><button class="btn gray sm" type="button" data-b-copy>${icon("copy")} Duplizieren</button><button class="btn gray sm" type="button" data-b-del>${icon("trash")} Löschen</button>` : ""}</div>` +
      (b.tiles.length ? `<div class="board-wrap"><div class="board${edit ? " edit" : ""}">${b.tiles.slice().sort(byPlace).map((t) => tileSection(t, edit ? tools(t) : "")).join("")}</div></div>`
        : empty("Dieses Dashboard ist leer", "Füge die erste Kachel hinzu: Kundenfelder, offene Probleme, eine Zahl oder die Uhrzeit.", `<button class="btn" type="button" data-b-tile data-op>${icon("plus")} Kachel hinzufügen</button>`, "desktop"));
    lay = b.tiles.map(place);
    applyLayout();
    if (watch) watch.disconnect();
    const wrap = qs(".board-wrap", el);
    if (wrap) {
      let w = wrap.clientWidth;
      watch = new ResizeObserver(() => { if (token !== pageToken) { watch.disconnect(); return; } if (Math.abs(wrap.clientWidth - w) < 2) return; w = wrap.clientWidth; applyLayout(); drawTiles(); });
      watch.observe(wrap);
    }
    const on = (s, fn) => qsa(s, el).forEach((x) => x.onclick = () => fn(x));
    on("[data-b-gaps]", () => { lay = closeGaps(lay); applyLayout(); saveLayout(); });
    on("[data-b]", (x) => { if (x.dataset.b !== b.id) go("/dashboards/" + enc(x.dataset.b)); });
    qs(".tabs", el).onkeydown = (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key], tabs = qsa("[data-b]", el), i = tabs.indexOf(document.activeElement);
      if (d && i >= 0) { e.preventDefault(); tabs[(i + d + tabs.length) % tabs.length].focus(); }
    };
    on("[data-b-new]", () => newBoard());
    on("[data-b-edit]", async () => { flushLayout(); await chain; if (token !== pageToken) return; boardEdit = edit ? "" : b.id; draw(); drawTiles(); qs("[data-b-edit]", el).focus(); });
    on("[data-b-tile]", () => { if (boardEdit !== b.id) { boardEdit = b.id; draw(); drawTiles(); } editTile(null); });
    on("[data-b-set]", () => boardForm(b, rows, (v) => change((nb) => ({ ...nb, ...v }))));
    on("[data-b-copy]", (x) => run(x, async () => { const n = await POST("/api/dashboards", { ...b, id: "", name: `${b.name} (Kopie)`.slice(0, 80) }); boardEdit = n.id; go("/dashboards/" + enc(n.id)); }, "Dashboard dupliziert."));
    on("[data-b-del]", async (x) => {
      if (!await confirmDialog({ title: "Dashboard löschen?", text: `„${esc(b.name)}“ wird gelöscht, auch von den Fernsehern, die es zeigen.` })) return;
      run(x, async () => { await DEL(url); go("/dashboards"); }, "Dashboard gelöscht.");
    });
    if (edit) bindEdit();
  };
  // applyLayout puts the tiles where lay says; on a narrow page they follow each other
  const isFree = () => { const g = qs(".board", el); return !!g && g.classList.contains("free"); };
  const applyLayout = () => {
    const g = qs(".board", el);
    if (!g) return;
    g.classList.toggle("free", g.clientWidth >= GRID_MIN);
    lay.forEach((t) => { const s = section(t.id); if (s) { s.style.gridArea = `${t.y + 1} / ${t.x + 1} / span ${t.h} / span ${t.w}`; s.style.order = t.y * GRID + t.x; s.style.setProperty("--th", t.h * GRID_ROW + "px"); } });
    const hint = qs("[data-b-hint]", el);
    if (hint) hint.textContent = isFree() ? "· Kacheln ziehen, an der Ecke unten rechts die Größe ändern. Wird sofort gespeichert." : "· Zum Verschieben ist das Fenster zu schmal.";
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
    const grid = qs(".board", el);
    if (!grid) return;
    grid.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) { if (e.target.closest("a")) { e.preventDefault(); e.stopPropagation(); } return; }
      const id = btn.closest("[data-tile]").dataset.tile, act = btn.dataset.act, t = b.tiles.find((x) => x.id === id);
      if (act === "edit") editTile(t);
      if (act === "del" && await confirmDialog({ title: "Kachel entfernen?", text: `„${esc(tileTitle(t))}“ wird aus diesem Dashboard entfernt.`, button: "Entfernen" })) change((nb) => ({ ...nb, tiles: nb.tiles.filter((x) => x.id !== id) })).catch(back);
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
          sec.classList.add("drag"); grid.classList.add(size ? "sizing" : "moving");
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
        sec.classList.remove("drag"); grid.classList.remove("moving", "sizing");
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
    b.tiles.forEach((t) => { const s = t.kind === "clock" && section(t.id); if (s && qs(".tv-clock", s)) tickClock(s, t); });
    setTimeout(tick, 1000 - (Date.now() % 1000));
  };
  tick();
  await refresh();
  every(60000, token, refresh);
};

// ---------- central thresholds ----------
// Labels and units of the metrics of PK95 Monitoring (METRIC_LABELS in its web/app.js).
const METRIC_LABELS = {
  __proto__: null, // looked up by names from the containers: "constructor" is none of ours
  "cpu.usage": ["CPU-Auslastung", "%"],
  "cpu.load1": ["Systemlast (1 Min.)", ""],
  "mem.usage": ["Arbeitsspeicher", "%"],
  "mem.used": ["Arbeitsspeicher belegt", "B"],
  "mem.total": ["Arbeitsspeicher gesamt", "B"],
  "swap.usage": ["Auslagerung", "%"],
  "disk.usage": ["Festplattenbelegung", "%"],
  "disk.used": ["Festplatte belegt", "B"],
  "disk.total": ["Festplatte gesamt", "B"],
  "disk.temp": ["Plattentemperatur", "°C"],
  "disk.wearout": ["Verschleiß", "%"],
  "disk.spare": ["Reserve (NVMe)", "%"],
  "disk.reallocated": ["Neu zugewiesene Sektoren", ""],
  "disk.pending": ["Ausstehende Sektoren", ""],
  "disk.uncorrectable": ["Nicht korrigierbare Fehler", ""],
  "disk.media_errors": ["Medienfehler (NVMe)", ""],
  "disk.crc_errors": ["CRC-Fehler (Kabel)", ""],
  "zfs.usage": ["ZFS-Belegung", "%"],
  "zfs.frag": ["ZFS-Fragmentierung", "%"],
  "zfs.errors": ["ZFS-Fehler (Lesen, Schreiben, Prüfsumme)", ""],
  "zfs.scrub_age": ["Letzter Scrub (Tage)", "d"],
  "cpu.iowait": ["IO-Wartezeit", "%"],
  "repl.age": ["Letzte Replikation vor", "min"],
  "net.rx": ["Netzwerk empfangen", "B/s"],
  "net.tx": ["Netzwerk gesendet", "B/s"],
  "uptime": ["Laufzeit", "s"],
  "procs": ["Prozesse", ""],
  "services.failed": ["Ausgefallene Dienste", ""],
  "updates.pending": ["Ausstehende Updates", ""],
  "domain.days": ["Domain registriert (Tage)", "d"],
  "updates.age": ["Letzte Update-Installation", "d"],
  "updates.failed": ["Fehlgeschlagene Updates", ""],
  "backup.age": ["Alter der letzten Sicherung", "h"],
  "backup.size": ["Größe der letzten Sicherung", "B"],
  "job.age": ["Letzter Lauf vor", "h"],
  "group.age": ["Alter der neuesten Sicherung (PBS)", "h"],
  "checkpoint.age": ["Ältester Prüfpunkt", "d"],
  "snapshot.age": ["Ältester Snapshot", "d"],
  "docker.restarts": ["Container-Neustarts (letzte Stunde)", ""],
  "updates.security": ["Sicherheitsupdates", ""],
  "eventlog.errors": ["Fehler im Ereignisprotokoll (24 Std.)", ""],
  "events.count": ["Ereignisse", ""],
  "guest.cpu": ["Gast-CPU", "%"],
  "guest.mem": ["Gast-Arbeitsspeicher", "%"],
  "guest.mem_used": ["Gast-Arbeitsspeicher belegt", "B"],
  "guest.netin": ["Gast-Netzwerk empfangen", "B/s"],
  "guest.netout": ["Gast-Netzwerk gesendet", "B/s"],
  "guest.diskread": ["Gast-Datenträger lesen", "B/s"],
  "guest.diskwrite": ["Gast-Datenträger schreiben", "B/s"],
  "storage.usage": ["Speicherbelegung", "%"],
  "storage.used": ["Speicher belegt", "B"],
  "storage.total": ["Speicher gesamt", "B"],
  "ping.rtt": ["Ping-Laufzeit", "ms"],
  "ping.loss": ["Paketverlust", "%"],
  "http.time": ["Antwortzeit", "ms"],
  "http.status": ["HTTP-Status", ""],
  "cert.days": ["Zertifikat gültig (Tage)", "d"],
  "tcp.time": ["TCP-Verbindungszeit", "ms"],
  "dns.time": ["DNS-Antwortzeit", "ms"],
  "if.rx": ["Port empfangen", "B/s"],
  "if.tx": ["Port gesendet", "B/s"],
  "if.errors": ["Port-Fehler", "1/s"],
  "ups.battery": ["Akku", "%"],
  "ups.runtime": ["Restlaufzeit", "min"],
  "ups.load": ["USV-Last", "%"],
  "ups.input": ["Eingangsspannung", "V"],
  "ups.output": ["Ausgangsspannung", "V"],
  "ups.power": ["USV-Leistung", "W"],
  "ups.battery_voltage": ["Akkuspannung", "V"],
  "poe.power": ["PoE-Verbrauch", "W"],
  "poe.budget": ["PoE-Budget", "W"],
  "poe.usage": ["PoE-Auslastung", "%"],
  "poe.port": ["PoE-Leistung", "W"],
  "fan.rpm": ["Lüfter", "rpm"],
  "temp": ["Temperatur", "°C"],
  "power.watts": ["Leistungsaufnahme", "W"],
  "forecast.days": ["Voll in", "d"],
  "ad.repl_age": ["Letzte AD-Replikation vor", "h"],
  "ad.time_offset": ["Zeitabweichung zum PDC", "s"],
  "av.signature_age": ["Virensignaturen alt", "d"],
  "m365.sync_age": ["Letzte Entra-Connect-Synchronisierung vor", "h"],
  "m365.cred_days": ["Restlaufzeit App-Geheimnis", "d"],
  "m365.sub_days": ["Restlaufzeit Abonnement", "d"],
  "m365.lic_free": ["Freie Lizenzen", ""],
  "license.days": ["Restlaufzeit Lizenz", "d"],
  "gw.latency": ["Gateway-Latenz", "ms"],
  "conntrack.usage": ["Verbindungstabelle belegt", "%"],
  "conntrack.count": ["Verbindungen", ""],
  "gw.loss": ["Gateway-Paketverlust", "%"],
  "unifi.clients": ["WLAN-Clients", ""],
  "unifi.latency": ["Internet-Latenz", "ms"],
  "unifi.storage_usage": ["Aufnahmespeicher belegt", "%"],
  "mssql.data_size": ["Datenbankgröße", "B"],
  "mssql.log_size": ["Größe des Transaktionslogs", "B"],
  "mssql.log_usage": ["Transaktionslog belegt", "%"],
  "mssql.log_backup_age": ["Letzte Protokollsicherung vor", "h"],
  "mssql.express_usage": ["Express-Grenze (10 GB) belegt", "%"],
  "printer.toner": ["Toner", "%"],
  "printer.pages": ["Gedruckte Seiten", ""],
  "custom": ["Eigener Wert", ""],
};
const metricLabel = (n) => (METRIC_LABELS[n] || [n])[0];
const metricUnitOf = (n) => (METRIC_LABELS[n] || [])[1] || "";
function splitMetric(s) { const i = String(s || "").indexOf(":"); return i < 0 ? [s || "", ""] : [s.slice(0, i), s.slice(i + 1)]; }
const fmtLimit = (v, u) => `${Number(v).toLocaleString("de-DE", { maximumFractionDigits: 2 })}${u ? NNBSP + ({ d: Number(v) === 1 ? "Tag" : "Tage", h: "Std.", min: "Min.", rpm: "U/min" }[u] || u) : ""}`;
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
function thresholdEditor(box, rows, fallback, none, save) {
  let list = rows || [];
  const dash = `<span class="muted">–</span>`;
  const limit = (t, k) => (t.disabled || !isNum(t[k]) ? dash : `${t.below ? "≤" : "≥"} ${esc(fmtLimit(t[k], metricUnitOf(splitMetric(t.metric)[0])))}`);
  const store = async (next) => { list = await save(next); draw(); };
  const dialog = (i) => {
    const add = i === undefined, used = new Set(list.map((t) => t.metric));
    const names = Object.keys(METRIC_LABELS).filter((n) => n !== "custom").sort((a, b) => metricLabel(a).localeCompare(metricLabel(b), "de"));
    const first = ["disk.usage", "mem.usage", "cpu.usage", "cert.days"].find((n) => !used.has(n)) || "disk.usage";
    const t = add ? { metric: first, below: !!(fallback(first)[0] || {}).below } : list[i], [n, inst] = splitMetric(t.metric), idx = add ? list.length : i;
    // "1.500,5" and "1500.5" both mean the same number
    const num = (v) => { v = String(v ?? "").trim(); if (v.includes(",")) v = v.replace(/\./g, "").replace(",", "."); return v === "" ? undefined : Number(v); };
    formDialog({
      title: add ? "Schwellwert hinzufügen" : "Schwellwert bearbeiten", ic: add ? "plus" : "pencil", button: add ? "Hinzufügen" : "Speichern",
      fields: [
        { name: "metric", label: "Messwert", type: "select", value: n, wide: true, options: (names.includes(n) ? names : [n, ...names]).map((x) => [x, `${metricLabel(x)} (${x})`]) },
        { name: "warn", label: "Warnung ab", value: isNum(t.warn) ? String(t.warn).replace(".", ",") : "" },
        { name: "crit", label: "Kritisch ab", value: isNum(t.crit) ? String(t.crit).replace(".", ",") : "" },
        { name: "count", label: "Anzahl", type: "number", min: 1, max: 100, value: t.count > 1 ? t.count : "", placeholder: "1", hint: "So viele Werte in Folge, bevor der Zustand wechselt." },
        { name: "instance", label: "Nur für", value: inst, mono: true, placeholder: "alle", hint: "Eine bestimmte Platte, ein Dienst …, z. B. C: oder /var." },
        { name: "below", label: "Schlecht, wenn der Wert kleiner ist", type: "checkbox", value: t.below, hint: "Z. B. Akkuladung oder Resttage eines Zertifikats." },
        { name: "disabled", label: "Diesen Messwert nicht bewerten", type: "checkbox", value: t.disabled },
      ],
      extra: `<p class="hint" data-th-def></p>`,
      onMount: (d) => {
        const hint = (change) => {
          const m = qs('[name="metric"]', d).value, [f, src] = fallback(m), u = metricUnitOf(m);
          qs("[data-th-def]", d).textContent = f ? `Ohne diesen Eintrag gilt (${src}): ${thrText(f)}` : "Ohne diesen Eintrag gibt es für den Messwert keine Grenze.";
          ["warn", "crit"].forEach((k) => { qs(`[data-field="${k}"] .fl`, d).textContent = `${k === "warn" ? "Warnung" : "Kritisch"} ab${u ? ` (${{ d: "Tage", h: "Std.", min: "Min.", rpm: "U/min" }[u] || u})` : ""}`; });
          if (change) qs('[name="below"]', d).checked = !!(f && f.below);
        };
        qs('[name="metric"]', d).onchange = () => hint(true);
        hint(false);
      },
      submit: async (v) => {
        const nt = { metric: v.metric + (v.instance.trim() ? ":" + v.instance.trim() : "") }, w = num(v.warn), c = num(v.crit), bad = {};
        if (w !== undefined && !isFinite(w)) bad.warn = "Zahl angeben.";
        if (c !== undefined && !isFinite(c)) bad.crit = "Zahl angeben.";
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
    box.innerHTML = (list.length ? `<div class="table-wrap"><table class="resp"><thead><tr><th>Messwert</th><th>Nur für</th><th>Warnung</th><th>Kritisch</th><th>Anzahl</th><th><span class="sr-only">Aktionen</span></th></tr></thead><tbody>${list.map((t, i) => {
      const [n, inst] = splitMetric(t.metric), [f, src] = fallback(t.metric);
      return `<tr><td data-l="Messwert"><b>${esc(metricLabel(n))}</b>${t.disabled ? ` ${pill("Aus")}` : ""}<div class="t-sub">${f ? `sonst (${esc(src)}): ${esc(thrText(f))}` : "sonst keine Grenze"}</div></td>
        <td data-l="Nur für">${inst ? `<span class="mono">${esc(inst)}</span>` : '<span class="muted">alle</span>'}</td><td data-l="Warnung" class="nowrap">${limit(t, "warn")}</td><td data-l="Kritisch" class="nowrap">${limit(t, "crit")}</td>
        <td data-l="Anzahl">${t.count > 1 && !t.disabled ? `${int(t.count)} Werte` : dash}</td>
        <td class="act nowrap"><button class="ib" type="button" data-adm data-t-edit="${i}" title="Bearbeiten" aria-label="${esc(metricLabel(n))} bearbeiten">${icon("pencil")}</button> <button class="ib red" type="button" data-adm data-t-del="${i}" title="Entfernen" aria-label="${esc(metricLabel(n))} entfernen">${icon("trash")}</button></td></tr>`;
    }).join("")}</tbody></table></div>` : `<p class="muted small">${esc(none)}</p>`) + `<div class="flex mt"><button class="btn gray sm" type="button" data-t-add data-adm>${icon("plus")} Schwellwert hinzufügen</button></div>`;
    qs("[data-t-add]", box).onclick = () => dialog();
    qsa("[data-t-edit]", box).forEach((x) => x.onclick = () => dialog(+x.dataset.tEdit));
    qsa("[data-t-del]", box).forEach((x) => x.onclick = async () => {
      const i = +x.dataset.tDel, [f] = fallback(list[i].metric);
      if (await confirmDialog({ title: `Schwellwert „${metricLabel(splitMetric(list[i].metric)[0])}“ entfernen?`, button: "Entfernen", text: f ? `Danach gilt: ${esc(thrText(f))}.` : "Danach gibt es für diesen Messwert keine Grenze der Zentrale." })) run(x, () => store(list.filter((_, j) => j !== i)), "Schwellwert entfernt.");
    });
  };
  draw();
}

// what became of the central thresholds at a customer (core.PolicyStatus)
const POLICY = {
  active: ["Aktiv", "green", "Der Container verwendet sie."], pending: ["Wird übertragen", "blue", "Der Container bekommt sie mit seiner nächsten Meldung."],
  waiting: ["Wartet auf Daten", "blue", "Der Container hat sich noch nie gemeldet."], old: ["Update nötig", "amber", "Diese Version von PK95 Monitoring kennt zentrale Schwellwerte noch nicht."],
  refused: ["Im Container aus", "amber", "Dort ist „Schwellwerte der Zentrale übernehmen“ abgeschaltet."], pull: ["Nur mit Push", "amber", "Bei Abruf kann die Zentrale nichts an den Container übergeben. Stelle auf Push um."],
  off: ["Ausgenommen", "", "Dieser Kunde bekommt keine Schwellwerte der Zentrale."], none: ["Keine", "", "Es sind keine zentralen Schwellwerte eingetragen."],
};
const policyPill = (p) => { const [l, t, h] = POLICY[p.state] || POLICY.none; return `<span title="${esc(h)}">${pill(l, t, true)}</span>`; };
const localNote = (p) => ((p.local || []).length ? `Im Container überschrieben: ${p.local.map((m) => metricLabel(splitMetric(m)[0])).join(", ")}` : "");
const builtIn = (defs) => (m) => [findThr(defs, m), "Standard"];

PAGES["/thresholds"] = async (el, token) => {
  const r = await GET("/api/thresholds");
  if (token !== pageToken) return;
  const defs = r.defaults || [];
  el.innerHTML = pageHead("Schwellwerte", "Einmal festlegen, bei allen Kunden gültig. Die Zentrale übergibt sie jedem Container mit seiner nächsten Meldung.") +
    `<div class="panel"><div class="panel-head"><div class="panel-title">Für alle Kunden</div></div>
      <p class="panel-intro">Es gilt der erste Treffer: eigene Schwellwerte im Container (Gerät, Profil, alle Geräte) → Abweichung für den Kunden → diese Liste → eingebauter Standard.</p><div data-th></div>
      <details class="howto mt"><summary>Eingebaute Standardwerte</summary><div class="table-wrap"><table class="resp"><thead><tr><th>Messwert</th><th>Grenzen</th></tr></thead><tbody>${defs.map((t) => `<tr><td data-l="Messwert">${esc(metricLabel(splitMetric(t.metric)[0]))} <span class="muted mono small">${esc(t.metric)}</span></td><td data-l="Grenzen" class="small">${esc(thrText(t))}</td></tr>`).join("")}</tbody></table></div></details></div>
    <div class="panel flush"><div class="panel-head"><div class="panel-title">Stand bei den Kunden</div></div><div data-pol></div></div>`;
  const drawCustomers = (rows) => {
    qs("[data-pol]", el).innerHTML = rows.length ? `<div class="table-wrap"><table class="resp"><thead><tr><th>Kunde</th><th>Zustand</th><th>Schwellwerte</th><th>Abweichungen</th><th>Hinweis</th></tr></thead><tbody>${rows.slice().sort(byName).map((x) => `<tr class="row-link" data-href="${instHref(x.id, "thresholds")}">
        <td data-l="Kunde"><a class="t-main" href="${instHref(x.id, "thresholds")}" data-go>${esc(x.name)}</a></td><td data-l="Zustand">${policyPill(x.thresholds)}</td><td data-l="Schwellwerte">${int(x.thresholds.count) || '<span class="muted">–</span>'}</td>
        <td data-l="Abweichungen">${int(x.thresholds.own) || '<span class="muted">–</span>'}</td><td data-l="Hinweis" class="small muted">${esc(localNote(x.thresholds) || (["old", "refused", "pull"].includes(x.thresholds.state) ? POLICY[x.thresholds.state][2] : ""))}</td></tr>`).join("")}</tbody></table></div>`
      : `<div class="rows"><div class="row muted">Noch keine Kunden.</div></div>`;
  };
  drawCustomers(r.instances || []);
  const load = async () => { const n = await GET("/api/thresholds"); if (token === pageToken) drawCustomers(n.instances || []); };
  thresholdEditor(qs("[data-th]", el), r.thresholds, builtIn(defs), "Noch keine. Es gelten die Werte der Container und der eingebaute Standard.", async (list) => { const s = await PUT("/api/settings", { thresholds: list }); load().catch(() => {}); return s.thresholds || []; });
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
  pane.innerHTML = `<div class="panel"><div class="panel-head"><div class="panel-title">Schwellwerte der Zentrale ${policyPill(p)}</div><div class="actions"><button class="btn gray sm" type="button" data-off data-adm>${inst.no_thresholds ? "Wieder übernehmen" : "Kunden ausnehmen"}</button></div></div>
      <p class="panel-intro" style="padding:0">${esc((POLICY[p.state] || POLICY.none)[2])} ${esc(localNote(p))}</p></div>
    ${inst.no_thresholds ? "" : `<div class="panel"><div class="panel-head"><div class="panel-title">Abweichend nur für diesen Kunden</div></div><div data-th></div></div>
    <div class="panel flush"><div class="panel-head"><div class="panel-title">Von „Für alle Kunden“ <span class="muted small">${rest.length}</span></div><a class="btn gray sm" href="/thresholds" data-go data-adm>Bearbeiten</a></div>
      ${rest.length ? `<div class="rows">${rest.map((t) => `<div class="row"><div class="grow"><b>${esc(metricLabel(splitMetric(t.metric)[0]))}</b>${splitMetric(t.metric)[1] ? ` <span class="mono small">${esc(splitMetric(t.metric)[1])}</span>` : ""}</div><span class="small">${esc(thrText(t))}</span></div>`).join("")}</div>` : `<div class="rows"><div class="row muted">Keine.</div></div>`}</div>`}`;
  qs("[data-off]", pane).onclick = (e) => run(e.currentTarget, async () => { await put(own, !inst.no_thresholds); await reload(); });
  if (!inst.no_thresholds) thresholdEditor(qs("[data-th]", pane), own, (m) => { const g = findThr(global, m); return g ? [g, "alle Kunden"] : builtIn(defs)(m); }, "Keine Abweichungen, es gilt die Liste für alle Kunden.", async (list) => { const s = await put(list, false); setTimeout(() => reload().catch(() => {}), 0); return s.thresholds; });
}
