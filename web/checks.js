"use strict";
// The services of a device: list, cards, tables, small charts, alerts and explanations, copied from PK95
// Monitoring (web/app.js) – keep in sync. Left out is everything that changes something: the monitoring
// of a customer cannot be reached from here. The pages are in device.js, the charts in charts.js.

// view: the customer and the device whose page is open; the copied code only knows devices.
const view = { inst: "", dev: "" };
let onResize = null; // set by pages with charts, see route()
const deviceHref = (inst, dev) => `/instances/${enc(inst)}/devices/${enc(dev)}`;
const deviceLink = (inst, dev, html, cls = "") => `<a class="${cls}" href="${esc(deviceHref(inst, dev))}" data-go>${html}</a>`;
// alertCheck: the check of an alert as a link to its page.
const alertCheck = (a) => (a.device_id && a.check_key ? `<a href="${esc(`${deviceHref(a.instance_id, a.device_id)}/checks/${enc(a.check_key).replace(/%3A/gi, ":")}`)}" data-go>${esc(a.check_name)}</a>` : esc(a.check_name));
const devAPI = (dev) => `/api/instances/${enc(view.inst)}/devices/${enc(dev)}`;

const SDOT = { __proto__: null, ok: "ok", info: "blue", warn: "warning", crit: "error", unknown: "", maintenance: "blue", disabled: "" };
const SRC_LABELS = { __proto__: null, agent: "Agent", snmp: "SNMP", net: "Netzwerk-Checks", nut: "NUT", redfish: "Redfish" };
const mUnit = (m) => m.u || metricUnitOf(m.n);
function mval(c, name, inst) {
  const m = (c.metrics || []).find((x) => x.n === name && (inst === undefined || (x.i || "") === inst));
  return m ? m.v : null;
}
const REACH_KEY = "reach";
const ackWhen = (a) => (a.ack_until ? `bis ${fmtTime(a.ack_until, true)}` : "bis es schlimmer wird");
const ackSummary = (a) => `Quittiert von ${a.acked_by} am ${fmtTime(a.acked_at, true)}, ${ackWhen(a)}${a.ack_note ? ` – Notiz: ${a.ack_note}` : ""}`;
const ackNoteHTML = (a) => (a && a.ack_note ? `<div class="ack-note">${icon("pencil", "sm")}<span>${esc(a.ack_note)}</span></div>` : "");
function localInput(ts) {
  const d = new Date(ts * 1000), p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function bindRowLinks(root) {
  qsa("[data-href]", root).forEach((row) => row.onclick = (e) => {
    if (e.target.closest("button, a, input, label, select, textarea, summary") || String(getSelection() || "")) return;
    if (e.metaKey || e.ctrlKey) { window.open(row.dataset.href, "_blank", "noopener"); return; }
    go(row.dataset.href);
  });
}

// ---------- check views ----------
const GROUP_ORDER = ["Status", "Cluster", "Knoten", "System", "Hochverfügbarkeit", "Gateways", "VPN", "Festplatten", "Speicher", "VMs", "Container", "VMs / Container", "Active Directory", "Microsoft 365", "Lizenzen", "App-Registrierungen", "SQL Server", "SQL-Datenbanken", "SQL-Agent-Aufträge", "UniFi", "UniFi-Geräte", "UniFi Protect", "Kameras", "Hyper-V", "Hyper-V Replikation", "Docker", "Virenschutz", "Netzteile", "Kühlung", "RAID", "Netzwerk", "Schnittstellen", "PoE", "USV", "Drucker", "Sensoren", "Platten", "Dienste", "Updates", "Sicherungen", "Replikation", "Zertifikate", "Eigene Werte", "Netzwerk-Checks"];
// tableKind: checks of large groups are table rows (Proxmox nodes, guests and storage, switch ports,
// toner); every other check is a card.
// FILL_METRICS: fill levels (percent) the core forecasts (forecast.days, see core/forecast.go).
const FILL_METRICS = ["disk.usage", "storage.usage", "zfs.usage"];
// fullIn: "voll in 23 Tagen" from the storage forecast of a check ("" without one).
// fmtAgeH formats hours as "12 Min.", "3 Std." or "2 Tagen".
const fmtAgeH = (h) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} Min.` : h < 48 ? `${Math.round(h)} Std.` : `${Math.round(h / 24)} Tagen`);
function fullIn(c) {
  const d = mval(c, "forecast.days");
  if (!isNum(d)) return "";
  const n = Math.round(d);
  return n < 1 ? "voll in weniger als einem Tag" : `voll in ${n} ${n === 1 ? "Tag" : "Tagen"}`;
}
function tableKind(key) {
  if (key.startsWith("pve:node:")) return "node";
  if (/^pve:(vm|ct):/.test(key) || key.startsWith("hv:vm:") || key.startsWith("docker:ct:")) return "guest";
  if (/^pve:(storage|zfs):/.test(key)) return "storage";
  if (key.startsWith("snmp:if:")) return "port";
  if (key.startsWith("snmp:toner:")) return "toner";
  return "";
}
const firstMetric = (c, pred) => (c.metrics || []).find(pred);
// An instance that already names the metric stands alone ("Magenta Toner", not "Toner Magenta Toner").
const instLabel = (n, i) => !i ? metricLabel(n) : i.toLowerCase().includes(metricLabel(n).toLowerCase()) ? i : metricLabel(n) + " " + i;
const sinceCell = (c) => (c.since ? `<span title="Zustand seit ${esc(fmtTime(c.since, true))}">${esc(fmtSince(c.since))}</span>` : "");
const pendingTag = (c) => (c.pending ? ` <span class="tag" title="Grenze überschritten – wird noch bestätigt">${esc(c.pending)}× auffällig</span>` : "");
const reasonText = (c) => c.reason || c.msg || "";
// isQuiet: checks that never alert – "Nur anzeigen" and new (found, not decided yet) ones.
const isQuiet = (c) => c.mode === "quiet" || c.mode === "new";
const isNew = (c) => c.mode === "new";
const quietWord = (c) => (isNew(c) ? "Neu" : "Nur Anzeige");
const MUTED_TITLE = { __proto__: null, warn: "Wäre Warnung", crit: "Wäre kritisch" };
// ckPill: state pill of a check; quiet checks show "Nur Anzeige" instead.
const ckPill = (c, dot = true) => (isNew(c) ? `<span class="pill blue" title="Neu gefunden – noch nicht übernommen, löst keinen Alarm aus">Neu</span>`
  : isQuiet(c) ? `<span class="pill" title="Nur Anzeige – dieser Check löst keinen Alarm aus">Nur Anzeige</span>`
  : c.absent && c.state === "ok" ? `<span class="pill" title="Wechseldatenträger nicht angesteckt – kein Alarm">Nicht angesteckt</span>`
  : c.acked ? `<span class="pill green" title="${esc((STATES[c.state] || STATES.unknown)[0])} – quittiert: zählt als OK, bis es schlimmer wird">${dot ? '<span class="d"></span>' : ""}Quittiert</span>` : statePill(c.state, dot));
// reasonHTML: the reason of a check; for a quiet check that would be warn/crit dimmed with a dot.
function reasonHTML(c, fallback = "") {
  const t = reasonText(c) || fallback;
  if (isQuiet(c) && MUTED_TITLE[c.muted]) return `<span class="ck-muted" title="${MUTED_TITLE[c.muted]}"><span class="sdot ${SDOT[c.muted]}" aria-hidden="true"></span><span>${esc(t || MUTED_TITLE[c.muted])}</span><span class="sr-only"> (${MUTED_TITLE[c.muted]})</span></span>`;
  return esc(t);
}
// modeBtn: checks are set up in the customer's monitoring, not here.
const modeBtn = () => "";

// cardTone: colour of a check card, its left bar and its sparkline.
const cardTone = (c) => (isQuiet(c) || (c.absent && c.state === "ok") ? "quiet" : c.acked ? "ok" : ["ok", "info", "warn", "crit"].includes(c.state) ? c.state : "unknown");

// checkPath is the URL of the check page; ":" stays readable, "/" is encoded.
// The checks of an attached device belong to the page of its parent: "@<device id>|<key>", see ckUid.
const checkPath = (devId, key) => `${deviceHref(view.inst, view.dev)}/checks/${enc(devId === view.dev ? key : `@${devId}|${key}`).replace(/%3A/gi, ":")}`;
// A device page lists the checks of its attached devices (an agent on a Proxmox host) as its own;
// they carry dev = the attached device's id, so links, rules and alerts stay that device's.
// ckDev is the device of a check shown on devId's page, ckUid tells the checks apart (own ones
// by key, attached ones as "@<device id>|<key>"), parseUid splits it again.
const ckDev = (devId, c) => c.dev || devId;
const ckUid = (c) => (c.dev ? `@${c.dev}|${c.key}` : c.key);
const alertUid = (a, own) => (a.device_id === own ? a.check_key : `@${a.device_id}|${a.check_key}`);
function parseUid(u, own) {
  const i = u.indexOf("|");
  return u.startsWith("@") && i > 0 ? { dev: u.slice(1, i), key: u.slice(i + 1) } : { dev: own, key: u };
}
// ckLink: the real link in the first cell of a check row (the whole row opens the page on click, too).
const ckLink = (devId, c, html) => `<a class="row-main" href="${checkPath(ckDev(devId, c), c.key)}" data-go data-fk="r:${esc(ckUid(c))}">${html}</a>`;
const rowLink = (devId, c) => `data-href="${checkPath(ckDev(devId, c), c.key)}"`;
const instOf = (c, n) => { const m = (c.metrics || []).find((x) => x.n === n); return m ? m.i || "" : undefined; };

// tableOf renders a check table; the last column holds the mode button of each row.
// Heads starting with "#" are numeric columns, with "~" the sparkline column.
function tableOf(head, rows) {
  const th = (h) => h.startsWith("#") ? `<th class="num">${esc(h.slice(1))}</th>` : h.startsWith("~") ? `<th class="spark-h">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`;
  return `<div class="table-wrap"><table class="resp ck-table"><thead><tr>${head.map(th).join("")}<th><span class="sr-only">Überwachung</span></th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}
const actTd = (c) => `<td class="act ck-act">${modeBtn(c)}</td>`;

// ---------- sparklines (one request per device and minute) ----------
const sparkCache = new Map(); // device id → {at, missing, byKey: Map(check key → [series])}
const sparkLoading = new Map(); // device id → pending request
// loadSparks fetches the sparklines of the devices whose data are older than a minute; an older
// server without the endpoint (404) is asked again after 10 minutes, the cards render without.
// Returns true when something was requested.
async function loadSparks(ids) {
  const now = Date.now();
  const todo = [...new Set(ids)].filter((id) => {
    const c = sparkCache.get(id);
    return !sparkLoading.has(id) && (!c || now - c.at > (c.missing ? 600000 : 55000));
  });
  await Promise.all(todo.map((id) => {
    const inst = view.inst;
    const p = (async () => {
      try {
        const r = await GET(`${devAPI(id)}/sparks`);
        if (inst !== view.inst) return; // another customer by now
        const byKey = new Map();
        for (const s of r.series || []) {
          const k = s.check_key || "";
          if (!byKey.has(k)) byKey.set(k, []);
          byKey.get(k).push(s);
        }
        sparkCache.set(id, { at: Date.now(), byKey });
      } catch (e) {
        if (e.status === 404 && inst === view.inst) sparkCache.set(id, { at: Date.now(), missing: true, byKey: new Map() });
      }
    })().finally(() => sparkLoading.delete(id));
    sparkLoading.set(id, p);
    return p;
  }));
  return todo.length > 0;
}
// sparkSVG draws bucket values (oldest first, null = gap) as area and line; b is drawn as a
// dashed second line on the same scale (sent next to received).
function sparkSVG(a, b, unit) {
  const all = [...a, ...(b || [])].filter(isNum).map(Number);
  if (!all.length) return "";
  let lo = Math.min(...all), hi = Math.max(...all);
  if (unit === "%") { lo = Math.min(0, lo); hi = Math.max(100, hi); }
  else if (["°C", "V", "d", "min", "rpm"].includes(unit)) { const pad = Math.max((hi - lo) * 0.25, Math.abs(hi) * 0.02, 0.5); lo -= pad; hi += pad; }
  else { lo = Math.min(0, lo); hi = hi > lo ? hi + (hi - lo) * 0.12 : lo + 1; }
  if (!(hi > lo)) hi = lo + 1;
  const W = 100, H = 30, n = Math.max(a.length, b ? b.length : 0);
  const X = (i) => (n > 1 ? (i * W) / (n - 1) : W / 2);
  const Y = (v) => H - 1 - ((v - lo) / (hi - lo)) * (H - 2);
  const f = (x) => x.toFixed(2);
  const segs = (vals) => {
    const out = [];
    let cur = [];
    vals.forEach((v, i) => { if (!isNum(v)) { if (cur.length) out.push(cur); cur = []; } else cur.push([X(i), Y(Number(v))]); });
    if (cur.length) out.push(cur);
    return out;
  };
  // a single point between gaps becomes a short dash so it stays visible
  const line = (g) => (g.length === 1 ? `M${f(Math.max(0, g[0][0] - 1))} ${f(g[0][1])}H${f(Math.min(W, g[0][0] + 1))}` : "M" + g.map(([x, y]) => `${f(x)} ${f(y)}`).join("L"));
  let s = `<svg class="spk-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true" focusable="false">`;
  for (const g of segs(a)) if (g.length > 1) s += `<path class="spk-a" d="${line(g)}L${f(g[g.length - 1][0])} ${H}L${f(g[0][0])} ${H}Z"/>`;
  if (b) for (const g of segs(b)) s += `<path class="spk-l2" d="${line(g)}"/>`;
  for (const g of segs(a)) s += `<path class="spk-l" d="${line(g)}"/>`;
  return s + "</svg>";
}
// sparkInner draws the sparkline of a check from the cache: names[0] (instance inst when given) and
// optionally names[1] as second line. Empty when there are no data (yet).
function sparkInner(devId, key, names, inst) {
  const c = sparkCache.get(devId);
  const list = (c && c.byKey.get(key)) || [];
  const pick = (n) => list.find((s) => s.name === n && (inst === undefined || (s.instance || "") === inst)) || list.find((s) => s.name === n);
  const a = pick(names[0]);
  if (!a) return "";
  const b = names[1] ? pick(names[1]) : null;
  return sparkSVG(a.values || [], b ? b.values || [] : null, a.unit || metricUnitOf(a.name));
}
// sparkBox reserves the space of a sparkline (no layout shift when the data arrive later) and
// fills it from the cache; fillSparks refills every box after a request.
function sparkBox(devId, key, sp, tone, cls) {
  return `<div class="${cls} spk t-${tone}" data-sdev="${esc(devId)}" data-skey="${esc(key)}" data-sn="${esc(sp.names.join(","))}"${sp.inst !== undefined ? ` data-si="${esc(sp.inst)}"` : ""}>${sparkInner(devId, key, sp.names, sp.inst)}</div>`;
}
function fillSparks(root) {
  qsa("[data-skey]", root).forEach((el) => { el.innerHTML = sparkInner(el.dataset.sdev, el.dataset.skey, el.dataset.sn.split(","), el.dataset.si); });
}

// ---------- check cards ----------
const SPARK_SKIP = new Set(["uptime", "procs", "printer.pages", "http.status", "mem.used", "mem.total", "disk.used", "disk.total", "storage.used", "storage.total", "poe.budget", "updates.security"]);
const cap1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
// stateWord: the state of a check as a short word – its message when that is short ("Läuft", "Gestoppt").
function stateWord(c) {
  const m = String(c.msg || "").trim();
  if (m && m.length <= 28) return [cap1(m), true];
  return [(STATES[c.state] || STATES.unknown)[0], false];
}
// ofTotal: "6,1 von 16 GiB" (the unit once when both share it).
function ofTotal(used, total) {
  const a = fmtBytes(used), b = fmtBytes(total);
  return a.split(" ")[1] === b.split(" ")[1] ? `${a.split(" ")[0]} von ${b}` : `${a} von ${b}`;
}
// cardValue picks the primary value of a check card from its metrics: {text, sub, bar, low,
// rxtx, word, fromMsg, generic, spark: {names, inst}}. Counts shown as words (updates, failed
// units, event log errors) get no sparkline – a flat line of small integers is noise; their
// check page has the chart.
function cardValue(c) {
  const v = (n) => mval(c, n), has = (n) => isNum(v(n));
  const sp = (n, n2) => ({ names: n2 ? [n, n2] : [n], inst: instOf(c, n) });
  const fa = c.facts || {};
  // a removable medium that is not attached ("Nicht angesteckt – zuletzt gesehen 14:05")
  if (c.absent) return { word: true, text: "Nicht angesteckt", sub: String(c.msg || "").replace(/^Nicht angesteckt( – )?/, "") };
  // Firewalls: gateways show their latency, tunnels, HA, services and licenses their state
  if (c.key.startsWith("opn:gw:")) {
    const [head, ...rest] = String(c.msg || "").split(" · ");
    return has("gw.latency") && c.state !== "crit" ? { text: fmtVal(v("gw.latency"), "ms"), sub: [head, ...rest.slice(1)].join(" · "), spark: sp("gw.latency") } : { word: true, text: head || "—", sub: rest.join(" · ") };
  }
  if (has("license.days")) return { text: `${Math.max(0, Math.round(v("license.days")))} Tage`, sub: fa["Läuft ab"] ? `gültig bis ${fa["Läuft ab"]}` : "Restlaufzeit", spark: sp("license.days") };
  if (/^(opn:(ipsec|wg|carp|svc|perm)|snmp:(vpn|ha|lic|services|cluster|wg|av|ipsec-subnets)):?/.test(c.key)) {
    const [head, ...rest] = String(c.msg || "").split(" · ");
    return { word: true, text: head || "—", sub: rest.join(" · ") };
  }
  // UniFi: devices, cameras and disks say their state; the recording shows its storage
  if (/^unifi:(dev|cam|disk|console):?/.test(c.key)) {
    const [head, ...rest] = String(c.msg || "").split(" · ");
    return { word: true, text: head || "—", sub: rest.join(" · "), spark: has("unifi.clients") ? sp("unifi.clients") : undefined };
  }
  if (has("unifi.storage_usage")) return { text: fmtPct(v("unifi.storage_usage")), sub: fa.Speicher ? "voll – älteste Aufnahmen werden überschrieben" : "Aufnahmespeicher belegt", bar: v("unifi.storage_usage"), spark: sp("unifi.storage_usage") };
  if (has("ups.battery")) {
    const sub = [has("ups.runtime") ? `Restlaufzeit ${fmtVal(v("ups.runtime"), "min")}` : "", has("ups.load") ? `Last ${fmtPct(v("ups.load"))}` : ""].filter(Boolean).join(" · ");
    return { text: `Akku ${fmtPct(v("ups.battery"))}`, sub, spark: sp("ups.battery") };
  }
  if (has("poe.power")) {
    const bud = v("poe.budget"), u = has("poe.usage") ? v("poe.usage") : isNum(bud) && bud > 0 ? (v("poe.power") * 100) / bud : null;
    return { text: isNum(bud) ? `${fmtVal(v("poe.power"), "W")} von ${fmtVal(bud, "W")}` : fmtVal(v("poe.power"), "W"), sub: isNum(u) ? `Auslastung ${fmtPct(u)}` : "", bar: u, spark: sp("poe.power") };
  }
  for (const [rx, tx] of [["net.rx", "net.tx"], ["if.rx", "if.tx"]]) {
    if (!has(rx) && !has(tx)) continue;
    const er = v("if.errors");
    return { rxtx: [v(rx), v(tx)], text: `Empfangen ${fmtVal(v(rx), "B/s")}, gesendet ${fmtVal(v(tx), "B/s")}`,
      sub: isNum(er) && er > 0 ? `Fehler ${fmtVal(er, "1/s")}` : fa.Geschwindigkeit || "", spark: sp(rx, tx) };
  }
  if (has("http.time")) return { text: fmtVal(v("http.time"), "ms"), sub: [has("http.status") ? `HTTP ${fmtNum(v("http.status"), 0)}` : "", has("cert.days") ? `Zertifikat ${fmtVal(v("cert.days"), "d")}` : ""].filter(Boolean).join(" · "), spark: sp("http.time") };
  if (has("ping.rtt")) return { text: fmtVal(v("ping.rtt"), "ms"), sub: has("ping.loss") ? `${fmtPct(v("ping.loss"))} Verlust` : "", spark: sp("ping.rtt") };
  if (has("tcp.time")) return { text: fmtVal(v("tcp.time"), "ms"), sub: "Verbindungsaufbau", spark: sp("tcp.time") };
  if (has("dns.time")) return { text: fmtVal(v("dns.time"), "ms"), sub: "Antwortzeit", spark: sp("dns.time") };
  if (has("disk.temp") || has("disk.wearout")) {
    // a physical disk (Proxmox): temperature first, wear and power-on hours below
    const sub = [has("disk.temp") && has("disk.wearout") ? `Verschleiß ${fmtPct(v("disk.wearout"))}` : "", fa.Betriebsstunden ? fa.Betriebsstunden.replace(/\s*\(.*\)$/, "") + " Betrieb" : "", fa.Typ || ""].filter(Boolean).join(" · ");
    return has("disk.temp") ? { text: fmtVal(v("disk.temp"), "°C"), sub, spark: sp("disk.temp") } : { text: `Verschleiß ${fmtPct(v("disk.wearout"))}`, sub, bar: v("disk.wearout"), spark: sp("disk.wearout") };
  }
  if (has("zfs.usage")) {
    const sub = [fullIn(c), has("zfs.frag") ? `Fragmentierung ${fmtPct(v("zfs.frag"))}` : "", has("zfs.scrub_age") ? `Scrub vor ${fmtNum(v("zfs.scrub_age"), 0)} Tagen` : "", v("zfs.errors") > 0 ? `${fmtNum(v("zfs.errors"), 0)} Fehler` : ""].filter(Boolean).join(" · ");
    return { text: fmtPct(v("zfs.usage")), sub, bar: v("zfs.usage"), spark: sp("zfs.usage") };
  }
  if (has("repl.age")) return { word: true, text: cap1(String(c.msg || "").split(",")[0]), sub: fa.Zeitplan ? `Zeitplan ${fa.Zeitplan}` : "" };
  if (has("cert.days")) return { text: fmtVal(v("cert.days"), "d"), sub: "Zertifikat gültig", spark: sp("cert.days") };
  if (has("cpu.usage")) return { text: fmtPct(v("cpu.usage")), sub: has("cpu.load1") ? `Load ${fmtNum(v("cpu.load1"), 2)}` : "", spark: sp("cpu.usage") };
  if (has("mem.usage")) return { text: fmtPct(v("mem.usage")), sub: has("mem.used") && v("mem.total") > 0 ? ofTotal(v("mem.used"), v("mem.total")) : "", spark: sp("mem.usage") };
  if (has("swap.usage")) return { text: fmtPct(v("swap.usage")), sub: "belegt", spark: sp("swap.usage") };
  for (const n of ["disk", "storage"]) {
    if (!has(n + ".usage")) continue;
    const used = v(n + ".used"), tot = v(n + ".total");
    const sub = [isNum(used) && tot > 0 ? `${fmtBytes(Math.max(0, tot - used))} frei von ${fmtBytes(tot)}` : "", fullIn(c)].filter(Boolean).join(" · ");
    return { text: fmtPct(v(n + ".usage")), sub, bar: v(n + ".usage"), spark: sp(n + ".usage") };
  }
  if (has("guest.cpu")) return { text: fmtPct(v("guest.cpu")), sub: has("guest.mem") ? `Arbeitsspeicher ${fmtPct(v("guest.mem"))}` : "", spark: sp("guest.cpu") };
  if (has("printer.toner")) return { text: fmtPct(v("printer.toner")), sub: "Füllstand", bar: v("printer.toner"), low: true, spark: sp("printer.toner") };
  if (has("temp")) { const m = firstMetric(c, (x) => x.n === "temp" && isNum(x.v)); return { text: fmtVal(m.v, "°C"), sub: m.i && !String(c.name).includes(m.i) ? m.i : "Temperatur", spark: sp("temp") }; }
  if (has("m365.sync_age")) return { word: true, text: `vor ${fmtAgeH(v("m365.sync_age"))}`, sub: "letzte Synchronisierung aus dem lokalen AD", spark: sp("m365.sync_age") };
  if (has("m365.cred_days")) { const d = Math.floor(v("m365.cred_days")); return { word: true, text: d < 0 ? "abgelaufen" : `noch ${d} ${d === 1 ? "Tag" : "Tage"}`, sub: fa["Gültig bis"] ? `${d < 0 ? "seit" : "bis"} ${fa["Gültig bis"]}` : "" }; }
  if (has("m365.sub_days")) { const d = Math.floor(v("m365.sub_days")); return { word: true, text: d < 0 ? "beendet" : `endet in ${d} ${d === 1 ? "Tag" : "Tagen"}`, sub: String(c.msg || "").split(" · ").find((x) => x.includes("zugewiesen")) || "" }; }
  if (has("m365.lic_free")) { const f = int(v("m365.lic_free")); return { word: true, text: f < 0 ? `${-f} zu viel zugewiesen` : `${f} frei`, sub: String(c.msg || "").split(" · ").find((x) => x.includes("zugewiesen")) || "" }; }
  if (has("ad.repl_age")) return { word: true, text: `vor ${fmtAgeH(v("ad.repl_age"))}`, sub: "letzte erfolgreiche Replikation", spark: sp("ad.repl_age") };
  if (has("ad.time_offset")) return { text: fmtVal(v("ad.time_offset"), "s"), sub: "Abweichung zum PDC-Emulator", spark: sp("ad.time_offset") };
  if (has("power.watts")) return { text: fmtVal(v("power.watts"), "W"), sub: "Leistungsaufnahme", spark: sp("power.watts") };
  if (c.key === "rf:fans") return { word: true, text: cap1(String(c.msg || "").split(" · ")[0]) };
  if (has("fan.rpm")) return { text: fmtVal(v("fan.rpm"), "rpm"), sub: "Drehzahl", spark: sp("fan.rpm") };
  if (has("updates.pending")) {
    const n = int(v("updates.pending")), s = int(v("updates.security"));
    return { word: true, text: n ? `${n.toLocaleString("de-DE")} ${n === 1 ? "Update" : "Updates"}${s ? ` (${s.toLocaleString("de-DE")} Sicherheit)` : ""}` : "Aktuell" };
  }
  if (has("services.failed")) { const n = int(v("services.failed")); return { word: true, text: n ? `${n.toLocaleString("de-DE")} fehlgeschlagen` : "Keine Fehler" }; }
  if (has("mssql.data_size")) {
    const h = has("backup.age") ? v("backup.age") : null, ex = has("mssql.express_usage");
    const age = h == null ? (fa.Art ? "" : "nie gesichert") : `gesichert ${h < 1 ? `vor ${Math.max(1, Math.round(h * 60))} Min.` : h < 48 ? `vor ${Math.round(h)} Std.` : `vor ${Math.round(h / 24)} Tagen`}`;
    return { text: fmtBytes(v("mssql.data_size")), sub: [ex ? `${fmtPct(v("mssql.express_usage"))} von 10 GiB` : "", age].filter(Boolean).join(" · "), bar: ex ? v("mssql.express_usage") : undefined, spark: sp("mssql.data_size") };
  }
  if (has("backup.age") || has("job.age") || has("group.age")) {
    const h = has("backup.age") ? v("backup.age") : has("group.age") ? v("group.age") : v("job.age");
    const txt = h < 1 ? `vor ${Math.max(1, Math.round(h * 60))} Min.` : h < 48 ? `vor ${Math.round(h)} Std.` : `vor ${Math.round(h / 24)} Tagen`;
    return { word: true, text: txt, sub: [has("backup.size") ? fmtBytes(v("backup.size")) : "", fa.Ziel || "", fa.Ergebnis || ""].filter(Boolean).join(" · ") || "letzte Sicherung" };
  }
  if (has("events.count")) { const n = int(v("events.count")); return { word: true, text: n ? `${n.toLocaleString("de-DE")} ${n === 1 ? "Ereignis" : "Ereignisse"}` : "Keine Ereignisse", sub: fa.Alarm || "" }; }
  if (has("eventlog.errors")) { const n = int(v("eventlog.errors")); return { word: true, text: `${n.toLocaleString("de-DE")} Fehler`, sub: "in 24 Std." }; }
  if (has("uptime")) {
    const sub = ["Laufzeit", fa.Betriebssystem || fa.Modell || "", has("procs") ? `${fmtNum(v("procs"), 0)} Prozesse` : ""].filter(Boolean).join(" · ");
    return { text: fmtUptime(v("uptime")), sub };
  }
  const m = firstMetric(c, (x) => !SPARK_SKIP.has(x.n) && isNum(x.v));
  if (has("av.signature_age")) { const d = v("av.signature_age"); return { word: true, text: d < 1 ? "Aktuell" : `${fmtNum(d, 1)} Tage alt`, sub: "Virensignaturen", spark: sp("av.signature_age") }; }
  if (m) return { text: fmtVal(m.v, mUnit(m)), sub: m.i && !String(c.name).includes(m.i) ? instLabel(m.n, m.i) : metricLabel(m.n), spark: { names: [m.n], inst: m.i || "" }, generic: true };
  // SSDs of a Proxmox node (pve:disk:*) have no metrics, only the wear level as a fact
  if (fa["Verschleiß"]) return { word: true, text: `Verschleiß ${fa["Verschleiß"]}`, sub: [fa.Typ, fa["Größe"]].filter(Boolean).join(" · "), generic: true };
  const [w, fromMsg] = stateWord(c);
  return { word: true, text: w, fromMsg, generic: true, stateOnly: !fromMsg };
}
// cardMsg: the small line under the value – the reason of a problem; for cards that only show a
// state also the message of an ok check.
function cardMsg(c, v) {
  const muted = isQuiet(c) && MUTED_TITLE[c.muted];
  if (c.state !== "ok" || muted) {
    const t = reasonText(c);
    if (!t && !muted) return "";
    if (v.fromMsg && t === c.msg && !muted) return "";
    return reasonHTML(c);
  }
  return v.generic && !v.fromMsg && c.msg ? esc(c.msg) : "";
}
function thinBar(p, tone, low) {
  const w = Math.max(0, Math.min(100, p));
  const cls = tone === "crit" ? "bad" : tone === "warn" ? "warn" : tone === "quiet" || tone === "unknown" ? "mute" : low && p <= 25 ? "warn" : "";
  return `<span class="svc-track"><span class="fill ${cls}" style="width:${w.toFixed(1)}%"></span></span>`;
}
// svcCard: one monitored check as a card. The name is a link stretched over the card (Enter and
// click open the check page); the mode button sits above it and stays a separate control.
function svcCard(c, own, { mode = true } = {}) {
  const v = cardValue(c), tone = cardTone(c), devId = ckDev(own, c);
  // a card whose value is only the state word ("Kritisch") shows no extra state pill
  const pillH = isQuiet(c) || c.acked ? ckPill(c) : c.state !== "ok" && !v.stateOnly ? statePill(c.state) : "";
  const stTxt = isQuiet(c) ? quietWord(c) : c.state !== "ok" && !v.stateOnly ? (STATES[c.state] || STATES.unknown)[0] : "";
  const aria = [c.name, v.text, v.sub, stTxt].filter(Boolean).join(", ");
  const val = v.rxtx ? `<span class="svc-rx" title="Empfangen"><span aria-hidden="true">↓</span> ${esc(fmtVal(v.rxtx[0], "B/s"))}</span><span class="svc-tx" title="Gesendet"><span aria-hidden="true">↑</span> ${esc(fmtVal(v.rxtx[1], "B/s"))}</span>` : esc(v.text);
  const msg = cardMsg(c, v);
  return `<div class="svc-card st-${tone}">
    <div class="svc-head"><a class="svc-link" href="${checkPath(devId, c.key)}" data-go data-fk="c:${esc(devId)}|${esc(c.key)}" aria-label="${esc(aria)} – Verlauf anzeigen">${esc(c.name)}</a>${pillH}${mode ? modeBtn(c) : ""}</div>
    <div class="svc-val${v.rxtx ? " rxtx" : v.word ? " word" : ""}" aria-hidden="true">${val}</div>
    ${v.sub ? `<div class="svc-sec" aria-hidden="true">${esc(v.sub)}</div>` : ""}
    ${isNum(v.bar) ? `<div class="svc-bar" aria-hidden="true">${thinBar(v.bar, tone, v.low)}</div>` : ""}
    ${v.spark ? sparkBox(devId, c.key, v.spark, tone, "svc-spark") : ""}
    ${msg || c.pending ? `<div class="svc-msg">${msg}${pendingTag(c)}</div>` : ""}</div>`;
}
// cardsGrid: the cards of a group; very many (Windows services) show problems first and fold the rest.
const CARD_LIMIT = 12;
function cardsGrid(list, devId, opts = {}, keep = "") {
  let cs = list, more = [];
  if (cs.length > CARD_LIMIT + 4) {
    cs = [...cs].sort(stateFirst);
    const n = Math.max(CARD_LIMIT, cs.filter((c) => c.state !== "ok").length);
    more = cs.slice(n); cs = cs.slice(0, n);
  }
  const grid = (l) => `<div class="svc-cards">${l.map((c) => svcCard(c, devId, opts)).join("")}</div>`;
  return grid(cs) + (more.length ? `<details class="svc-more" data-keep="${esc(keep)}"><summary>${more.length} weitere anzeigen</summary>${grid(more)}</details>` : "");
}

// ---------- switch ports (snmp:if:*) ----------
const portFilters = new Map(); // device id → all | up | down (kept across the 30-s refresh)
const PORT_ST = { __proto__: null, up: ["Verbunden", "green"], down: ["Kein Link", ""], admin: ["Deaktiviert", ""], unknown: ["Unbekannt", ""] };
function portState(c) {
  const m = String(c.msg || ""), s = String((c.facts || {}).Status || "");
  if (/^Verbunden/.test(m)) return "up";
  if (/deaktiviert/i.test(m) || /deaktiviert/i.test(s)) return "admin";
  if (/kein link|down|nicht verbunden/i.test(m)) return "down";
  return "unknown";
}
const portName = (c) => c.key.slice("snmp:if:".length);
const lc = (s) => String(s ?? "").toLowerCase();
// portWatched: with an alarm when the link fails. The list of these ports belongs to the port's own
// device: an attached one brings its list along (c.watch, see fullView).
const portWatched = (dv, c) => {
  const name = portName(c), descr = (c.facts || {}).Beschreibung;
  return ((c.dev ? c.watch : (dv.snmp || {}).interfaces) || []).some((w) => lc(w) === lc(name) || (descr && lc(w) === lc(descr)));
};
function portCount(list, dv) {
  const up = list.filter((c) => portState(c) === "up").length;
  const al = list.filter((c) => portWatched(dv, c)).length;
  return `${list.length} ${list.length === 1 ? "Port" : "Ports"} · ${up} verbunden · ${al} mit Link-Alarm`;
}
const portShown = (ps, f) => f === "all" || (f === "up" ? ps === "up" : f === "down" ? ps === "down" || ps === "admin" : true);
// poeCell renders the PoE column of a port: delivered power (metric poe.port) or the PoE fact.
function poeCell(c) {
  const w = mval(c, "poe.port"), fa = c.facts || {}, f = String(fa.PoE || ""), cls = fa["PoE-Klasse"];
  const sub = cls ? `<div class="t-sub">Klasse ${esc(cls)}</div>` : "";
  if (/^fehler/i.test(f)) return pill("Fehler", "rose") + sub;
  if (isNum(w) && w > 0) return `<span class="poe-on">${esc(fmtVal(w, "W"))}</span>${sub}`;
  if (f) return `<span class="${/^aus/i.test(f) ? "muted" : ""}">${esc(f)}</span>${sub}`;
  return isNum(w) ? esc(fmtVal(w, "W")) + sub : "";
}
// portTitle: "Port 7" for "7" or "Gi1/0/7"; UniFi names its ports "Port 7" already.
const portTitle = (n) => (/^port\b/i.test(String(n)) ? String(n) : "Port " + n);
// portView: the port table; a click on a row (or the port name) opens the port's check page with its charts.
function portView(list, dv) {
  const f = portFilters.get(dv.id) || "all";
  const hasPoe = list.some((c) => isNum(mval(c, "poe.port")) || (c.facts || {}).PoE);
  const hasNb = list.some((c) => (c.facts || {}).Nachbar || (c.facts || {})["Nachbar-Port"]);
  const cols = 9 + hasPoe + hasNb;
  const rows = [...list].sort(stateFirst).map((c) => {
    const name = portName(c), fa = c.facts || {}, ps = portState(c);
    const on = portWatched(dv, c);
    const rx = mval(c, "if.rx"), tx = mval(c, "if.tx"), er = mval(c, "if.errors");
    const [pl, ptone] = PORT_ST[ps];
    const tone = isQuiet(c) ? "" : c.state === "crit" ? "rose" : c.state === "warn" ? "amber" : ptone;
    const extra = ps === "unknown" ? reasonText(c) : c.reason && c.reason !== c.msg ? c.reason : "";
    const poe = hasPoe ? poeCell(c) : "", nb = fa.Nachbar || "", nbp = fa["Nachbar-Port"] || "";
    const hasTraffic = isNum(rx) || isNum(tx);
    return `<tr data-pst="${ps}" ${rowLink(dv.id, c)} ${portShown(ps, f) ? "" : "hidden"} class="row-link ${ps === "up" ? "" : "pt-off"}">
      ${td("Port", `<a class="row-main" href="${checkPath(ckDev(dv.id, c), c.key)}" data-go data-fk="r:${esc(ckUid(c))}" aria-label="${esc(portTitle(name))} – Verlauf anzeigen"><b>${esc(name)}</b></a>${pendingTag(c)}${fa.Beschreibung && fa.Beschreibung !== name ? `<div class="t-sub" title="${esc(fa.Beschreibung)}">${esc(fa.Beschreibung)}</div>` : ""}`, "pt-port")}
      ${td("Status", `<span class="flex pt-stl">${pill(pl, tone, !!tone && ps !== "up")}${isQuiet(c) ? `<span class="tag" title="${quietWord(c)} – kein Alarm">${quietWord(c)}</span>` : ""}</span>${extra || MUTED_TITLE[c.muted] && isQuiet(c) ? `<div class="t-sub">${reasonHTML({ ...c, reason: extra, msg: "" })}</div>` : ""}${isNum(er) && er > 0 ? `<div class="t-sub">Fehler ${esc(fmtVal(er, "1/s"))}</div>` : ""}`, "pt-st")}
      ${td("Geschwindigkeit", esc(fa.Geschwindigkeit || "—"), "small nowrap pt-meta" + (fa.Geschwindigkeit ? "" : " pt-empty"))}
      ${td("Alias", fa.Alias ? esc(fa.Alias) : '<span class="muted">—</span>', "small pt-meta pt-alias" + (fa.Alias ? "" : " pt-empty"))}
      ${hasPoe ? td("PoE", poe || '<span class="muted">—</span>', "small nowrap pt-meta pt-poe" + (poe ? "" : " pt-empty")) : ""}
      ${hasNb ? td("Nachbar", nb || nbp ? `${esc(nb || "—")}${nbp ? `<div class="t-sub mono">${esc(nbp)}</div>` : ""}` : '<span class="muted">—</span>', "small pt-meta pt-nb" + (nb || nbp ? "" : " pt-empty")) : ""}
      ${td("Empfangen", esc(isNum(rx) ? fmtVal(rx, "B/s") : "—"), "num small pt-meta" + (isNum(rx) ? "" : " pt-empty"))}
      ${td("Senden", esc(isNum(tx) ? fmtVal(tx, "B/s") : "—"), "num small pt-meta" + (isNum(tx) ? "" : " pt-empty"))}
      <td class="spark-cell pt-spark${hasTraffic ? "" : " pt-empty"}">${hasTraffic ? sparkBox(ckDev(dv.id, c), c.key, { names: ["if.rx", "if.tx"], inst: instOf(c, "if.rx") ?? instOf(c, "if.tx") }, cardTone(c), "tspark") : ""}</td>
      <td class="pt-alarm"><label class="check"><input type="checkbox" disabled title="Einstellen im Monitoring des Kunden" data-port-alarm="${esc(name)}" data-dev="${esc(ckDev(dv.id, c))}" data-descr="${esc(fa.Beschreibung || "")}" data-fk="pa:${esc(ckUid(c))}" ${on ? "checked" : ""} aria-label="Alarm bei Link-Ausfall für Port ${esc(name)}"><span class="pt-alarm-t" aria-hidden="true">Alarm bei Link-Ausfall</span></label></td>
      <td class="act ck-act pt-mode">${modeBtn(c)}</td></tr>`;
  });
  const none = !list.some((c) => portShown(portState(c), f));
  return `<div class="port-bar"><span class="muted small" data-port-count>${esc(portCount(list, dv))}</span>
      <div class="seg" role="group" aria-label="Ports filtern">${[["all", "Alle"], ["up", "Verbunden"], ["down", "Ohne Link"]].map(([k, l]) => `<button type="button" data-pf="${k}" data-fk="pf:${k}" aria-pressed="${k === f}">${l}</button>`).join("")}</div></div>
    <div class="port-scroll" data-keep-scroll="ports"><table class="resp ck-table port-table"><thead><tr><th>Port</th><th>Status</th><th>Geschwindigkeit</th><th>Alias</th>${hasPoe ? "<th>PoE</th>" : ""}${hasNb ? "<th>Nachbar</th>" : ""}<th class="num">Empfangen</th><th class="num">Senden</th><th class="spark-h" title="Datenverkehr der letzten 6 Stunden">6 Std.</th><th class="pt-alarm-h">Alarm bei Link-Ausfall</th><th><span class="sr-only">Überwachung</span></th></tr></thead>
    <tbody>${rows.join("")}<tr class="pt-none" ${none ? "" : "hidden"}><td colspan="${cols}" class="muted small">Keine Ports in dieser Auswahl.</td></tr></tbody></table></div>`;
}

const seriesCache = new Map(); // device id → {at, series}
async function deviceSeries(id, maxAge = 60000) {
  const c = seriesCache.get(id);
  if (c && Date.now() - c.at < maxAge) return c.series;
  const inst = view.inst, r = await GET(`${devAPI(id)}/series`);
  if (inst === view.inst) seriesCache.set(id, { at: Date.now(), series: r.series || [] });
  return r.series || [];
}

const td = (label, html, cls = "") => `<td data-l="${esc(label)}"${cls ? ` class="${cls}"` : ""}>${html}</td>`;
const stateFirst = (a, b) => RANK[b.state] - RANK[a.state] || String(a.name).localeCompare(String(b.name), "de", { numeric: true });
const sparkTd = (devId, c, n) => `<td class="spark-cell">${isNum(mval(c, n)) ? sparkBox(ckDev(devId, c), c.key, { names: [n], inst: instOf(c, n) }, cardTone(c), "tspark") : ""}</td>`;

const KIND_VIEWS = {
  node: (list, dv) => tableOf(["Knoten", "CPU", "Arbeitsspeicher", "Root-Platte", "Laufzeit", "~CPU · 6 Std."], list.map((c) => {
    const mu = mval(c, "mem.used"), mtot = mval(c, "mem.total");
    const agf = (c.facts || {}).Agent;
    return `<tr class="row-link" ${rowLink(dv.id, c)}>${td("Knoten", `<div class="flex" style="gap:8px">${ckPill(c)}${ckLink(dv.id, c, `<b>${esc(c.name)}</b>`)}</div>${reasonText(c) || isQuiet(c) && MUTED_TITLE[c.muted] ? `<div class="t-sub">${reasonHTML(c)}</div>` : ""}${agf ? `<div class="t-sub node-agent" title="Zugeordneter Agent">${icon("desktop", "sm")}<span>${esc(agf)}</span></div>` : ""}`)}
      ${td("CPU", pctBar(mval(c, "cpu.usage")) + (isNum(mval(c, "cpu.iowait")) ? `<div class="t-sub" title="IO-Wartezeit: Anteil der Zeit, in der die CPUs auf Datenträger warten">IO-Wartezeit ${esc(fmtPct(mval(c, "cpu.iowait")))}</div>` : ""), "bar-cell")}
      ${td("Arbeitsspeicher", pctBar(mval(c, "mem.usage"), mtot ? `${fmtBytes(mu)} von ${fmtBytes(mtot)}` : "") + (mtot ? `<div class="t-sub">${fmtBytes(mu)} von ${fmtBytes(mtot)}</div>` : ""), "bar-cell")}
      ${td("Root-Platte", pctBar(mval(c, "disk.usage")), "bar-cell")}
      ${td("Laufzeit", esc(isNum(mval(c, "uptime")) ? fmtUptime(mval(c, "uptime")) : "—"), "small nowrap")}${sparkTd(dv.id, c, "cpu.usage")}${actTd(c)}</tr>`;
  })),
  guest: (list, dv) => tableOf(["Zustand", "Gast", "Status", "CPU", "Arbeitsspeicher", "#Netz ein/aus", "~CPU · 6 Std."], [...list].sort((a, b) => RANK[b.state] - RANK[a.state] || (parseInt(a.key.split(":")[2], 10) || 0) - (parseInt(b.key.split(":")[2], 10) || 0) || String(a.name).localeCompare(String(b.name), "de", { numeric: true })).map((c) => {
    const kind = c.key.startsWith("pve:ct:") ? "CT" : c.key.startsWith("docker:ct:") ? "Docker" : "VM";
    const mu = mval(c, "guest.mem_used"), sa = mval(c, "snapshot.age"), sn = +((c.facts || {}).Snapshots || 0);
    const snap = isNum(sa) ? `<div class="t-sub ${sa >= 7 ? "warn-ink" : ""}">${sn > 1 ? `${sn} Snapshots, ältester` : "Snapshot"}${sa < 1 ? " von heute" : sa < 2 ? " von gestern" : `${sn > 1 ? " " : ", "}${Math.floor(sa)} Tage alt`}</div>` : "";
    return `<tr class="row-link" ${rowLink(dv.id, c)}>${td("Zustand", ckPill(c))}
      ${td("Gast", `<span class="tag mono">${kind}</span> ${ckLink(dv.id, c, `<b>${esc(c.name.replace(/^(VM|CT|Container)\s+/, ""))}</b>`)}${pendingTag(c)}${snap}`)}
      ${td("Status", `<span class="small">${reasonHTML(c, "—")}</span>`)}
      ${td("CPU", isNum(mval(c, "guest.cpu")) ? pctBar(mval(c, "guest.cpu")) : '<span class="muted">—</span>', "bar-cell")}
      ${td("Arbeitsspeicher", isNum(mval(c, "guest.mem")) ? pctBar(mval(c, "guest.mem")) + (mu ? `<div class="t-sub">${fmtBytes(mu)}</div>` : "") : '<span class="muted">—</span>', "bar-cell")}
      ${td("Netz ein/aus", isNum(mval(c, "guest.netin")) ? `${esc(fmtVal(mval(c, "guest.netin"), "B/s"))}<div class="t-sub">${esc(fmtVal(mval(c, "guest.netout"), "B/s"))}</div>` : '<span class="muted">—</span>', "num small")}${sparkTd(dv.id, c, "guest.cpu")}${actTd(c)}</tr>`;
  })),
  storage: (list, dv) => tableOf(["Zustand", "Speicher", "Belegung", "#Frei", "~Belegung · 6 Std."], [...list].sort(stateFirst).map((c) => {
    const u = firstMetric(c, (m) => mUnit(m) === "%"), used = firstMetric(c, (m) => /\.used$/.test(m.n)), tot = firstMetric(c, (m) => /\.total$/.test(m.n));
    return `<tr class="row-link" ${rowLink(dv.id, c)}>${td("Zustand", ckPill(c))}
      ${td("Speicher", `${ckLink(dv.id, c, `<b>${esc(c.name)}</b>`)}${pendingTag(c)}${reasonText(c) || isQuiet(c) && MUTED_TITLE[c.muted] ? `<div class="t-sub">${reasonHTML(c)}</div>` : ""}`)}
      ${td("Belegung", (u ? pctBar(u.v) : '<span class="muted">—</span>') + (used && tot ? `<div class="t-sub">${fmtBytes(used.v)} von ${fmtBytes(tot.v)}</div>` : ""), "bar-cell")}
      ${td("Frei", (used && tot ? esc(fmtBytes(Math.max(0, tot.v - used.v))) : "—") + (fullIn(c) ? `<div class="t-sub ${mval(c, "forecast.days") < 30 ? "warn-ink" : ""}">${esc(fullIn(c))}</div>` : ""), "num small")}${u ? sparkTd(dv.id, c, u.n) : `<td class="spark-cell"></td>`}${actTd(c)}</tr>`;
  })),
  port: (list, dv) => portView(list, dv),
  toner: (list, dv) => `<div class="toner-list">${[...list].sort(stateFirst).map((c) => { const t = mval(c, "printer.toner"); return `<div class="toner row-link" ${rowLink(dv.id, c)}><a class="toner-name row-main" href="${checkPath(ckDev(dv.id, c), c.key)}" data-go data-fk="r:${esc(ckUid(c))}"><span class="toner-dot ${esc(tonerColor(c.name))}"></span>${esc(c.name.replace(/^Toner\s+/, ""))}</a>${levelBar(t, "", isQuiet(c) ? "" : c.state)}<span${isQuiet(c) && MUTED_TITLE[c.muted] ? ` class="ck-muted" title="${MUTED_TITLE[c.muted]}"` : ""}>${ckPill(c, false)}</span><span>${modeBtn(c)}</span></div>`; }).join("")}</div>`,
};
// nutStatusText turns NUT ups.status flags ("OL CHRG") into German words; unknown flags stay as they are.
// Text that is already German (the server's test answer, e.g. "Netzbetrieb, Akku lädt") is returned unchanged.
const NUT_FLAGS = { __proto__: null, OL: "Netzbetrieb", OB: "Läuft auf Batterie", LB: "Akku schwach", HB: "Akku voll", RB: "Akku tauschen", CHRG: "Akku lädt", DISCHRG: "Akku entlädt",
  BYPASS: "Bypass", CAL: "Kalibrierung", OFF: "Ausgeschaltet", OVER: "Überlast", TRIM: "Spannung wird gesenkt", BOOST: "Spannung wird angehoben", FSD: "Wird heruntergefahren", ALARM: "Alarm" };
function nutStatusText(status) {
  if (/[a-zäöü,]/.test(String(status || ""))) return String(status);
  const f = String(status || "").trim().split(/\s+/).filter(Boolean);
  return f.length ? f.map((x) => NUT_FLAGS[x] || x).join(", ") : "";
}
function tonerColor(name) {
  const n = String(name).toLowerCase();
  if (/cyan/.test(n)) return "cyan";
  if (/magenta/.test(n)) return "magenta";
  if (/yellow|gelb/.test(n)) return "yellow";
  if (/black|schwarz|bk/.test(n)) return "black";
  return "";
}

// hiddenPanel lists the checks switched off by rules (status.hidden).
function hiddenPanel(st) {
  const hid = st.hidden || [];
  if (!hid.length) return "";
  const off = hid.filter((h) => !h.pending);
  const groups = groupBy([...hid].sort(byName), (h) => h.group || "Weitere");
  groups.sort(([a], [b]) => a.localeCompare(b, "de"));
  return `<details class="panel flush sp ck-hidden" data-keep="hidden"><summary><span class="sp-title">${icon("eye-off")} Ausgeblendet (${off.length})</span>
      <span class="muted small">${off.length ? `${off.length === 1 ? "1 Check wird" : `${off.length} Checks werden`} nicht angezeigt und nicht aufgezeichnet` : `${hid.length === 1 ? "1 Check erscheint" : `${hid.length} Checks erscheinen`} mit der nächsten Abfrage wieder`}</span>${icon("chevron-down", "sp-chev")}</summary>
    <div class="rows">${groups.map(([g, list]) => {
      return `<div class="row hid-head"><div class="grow"><b>${esc(g)}</b> <span class="muted small">${list.length}</span></div></div>` +
        list.map((h) => `<div class="row hid-row"><div class="grow"><div class="title"><b>${esc(h.name || h.key)}</b> <span class="muted small">· ${esc(h.group || "Weitere")}</span></div><div class="t-sub mono">${esc(h.key)}</div></div>
          ${h.pending ? `<span class="t-sub">Erscheint mit der nächsten Abfrage wieder</span>` : ""}</div>`).join("");
    }).join("")}</div></details>`;
}

// ---------- check groups (device overview, cards view) ----------
const shortHost = (h) => lc(String(h || "").trim().split(".")[0]);
// attLabel names an attached agent inside its parent: the node, else the agent's name; "" when that
// is the parent's own name (a Proxmox host and the agent on it are one device, as core.labelIn).
const attLabel = (dv, par) => { const l = dv.node || dv.name; return par && shortHost(l) === shortHost(par.name) ? "" : l; };
const groupIndex = (g) => { const i = GROUP_ORDER.indexOf(g); return i < 0 ? 99 : i; };

// checksView renders the check groups of a device: cards, and tables for large groups. st holds
// the checks of its attached devices, too (fullView).
function checksView(dv, st) {
  const checks = st.checks || [];
  if (!checks.length) {
    return (st.hidden || []).length ? empty("Alle Checks ausgeblendet", "Der Kunde zeigt für dieses Gerät keine Checks an.", "", "eye-off") + hiddenPanel(st) :
      empty("Noch keine Werte", dv.enabled === false ? "Das Gerät ist deaktiviert." : "Das Gerät hat noch keine Checks gemeldet.", "", "clock");
  }
  const groups = groupBy(checks, (c) => c.group || "Weitere");
  groups.sort(([a], [b]) => groupIndex(a) - groupIndex(b) || a.localeCompare(b, "de"));
  const summary = ckSummary(st, "cards");
  const notes = dvNotes(dv);
  const order = ["node", "storage", "guest", "port", "card", "toner"];
  return summary + notes + `<div class="ck-groups">` + groups.map(([g, list]) => {
    const bad = list.filter((c) => c.state === "crit" || c.state === "warn").length;
    const parts = groupBy(list, (c) => tableKind(c.key) || "card");
    parts.sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
    const inner = parts.map(([k, cs]) => k === "card" ? `<div class="ck-pad">${cardsGrid(cs, dv.id, {}, "more:" + g)}</div>`
      : k === "toner" ? `<div class="ck-pad">${KIND_VIEWS.toner(cs, dv)}</div>` : KIND_VIEWS[k](cs, dv)).join("");
    const cards = parts.reduce((n, [k, cs]) => n + (k === "card" ? cs.length : 0), 0);
    const wide = parts.some(([k]) => ["node", "guest", "port", "storage"].includes(k)) || cards > 4;
    return `<section class="panel flush ck-group ${wide ? "wide" : ""}" data-group="${esc(g)}"><div class="panel-head"><div class="panel-title">${esc(g)} <span class="muted small">${list.length}</span></div>${bad ? `<div class="actions">${pill(`${bad} auffällig`, list.some((c) => c.state === "crit") ? "rose" : "amber")}</div>` : ""}</div>${inner}</section>`;
  }).join("") + `</div>` + hiddenPanel(st);
}

// ckSummary: the counts line above the checks with the switch between list and cards.
function ckSummary(st, view) {
  const checks = st.checks || [];
  const counts = { ok: 0, info: 0, warn: 0, crit: 0, unknown: 0 };
  checks.forEach((c) => { const s = c.acked ? "ok" : c.state; counts[s in counts ? s : "unknown"]++; });
  const acked = checks.filter((c) => c.acked).length;
  const quiet = checks.filter((c) => c.mode === "quiet").length, fresh = checks.filter(isNew).length, gone = (st.vanished || []).length;
  const hidden = (st.hidden || []).filter((h) => !h.pending).length;
  return `<div class="ck-summary">${Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `<span class="flex" style="gap:6px"><span class="sdot ${SDOT[k]}"></span>${n} ${esc(k === "warn" && n !== 1 ? "Warnungen" : STATES[k][0])}</span>`).join("")}<span class="muted">· ${checks.length} ${checks.length === 1 ? "Check" : "Checks"}${acked ? ` · ${acked} quittiert` : ""}${fresh ? ` · ${fresh} neu` : ""}${gone ? ` · ${gone} verschwunden` : ""}${quiet ? ` · ${quiet} nur Anzeige` : ""}${hidden ? ` · ${hidden} ausgeblendet` : ""}</span>${view === "cards" ? `<span class="muted ck-hint">Für den Verlauf einen Check anklicken.</span>` : ""}${viewSeg(view)}</div>`;
}
const dvNotes = (dv) => (dv.notes ? `<div class="panel tight dv-notes"><span class="muted small">Notizen</span><div>${esc(dv.notes)}</div></div>` : "");

// ---------- service list (device overview, list view) ----------
// One row per check: state, name, a summary line with the current values, sparkline, since. Sections
// by monitoring mode (Überwacht / Nur Anzeige / Ausgeblendet).
const VIEW_KEY = "pk95zen-ckview";
const ckViewMode = () => (lsGet(VIEW_KEY) === "cards" ? "cards" : "list");
const viewSeg = (cur) => `<div class="seg sv-view" role="group" aria-label="Darstellung">${[["list", "Liste", "list"], ["cards", "Kacheln", "apps"]].map(([k, l, ic]) => `<button type="button" data-ckview="${k}" data-fk="v:${k}" aria-pressed="${k === cur}">${icon(ic)}${l}</button>`).join("")}</div>`;
const svcFilter = new Map(); // device id → {q, bad}
// svcBad: a check that needs a look – warn, crit, unknown, or quiet but would be warn/crit.
const svcBad = (c) => (["warn", "crit", "unknown"].includes(c.state) && !c.acked) || (isQuiet(c) && !!MUTED_TITLE[c.muted]);
const rxtxText = (rx, tx) => `↓ ${fmtVal(rx, "B/s")}  ↑ ${fmtVal(tx, "B/s")}`;
// svcSummary: the current values of a check as one line ({html, text}); a problem's reason comes first.
function svcSummary(c) {
  const k = c.key, fa = c.facts || {}, v = (n) => mval(c, n), has = (n) => isNum(v(n));
  const parts = [], msgSegs = c.msg && c.state === "ok" ? String(c.msg).split(" · ").filter(Boolean) : [];
  if (k.startsWith("snmp:if:")) {
    parts.push(PORT_ST[portState(c)][0]);
    if (fa.Geschwindigkeit) parts.push(fa.Geschwindigkeit);
    if (has("if.rx") || has("if.tx")) parts.push(rxtxText(v("if.rx"), v("if.tx")));
    if (has("if.errors") && v("if.errors") > 0) parts.push(`Fehler ${fmtVal(v("if.errors"), "1/s")}`);
    if (fa.Alias) parts.push(fa.Alias);
    if (has("poe.port") && v("poe.port") > 0) parts.push(`PoE ${fmtVal(v("poe.port"), "W")}`);
    if (fa.Nachbar) parts.push(`Nachbar ${fa.Nachbar}${fa["Nachbar-Port"] ? ` (${fa["Nachbar-Port"]})` : ""}`);
  } else if (/^pve:(disk|zfs|repl|ha|ceph|cert):/.test(k + ":")) {
    // the collector's message already lists the values ("SMART PASSED · 36 °C · Verschleiß 3 % · …")
    parts.push(...String(c.msg || "").split(" · ").filter(Boolean));
  } else if (k.startsWith("pve:node:")) {
    // the node's message already holds CPU, RAM, load and uptime ("online · CPU 23 % · …")
    if (msgSegs.length) parts.push(...msgSegs);
    else {
      if (has("cpu.usage")) parts.push(`CPU ${fmtPct(v("cpu.usage"))}`);
      if (has("mem.usage")) parts.push(`RAM ${fmtPct(v("mem.usage"))}`);
      if (has("uptime")) parts.push(`Laufzeit ${fmtUptime(v("uptime"))}`);
    }
    if (v("mem.total") > 0) parts.push(`RAM ${ofTotal(v("mem.used"), v("mem.total"))}`);
    if (has("disk.usage")) parts.push(`Root ${fmtPct(v("disk.usage"))}`);
  } else if (/^(pve:(vm|ct)|docker:ct):/.test(k)) {
    if (msgSegs.length) parts.push(...msgSegs);
    else {
      if (has("guest.cpu")) parts.push(`CPU ${fmtPct(v("guest.cpu"))}`);
      if (has("guest.mem")) parts.push(`RAM ${fmtPct(v("guest.mem"))}`);
    }
    if (has("guest.netin") || has("guest.netout")) parts.push(`Netz ${rxtxText(v("guest.netin"), v("guest.netout"))}`);
  } else {
    const cv = cardValue(c);
    if (cv.rxtx) parts.push(rxtxText(cv.rxtx[0], cv.rxtx[1]));
    else if (cv.generic && !cv.word) {
      // generic checks list their values ("Spannung 230 V · Frequenz 50 Hz")
      for (const m of (c.metrics || []).filter((x) => isNum(x.v)).slice(0, 5)) parts.push(`${instLabel(m.n, m.i)} ${fmtVal(m.v, mUnit(m))}`);
    } else if (cv.sub && cv.sub.startsWith("Laufzeit")) parts.push(`Laufzeit ${cv.text}`, ...cv.sub.split(" · ").slice(1));
    else if (!cv.stateOnly) {
      // "1 % belegt", "Drehzahl 3.631 U/min", "63 % · 5,9 TiB frei von 16,0 TiB"
      const sub = cv.sub || "";
      if (/^[a-zäöü]/.test(sub)) parts.push(`${cv.text} ${sub}`);
      else if (sub && !/\d/.test(sub)) parts.push(`${sub} ${cv.text}`);
      else parts.push(cv.text, sub);
    }
    if ((cv.generic || cv.stateOnly) && !cv.fromMsg) parts.push(...msgSegs);
  }
  const why = c.state !== "ok" || (isQuiet(c) && MUTED_TITLE[c.muted]) ? reasonText(c) : "";
  // unique parts (spaces normalised: values use a narrow space before the unit, messages a normal one)
  const norm = (x) => String(x).replace(/[\s\u202f\u00a0]+/g, " ").trim().toLowerCase();
  const seen = new Set(String(why).split(" · ").map(norm).filter(Boolean)), rest = [];
  for (const p of parts.filter(Boolean).map(String)) if (!seen.has(norm(p))) { seen.add(norm(p)); rest.push(p); }
  const tone = isQuiet(c) ? "quiet" : c.acked ? "ok" : c.state;
  const html = [why ? `<span class="sv-why ${tone}">${reasonHTML(c)}</span>` : "", ...rest.map((p) => `<span>${esc(p)}</span>`)].filter(Boolean).join(`<span class="sv-dot" aria-hidden="true"> · </span>`);
  return { html: html || `<span class="muted">—</span>`, text: [why, ...rest].filter(Boolean).join(" · ") };
}
const svcSort = (list) => [...list].sort((a, b) => {
  const ga = a.group || "Weitere", gb = b.group || "Weitere";
  return groupIndex(ga) - groupIndex(gb) || ga.localeCompare(gb, "de") || byName(a, b);
});
// ackTag marks a check whose open alert is acknowledged.
const ackTag = (a) => (a && a.acked_by ? `<span class="tag ack-tag" title="${esc(ackSummary(a))}">${icon("check")}quittiert${a.ack_note ? ` ${icon("pencil", "sm")}` : ""}</span>` : "");
function svcRow(c, own, alert) {
  const devId = ckDev(own, c);
  const tone = cardTone(c), s = svcSummary(c), cv = cardValue(c);
  return `<tr class="row-link sv-row st-${tone}" ${rowLink(devId, c)} data-bad="${svcBad(c) ? 1 : ""}" data-q="${esc(lc([c.name, c.key, c.group, s.text].join(" ")))}">
    <td class="sv-st">${ckPill(c)}${c.acked ? "" : ackTag(alert)}</td>
    <td class="sv-name">${ckLink(own, c, esc(c.name))}${pendingTag(c)}</td>
    <td class="sv-sum">${s.html}</td>
    <td class="spark-cell">${cv.spark ? sparkBox(devId, c.key, cv.spark, tone, "tspark") : ""}</td>
    <td class="sv-since">${sinceCell(c)}</td></tr>`;
}
// UPS_ROWS: the values of a UPS check (one with "ups.battery") shown as rows of their own below
// it in the service list – each with its value and sparkline, leading to the check page.
const UPS_ROWS = [["ups.battery", "Akku"], ["ups.runtime", "Restlaufzeit"], ["ups.load", "Last"], ["ups.power", "Leistung"],
  ["ups.input", "Eingangsspannung"], ["ups.output", "Ausgangsspannung"], ["ups.battery_voltage", "Akkuspannung"], ["temp", "Temperatur"]];
function upsRows(c, own) {
  if (!isNum(mval(c, "ups.battery"))) return "";
  const devId = ckDev(own, c), href = checkPath(devId, c.key), tone = cardTone(c), bad = svcBad(c) ? 1 : "";
  const base = lc([c.name, c.key, c.group].join(" "));
  const rows = [];
  for (const [n, label] of UPS_ROWS) {
    for (const m of (c.metrics || []).filter((x) => x.n === n && isNum(x.v))) {
      const name = m.i ? `${label} ${m.i}` : label, unit = mUnit(m);
      const val = n === "ups.runtime" && m.v >= 60 ? fmtUptime(m.v * 60) : fmtVal(m.v, unit);
      rows.push(`<tr class="row-link sv-row sv-sub st-${tone}" data-href="${href}" data-bad="${bad}" data-q="${esc(base + " " + lc(name))}">
        <td class="sv-st"></td>
        <td class="sv-name"><a class="row-main" href="${href}" data-go>${esc(name)}</a></td>
        <td class="sv-sum"><b class="sv-val">${esc(val)}</b></td>
        <td class="spark-cell">${sparkBox(devId, c.key, { names: [n], inst: m.i || "" }, tone, "tspark")}</td>
        <td class="sv-since"></td></tr>`);
    }
  }
  return rows.join("");
}
// svcHiddenRow: a check switched off by a rule (no values, so no link).
function svcHiddenRow(h) {
  return `<tr class="sv-row st-quiet sv-hid" data-bad="" data-q="${esc(lc([h.name, h.key, h.group].join(" ")))}">
    <td class="sv-st">${pill("Ausgeblendet")}</td>
    <td class="sv-name">${esc(h.name || h.key)}</td>
    <td class="sv-sum"><span class="mono t-sub">${esc(h.key)}</span></td>
    <td class="spark-cell"></td><td class="sv-since"></td></tr>`;
}
// svcVanishedRow: a check of the inventory the device no longer reports (its history stays).
function svcVanishedRow(v, own) {
  const devId = ckDev(own, v);
  return `<tr class="row-link sv-row st-unknown sv-gone" data-href="${checkPath(devId, v.key)}" data-bad="1" data-q="${esc(lc([v.name, v.key, v.group].join(" ")))}">
    <td class="sv-st">${pill("Verschwunden", "amber")}</td>
    <td class="sv-name"><a class="row-main" href="${checkPath(devId, v.key)}" data-go data-fk="r:${esc(ckUid(v))}">${esc(v.name || v.key)}</a></td>
    <td class="sv-sum"><span>zuletzt gesehen <span title="${esc(fmtTime(v.last, true))}">${esc(fmtAgo(v.last))}</span></span><span class="sv-dot"> · </span><span class="mono t-sub">${esc(v.key)}</span></td>
    <td class="spark-cell"></td><td class="sv-since"></td></tr>`;
}
// svcRows: the rows of a section under group headings ("System 5").
function svcRows(list, rowFn) {
  return groupBy(svcSort(list), (c) => c.group || "Weitere").map(([g, cs]) => {
    const bad = cs.filter((c) => c.state === "crit" || c.state === "warn").length;
    return `<tr class="sv-gh"><td colspan="5"><span class="sv-gname">${esc(g)}</span> <span class="muted">${cs.length}</span>${bad ? " " + pill(`${bad} auffällig`, cs.some((c) => c.state === "crit") ? "rose" : "amber") : ""}</td></tr>` + cs.map(rowFn).join("");
  }).join("");
}
function svcSection({ id, title, ic, count, sub = "", rows, open = true, cls = "" }) {
  return `<details class="panel flush sp sv-sec ${cls}" data-keep="sv:${esc(id)}" ${open ? "open" : ""}><summary><span class="sp-title">${icon(ic)}<span>${title}</span> <span class="sv-n">(${count})</span></span>${sub ? `<span class="muted small sv-sub">${sub}</span>` : ""}${icon("chevron-down", "sp-chev")}</summary>
    <div class="table-wrap"><table class="sv-table"><thead><tr><th>Zustand</th><th>Dienst</th><th>Zusammenfassung</th><th class="spark-h" title="Verlauf der letzten 6 Stunden">6 Std.</th><th>Seit</th></tr></thead>
    <tbody>${rows}<tr class="sv-none" hidden><td colspan="5" class="muted small">Keine Treffer.</td></tr></tbody></table></div></details>`;
}
// svcList renders the device overview as a service list; st holds the checks of its attached
// devices, too (fullView), alerts their alerts.
function svcList(dv, st, alerts = []) {
  const checks = st.checks || [], hid = st.hidden || [];
  if (!checks.length && !hid.length && !(st.vanished || []).length) return checksView(dv, st);
  const f = svcFilter.get(dv.id) || { q: "", bad: false };
  const mon = checks.filter((c) => !isQuiet(c)), qu = checks.filter((c) => c.mode === "quiet"), nw = checks.filter(isNew);
  const van = st.vanished || [], off = hid.filter((h) => !h.pending).length;
  const nBad = checks.filter(svcBad).length;
  const open = new Map(alerts.filter((a) => !a.ended).map((a) => [alertUid(a, dv.id), a]));
  const row = (c) => svcRow(c, dv.id, open.get(ckUid(c))) + upsRows(c, dv.id);
  const tools = `<div class="sv-tools"><input type="search" data-svq data-fk="svq" value="${esc(f.q)}" placeholder="Dienste filtern …" aria-label="Dienste filtern" autocomplete="off">
    <div class="seg" role="group" aria-label="Nach Zustand filtern"><button type="button" data-svb="" data-fk="svb:0" aria-pressed="${!f.bad}">Alle</button><button type="button" data-svb="1" data-fk="svb:1" aria-pressed="${!!f.bad}">Auffällig${nBad ? ` (${nBad})` : ""}</button></div></div>`;
  const secs = [
    nw.length ? svcSection({ id: "new", title: "Neu gefunden", ic: "sparkles", count: nw.length, sub: "noch nicht übernommen – lösen keinen Alarm aus", rows: svcRows(nw, row), cls: "sv-new" }) : "",
    van.length ? svcSection({ id: "vanished", title: "Verschwunden", ic: "warn", count: van.length, sub: "meldet das Gerät nicht mehr", rows: svcRows(van, (v) => svcVanishedRow(v, dv.id)), cls: "sv-van" }) : "",
    mon.length ? svcSection({ id: "alert", title: "Überwachte Dienste", ic: "bell", count: mon.length, sub: "lösen bei Problemen Alarme aus", rows: svcRows(mon, row) }) : "",
    qu.length ? svcSection({ id: "quiet", title: "Nur Anzeige", ic: "eye", count: qu.length, sub: "werden aufgezeichnet, lösen aber keinen Alarm aus", rows: svcRows(qu, row) }) : "",
    hid.length ? svcSection({ id: "off", title: "Ausgeblendet", ic: "eye-off", count: off, sub: "werden nicht angezeigt und nicht aufgezeichnet", rows: svcRows(hid, svcHiddenRow), open: false }) : "",
  ].join("");
  return ckSummary(st, "list") + dvNotes(dv) + tools + secs;
}
// applySvFilter shows the rows matching the search words (all of them, in name, key, group or
// summary) and, with "Auffällig", only the checks that need a look; empty group headings hide.
function applySvFilter(root, f) {
  const words = lc(f.q).trim().split(/\s+/).filter(Boolean);
  qsa(".sv-sec", root).forEach((sec) => {
    let any = 0, gh = null, n = 0;
    const close = () => { if (gh) gh.hidden = n === 0; };
    qsa("tbody > tr", sec).forEach((tr) => {
      if (tr.classList.contains("sv-gh")) { close(); gh = tr; n = 0; return; }
      if (!tr.classList.contains("sv-row")) return;
      const show = words.every((w) => tr.dataset.q.includes(w)) && (!f.bad || tr.dataset.bad === "1");
      tr.hidden = !show;
      if (show) { n++; any++; }
    });
    close();
    const none = qs("tr.sv-none", sec);
    if (none) none.hidden = any > 0;
  });
}

// ---------- alerts of a device ----------
// dayLabel names the day of a time: "Heute", "Gestern" or "Di., 08.12.2026".
function dayLabel(ts) {
  const d = new Date(ts * 1000), t = new Date(), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const n = Math.round((day(t) - day(d)) / 864e5);
  return n === 0 ? "Heute" : n === 1 ? "Gestern" : d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
}
// alertSpan is the period of an alert below the heading of its first day: "06:05 – 06:25".
function alertSpan(a) {
  const hm = (ts) => fmtTime(ts).slice(-5);
  if (!a.ended) return `seit ${hm(a.started)}`;
  return `${hm(a.started)} – ${dayLabel(a.started) === dayLabel(a.ended) ? hm(a.ended) : fmtTime(a.ended)}`;
}
// An ended alert is shown as it was at its worst: a critical one often ends as a warning.
const alertWorst = (a) => (a.ended && a.crit_from ? { severity: "crit", message: a.crit_message } : a);
const alertWord = (a) => (a.check_key === "reach" ? "Offline" : alertWorst(a).severity === "crit" ? "Kritisch" : "Warnung");

// deviceAlertsTable shows alerts like the problems of the dashboard. opts.mode "open" and "acked" group
// the active alerts by state (offline, critical, warning), "all" is the history by day. device and
// check false leave out these columns; scroll keeps a long list inside the table; foot (the pages) goes below it.
function deviceAlertsTable(list, opts) {
  const now = nowSec(), mode = opts.mode || "all", hasDev = !!opts.device, hasCheck = opts.check !== false;
  const cols = [["st", "Status"], hasDev && ["dev", "Gerät"], hasCheck && ["name", "Dienst"], ["msg", "Meldung"],
    ...(mode === "all" ? [["when", "Zeit"], ["dur", "Dauer"]] : [["when", "Seit"]]), mode === "acked" && ["ack", "Quittiert"]].filter(Boolean);
  const line = (a) => {
    const off = a.check_key === "reach", href = checkPath(a.device_id, a.check_key), name = off ? "Gerät nicht erreichbar" : a.check_name || a.check_key;
    const label = esc(`${a.device_name} · ${off ? "Erreichbarkeit" : name}`), running = mode === "all" && !a.ended;
    const acked = a.acked_by ? `<div>${esc(a.acked_by)}</div><div class="t-sub">${esc(ackWhen(a))}</div>${ackNoteHTML(a)}` : "";
    const cell = {
      st: pill(alertWord(a), off || alertWorst(a).severity === "crit" ? "rose" : "amber", running, running),
      dev: `<b>${esc(a.device_name)}</b>`,
      name: `<a class="t-main row-main" href="${href}" data-go>${esc(name)}</a>`,
      msg: `<div class="ds-clamp" title="${esc(alertWorst(a).message || "")}">${esc(alertWorst(a).message || "")}</div>${mode === "all" && a.acked_by ? `<div class="t-sub">Quittiert von ${esc(a.acked_by)} am ${esc(fmtTime(a.acked_at, true))}</div>${ackNoteHTML(a)}` : ""}`,
      when: `<span title="${esc(`Beginn ${fmtTime(a.started, true)}${a.ended ? `, Ende ${fmtTime(a.ended, true)}` : ""}`)}">${esc(mode === "all" ? alertSpan(a) : fmtSince(a.started))}</span>`,
      dur: running ? `<b>läuft noch</b>` : esc(fmtUptime((a.ended || now) - a.started)),
      ack: `<span title="Quittiert am ${esc(fmtTime(a.acked_at, true))}">${acked}</span>`,
    };
    return `<tr${hasCheck ? ` class="row-link" data-href="${href}"` : ""}>${cols.map(([k, l]) => td(l, cell[k], "ds-" + k)).join("")}</tr>`;
  };
  const groups = mode === "all" ? groupBy(list, (a) => dayLabel(a.started)).map(([l, g]) => [l, "", g])
    : [["Offline", "error"], ["Kritisch", "error"], ["Warnung", "warning"]].map(([w, dot]) => [w, dot, list.filter((a) => alertWord(a) === w).sort((x, y) => y.started - x.started)]).filter(([, , g]) => g.length);
  const table = `<table class="dash-tab al-tab"><thead><tr>${cols.map(([k, l]) => `<th class="al-${k}">${l}</th>`).join("")}</tr></thead>
    ${groups.map(([l, dot, g]) => `<tbody><tr class="ds-group"><th colspan="${cols.length}" scope="rowgroup">${dot ? `<span class="sdot ${dot}" aria-hidden="true"></span>` : ""}${esc(l)}${dot ? ` <span class="muted">${g.length}</span>` : ""}</th></tr>${g.map(line).join("")}</tbody>`).join("")}</table>`;
  const foot = opts.foot || "";
  return `<div class="panel flush al-panel">${opts.scroll ? `<div class="dash-scroll al-scroll" tabindex="0" role="region" aria-label="Alarme">${table}</div>` : table}${foot}</div>`;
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
  return `<div class="exp-item">${head}
    <dl class="exp-dl"><dt>Was ist das?</dt><dd>${codeText(e.what, ctx)}</dd>${e.why ? `<dt>Warum ist das wichtig?</dt><dd>${codeText(e.why, ctx)}</dd>` : ""}</dl>
    ${(e.todo || []).length ? `<div class="exp-todo-h">Was tun?</div><ul class="exp-todo">${e.todo.map((x) => `<li>${codeText(x, ctx)}</li>`).join("")}</ul>` : ""}</div>`;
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
    const lvl = hits.some((h) => h.lvl === "crit") || c.state === "crit" || c.muted === "crit" ? "crit" : "warn";
    out += `<section class="panel exp exp-${lvl}" aria-label="Was bedeutet das?"><div class="panel-head"><div class="panel-title">${icon("info")} Was bedeutet das?</div></div>` +
      hits.map((h) => explainBlock(h.e, `<div class="exp-h"><b>${esc(instLabel(h.m.n, ""))}: ${esc(fmtVal(h.m.v, mUnit(h.m)))}</b> ${pill(h.lvl === "crit" ? "Kritisch" : "Warnung", h.lvl === "crit" ? "rose" : "amber")} <span class="muted small">${esc(thrText(h.t))}</span></div>`, ctx)).join("") +
      (checkExp ? explainBlock(checkExp, `<div class="exp-h"><b>${esc(checkExp.title)}</b> ${statePill(c.muted || c.state)}</div>`, ctx) : "") + `</section>`;
  }
  if (others.length) {
    out += `<details class="panel flush sp exp-more" data-keep="exp"><summary><span class="sp-title">${icon("info")} Was wird hier gemessen?</span><span class="muted small">${esc(others.map((o) => metricLabel(o.m.n)).join(", "))}</span>${icon("chevron-down", "sp-chev")}</summary>
      <div class="exp-more-body">${others.map((o) => explainBlock(o.e, `<div class="exp-h"><b>${esc(metricLabel(o.m.n))}</b> <span class="muted small">zurzeit ${esc(fmtVal(o.m.v, mUnit(o.m)))}</span></div>`, ctx)).join("")}</div></details>`;
  }
  return out;
}

// ---------- events of a rule for system logs ----------
const EV_LEVELS = [[1, "Kritisch"], [2, "Fehler"], [3, "Warnung"], [4, "Information"], [0, "Überwachung"]];
const LX_LEVELS = [[0, "Notfall"], [1, "Alarm"], [2, "Kritisch"], [3, "Fehler"], [4, "Warnung"], [5, "Hinweis"], [6, "Info"], [7, "Debug"]];
const evLinux = (e) => e.log === "journal" || e.log === "kernel";
const evLevelName = (l, linux) => ((linux ? LX_LEVELS : EV_LEVELS).find(([v]) => v === l) || [0, linux ? "Info" : "Information"])[1];
const evLevelPill = (l, linux) => pill(evLevelName(l, linux), linux ? (l <= 3 ? "rose" : l === 4 ? "amber" : "") : l === 1 || l === 2 ? "rose" : l === 3 ? "amber" : "");
const evFirstLine = (s) => String(s || "").trim().split(/\r?\n/)[0];
function eventTable(events) {
  return `<div class="table-wrap"><table class="resp ev-table"><thead><tr><th>Zeit</th><th>Quelle</th><th>Stufe</th><th>Meldung</th></tr></thead><tbody>
    ${events.map((e) => {
      const first = evFirstLine(e.msg), more = String(e.msg || "").trim() !== first, lx = evLinux(e);
      const sub = lx ? [e.log === "kernel" ? "Kernel" : "", e.unit || ""].filter(Boolean).join(" · ") || "Journal" : `ID ${int(e.id)} · ${e.log}`;
      const fk = esc([e.device_id, e.check_key, e.t, e.id, first].join("|")); // the event, however the list moves
      return `<tr>
      <td data-l="Zeit" class="nowrap">${esc(fmtTime(e.t))}<div class="t-sub">${esc(fmtAgo(e.t))}</div></td>
      <td data-l="Quelle"><span class="ev-src">${esc(e.src)}</span><div class="t-sub">${esc(sub)}</div></td>
      <td data-l="Stufe">${evLevelPill(e.lvl, lx)}</td>
      <td data-l="Meldung" class="ev-msg">${!e.msg ? '<span class="muted">—</span>' : more ? `<details data-keep="${fk}"><summary data-fk="msg:${fk}">${esc(first)}</summary><div class="ev-full">${esc(e.msg)}</div></details>` : esc(first)}</td>
    </tr>`;
    }).join("")}</tbody></table></div>`;
}
