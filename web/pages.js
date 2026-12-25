// PK95 Zentrale web UI: overview, customers, devices, alerts and events.
"use strict";

// ---------- shared blocks ----------
const SEV = { __proto__: null, info: ["Info", ""], warning: ["Warnung", "yellow"], critical: ["Kritisch", "red"] };
const agoShort = (ts) => fmtAgo(ts).replace(/^vor /, "");
// when: a time in words, the exact one as a hint.
const when = (ts) => (ts ? `<span class="pk-nowrap" data-pk-tip="${esc(fmtTime(ts, true))}">${esc(fmtAgo(ts))}</span>` : '<span class="pk-muted">nie</span>');
const allLink = (href, label = "Alle") => `<a class="pk-btn pk-btn--plain pk-btn--small" href="${esc(href)}" data-go>${esc(label)}</a>`;
const nothing = (text) => `<p class="pk-pad pk-muted">${esc(text)}</p>`;

function eventRow(ev, withSource = true, wide = false) {
  const at = `<time data-pk-tip="${esc(fmtTime(ev.ts, true))}">${esc(fmtTime(ev.ts))}</time>`;
  const src = !withSource ? "" : ev.instance_id ? `<a href="${instHref(ev.instance_id)}" data-go>${esc(ev.source)}</a>: ` : `${esc(ev.source)}: `;
  return `<li>${wide ? at : ""}<div class="pk-break--any">${src}${esc(ev.title)}${ev.body ? `<small>${esc(ev.body)}</small>` : ""}${wide ? "" : `<small>${at}</small>`}</div>${pill(...(SEV[ev.severity] || SEV.info))}</li>`;
}
// alertRow: one active alert of a customer (Übersicht, Alarme).
function alertRow(a, withInstance = true) {
  return `<li><div class="pk-break--any">${withInstance ? `<a href="${instHref(a.instance_id, "alerts")}" data-go>${esc(a.instance_name)}</a> · ` : ""}<b>${a.device_id ? deviceLink(a.instance_id, a.device_id, esc(a.device_name)) : esc(a.device_name)}</b>${a.check_name ? " · " + alertCheck(a) : ""}
      ${a.message ? `<small class="ze-msg">${esc(a.message)}</small>` : ""}<small><span data-pk-tip="Seit ${esc(fmtTime(a.started, true))}">${esc(fmtSince(a.started))}</span>${a.acked_by ? ` · quittiert von ${esc(a.acked_by)}` : ""}</small></div>${sevPill(a.severity)}</li>`;
}
// stat: a status card, filled with its colour only while there is something to it. attrs = href or data-…
const stat = (tag, attrs, ic, tone, n, word, sub = "") => `<${tag} class="pk-stat${tone && n ? ` pk-stat--${tone}` : ""}" ${attrs}>${icon(ic)}<b>${n}</b><span>${esc(word)}${sub ? `<small>${esc(sub)}</small>` : ""}</span></${tag}>`;

// instCard: status card of a customer (Übersicht).
function instCard(r) {
  const st = r.state, devs = int(r.devices), al = int(r.alerts);
  let msg = [];
  if (r.raw === "offline") msg = [r.last_seen ? `Keine Daten seit ${agoShort(r.last_seen)}${r.error ? ": " + r.error : ""}` : r.error || "Nicht erreichbar."];
  else if (st === "new") msg = [r.error || "Noch keine Daten empfangen."];
  else if ((r.problems || []).length) msg = [...r.problems.slice(0, 2), ...(r.problems.length > 2 ? [`und ${r.problems.length - 2} weitere`] : [])];
  return `<a class="pk-panel ze-card" href="${instHref(r.id)}" data-go>
    <span class="ze-card__head"><b class="pk-break--any">${esc(r.name)}</b>${iPill(st)}</span>
    ${msg.length ? `<span class="ze-card__msg">${msg.map((m) => `<span>${esc(m)}</span>`).join("")}</span>` : ""}
    ${devs ? countBar(r.counts) : ""}
    <span class="ze-card__foot"><span>${devs ? plural(devs, "Gerät", "Geräte") : "Keine Geräte"}${al ? ` · ${plural(al, "Alarm", "Alarme")}` : ""}</span><span>${esc(fmtAgo(r.last_seen))}</span></span></a>`;
}

// timelineBar: states of a customer over the last days (GET /api/instances/{id} → timeline).
// The worse, the higher; the words stand in the hint of a part and in the table below.
const TL_CLS = { __proto__: null, ok: "ok", warn: "warn", crit: "crit", offline: "off", maintenance: "maint" };
function timelineBar(segs, from, to) {
  const span = Math.max(1, to - from), days = [];
  for (let d = new Date(from * 1000); d.getTime() / 1000 <= to; d.setDate(d.getDate() + 1)) {
    const m = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000;
    if (m >= from) days.push(m);
  }
  const at = (t) => ((100 * (t - from)) / span).toFixed(3);
  const word = (s) => (ISTATES[s.state] || ISTATES.unknown)[0];
  return `<div class="ze-time" role="img" aria-label="Zustand der letzten 7 Tage">
      <div class="ze-time__bar">${(segs || []).map((s) => `<span class="ze-s-${TL_CLS[s.state] || "none"}" style="--at:${at(s.from)}%;--len:${Math.max((100 * (s.to - s.from)) / span, 0.15).toFixed(3)}%" data-pk-tip="${esc(`${word(s)}: ${fmtTime(s.from)} bis ${fmtTime(s.to)} (${fmtDur(s.from, s.to)})`)}"></span>`).join("")}</div>
      <div class="ze-time__axis">${days.map((m) => `<span style="--at:${at(m)}%">${new Date(m * 1000).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })}</span>`).join("")}</div></div>
    <ul class="pk-legend ze-legend">${[["ok", "OK"], ["warn", "Warnung"], ["crit", "Kritisch"], ["off", "Offline"], ["maint", "Wartung"], ["none", "Keine Daten"]].map(([k, l]) => `<li class="ze-s-${k}">${l}</li>`).join("")}</ul>
    <details data-keep="timeline"><summary class="pk-link">Als Tabelle zeigen</summary><div class="ze-scroll">${tableWrap(th("Zustand") + th("Beginn") + th("Dauer", "pk-table__num"),
    [...(segs || [])].reverse().map((s) => `<tr><td>${iPill(s.state)}</td><td data-label="Beginn" class="pk-nowrap">${esc(fmtTime(s.from))}</td><td data-label="Dauer" class="pk-table__num">${esc(fmtDur(s.from, s.to))}</td></tr>`).join(""))}</div></details>`;
}
const fmtAvail = (v) => (isNum(v) && v >= 0 ? (v >= 99.995 ? "100" : fmtNum(v, v >= 99 ? 2 : 1)) + NNBSP + "%" : "—");
const avail = (v) => { const c = !isNum(v) || v < 0 || v >= 99.9 ? "" : v >= 99 ? "ze-yellow" : "ze-red"; return c ? `<b class="${c}">${fmtAvail(v)}</b>` : fmtAvail(v); };

// ---------- overview ----------
// status cards of the customers; the last two only while there are any
const STATS = [
  ["ok", "check", "OK", "green", "in Ordnung"], ["warn", "warn", "Warnung", "yellow", "beobachten"], ["crit", "x", "Kritisch", "red", "mit Fehler"], ["offline", "power", "Offline", "red", "keine Daten"],
  ["maintenance", "wrench", "Wartung", "yellow", "geplant"], ["new", "clock", "Neu", "", "wartet auf Daten"],
];
const addBtn = (attr = "data-add") => `<button class="pk-btn" type="button" ${attr} data-adm>${icon("plus")} Kunde anlegen</button>`;

PAGES["/"] = async (el, token) => {
  const draw = async (fresh) => {
    const r = fresh || Date.now() - state.ovAt > 5000 || !state.ov ? await loadOverview() : state.ov;
    if (token !== pageToken) return;
    keepView(el, () => { el.innerHTML = view(r); });
    qsa("[data-add], [data-add2]", el).forEach((b) => b.onclick = () => instanceForm(null));
    qs("[data-refresh]", el).onclick = (e) => run(e.currentTarget, () => draw(true));
  };
  const view = (r) => {
    const list = r.instances || [], alerts = r.alerts || [], c = r.counts || {}, dv = r.devices || {};
    const head = pageHead("Übersicht", `Stand ${fmtTime(Math.floor(state.ovAt / 1000))}, aktualisiert sich von selbst`,
      `<button class="pk-btn pk-btn--plain" type="button" data-refresh>${icon("refresh")} Aktualisieren</button>${list.length ? addBtn() : ""}`);
    if (!list.length) return head + empty("Noch keine Kunden", "Jeder Kunde hat seinen eigenen PK95-Monitoring-Container. Die Zentrale zeigt alle Kunden, Geräte und Alarme zusammen und meldet, wenn ein Container schweigt.", addBtn("data-add2"), "apps") +
      panel("So kommen die Daten an", `<ol class="ze-steps">
          <li><b>Push (empfohlen)</b> Der Container schickt seine Daten selbst, auch hinter einer Firewall beim Kunden. Den Kunden hier anlegen, dann im Container unter „Einstellungen“, „API-Zugriff“ (früher „Schnittstellen“), „Zentrale“ die angezeigte URL und den Token eintragen.</li>
          <li><b>Abruf</b> Die Zentrale holt die Daten über die API des Containers. Dort unter „Einstellungen“, „API-Zugriff“ (früher „Schnittstellen“) einen API-Token erstellen und hier mit der Adresse eintragen.</li>
          <li><b>Benachrichtigungen</b> Unter <a href="/settings#notify" data-go>Einstellungen</a> einrichten. Die Zentrale meldet vor allem, wenn ein Container nicht mehr erreichbar ist.</li></ol>`);
    const off = int(c.offline), crit = int(c.crit), warn = int(c.warn);
    const bad = list.filter((x) => ["offline", "crit", "warn"].includes(x.state)).sort(byIState);
    const badText = (x) => x.state === "offline" ? (x.last_seen ? `keine Daten seit ${agoShort(x.last_seen)}` : x.error || "nicht erreichbar") : (x.problems || [])[0] || ISTATES[x.state][0];
    const notice = !bad.length ? callout("green", "Alles in Ordnung", `Alle Kunden melden sich, kein Gerät ist auffällig.${int(c.new) ? ` ${int(c.new) === 1 ? "Ein Kunde wartet" : `${int(c.new)} Kunden warten`} noch auf die ersten Daten.` : ""}`)
      : callout(off || crit ? "red" : "yellow", [off ? `${plural(off, "Kunde", "Kunden")} offline` : "", crit ? `${plural(crit, "Kunde", "Kunden")} kritisch` : "", warn ? `${plural(warn, "Kunde", "Kunden")} mit Warnung` : ""].filter(Boolean).join(", "),
        `<ul class="pk-bullets">${bad.slice(0, 6).map((x) => `<li><a href="${instHref(x.id)}" data-go>${esc(x.name)}</a>: ${esc(badText(x))}</li>`).join("")}${bad.length > 6 ? `<li>und ${bad.length - 6} weitere</li>` : ""}</ul>`,
        `<a class="pk-btn pk-btn--plain" href="/instances?state=bad" data-go>Kunden ansehen</a>`);
    const open = alerts.filter((a) => !a.acked_by);
    const devTotal = Object.entries(dv).filter(([k]) => k !== "disabled").reduce((a, [, n]) => a + int(n), 0);
    const stats = `<div class="pk-stats"><section><h2>${plural(list.length, "Kunde", "Kunden")}</h2><div>${STATS.filter(([k], i) => i < 4 || int(c[k])).map(([k, ic, l, t, sub]) => stat("a", `href="/instances?state=${k}" data-go`, ic, t, int(c[k]), l, sub)).join("")}</div></section>
      <section><h2>Bei allen Kunden</h2><div>${stat("a", `href="/devices" data-go`, "server", "", devTotal, devTotal === 1 ? "Gerät" : "Geräte", "überwacht")}${stat("a", `href="/alerts" data-go`, "bell", open.some((a) => a.severity === "crit") ? "red" : "yellow", open.length, open.length === 1 ? "Alarm" : "Alarme", "offen")}</div></section></div>`;
    const groups = groupBy([...list].sort(byName), (x) => x.group || "").sort(([a], [b]) => (a === "") - (b === "") || a.localeCompare(b, "de"));
    const cards = groups.map(([g, items]) => `<section class="pk-stack"><div class="ze-group"><h2 class="pk-panel__title">${esc(g || (groups.length > 1 ? "Ohne Ordner" : "Kunden"))} <span class="pk-muted">${items.length}</span></h2>${allLink("/instances" + (groups.length > 1 ? "?group=" + enc(g || "-") : ""), "Als Liste")}</div>
        <div class="ze-cards">${items.sort(byIState).map(instCard).join("")}</div></section>`).join("");
    return head + notice + stats + `<div class="ze-cols"><div class="pk-stack">${cards}</div><div class="pk-stack">
        ${panel("Offene Alarme", open.length ? `<ul class="pk-list">${open.slice(0, 12).map((a) => alertRow(a)).join("")}</ul>` : nothing(alerts.length ? "Alle Alarme sind quittiert." : "Kein Kunde meldet einen Alarm."), { flush: true, count: open.length, actions: allLink("/alerts"), foot: open.length > 12 ? `und ${open.length - 12} weitere` : "" })}
        ${panel("Ereignisse", (r.events || []).length ? `<ul class="pk-list">${r.events.map((e) => eventRow(e)).join("")}</ul>` : nothing("Noch keine Ereignisse."), { flush: true, actions: allLink("/events") })}</div></div>`;
  };
  el.innerHTML = pageHead("Übersicht") + loadingPanel();
  await draw(false);
  every(15000, token, () => draw(false));
};

// ---------- customers ----------
const IFILTERS = [["", "Alle Zustände"], ["bad", "Mit Problemen"], ["offline", "Offline"], ["crit", "Kritisch"], ["warn", "Warnung"], ["ok", "OK"], ["maintenance", "Wartung"], ["new", "Wartet auf Daten"], ["disabled", "Deaktiviert"]];
const stateMatch = (f, s) => !f || (f === "bad" ? ["offline", "crit", "warn"].includes(s) : f === s);

PAGES["/instances"] = async (el, token) => {
  const p = new URLSearchParams(location.search);
  const f = { q: p.get("q") || "", state: p.get("state") || "", group: p.get("group") || "" };
  let rows = [];
  const alertsCell = (x) => {
    const crit = int(x.crit), warn = int(x.alerts) - crit - int(x.acked);
    if (!int(x.alerts)) return NONE;
    return [crit ? pill(`${crit} kritisch`, "red") : "", warn > 0 ? pill(`${warn} Warnung`, "yellow") : "", int(x.acked) ? `<small>${int(x.acked)} quittiert</small>` : ""].filter(Boolean).join(" ");
  };
  const row = (x) => `<tr data-href="${instHref(x.id)}">
      <td class="pk-break--any"><a href="${instHref(x.id)}" data-go><b>${esc(x.name)}</b></a>${x.group ? ` <span class="pk-tag">${esc(x.group)}</span>` : ""}<small>${x.raw === "offline" || x.error ? `<span class="ze-red">${esc(x.error || "Keine Daten mehr")}</span>` : esc((x.problems || [])[0] || (x.remote && x.remote !== x.name ? x.remote : ""))}</small><small class="pk-alt-1280">Letzte Daten ${esc(fmtAgo(x.last_seen))}</small></td>
      <td data-label="Zustand" data-value="${9 - (IRANK[x.state] ?? 0)}">${iPill(x.state)}</td>
      <td data-label="Geräte" data-value="${int(x.devices)}" class="ze-counts">${int(x.devices) ? `${countBar(x.counts)}<small>${checksSummary(x.counts)}</small>` : NONE}</td>
      <td data-label="Alarme" data-value="${int(x.crit) * 1000 + int(x.alerts)}" class="ze-badges">${alertsCell(x)}</td>
      <td data-label="Erreichbar" data-value="${isNum(x.avail_30d) ? Math.round(x.avail_30d * 1000) : -1}" class="pk-table__num pk-col-1440">${avail(x.avail_30d)}</td>
      <td data-label="Alarme 30 T." data-value="${int(x.alerts_30d)}" class="pk-table__num pk-col-1440">${int(x.alerts_30d) || NONE}</td>
      <td data-label="Verbindung" class="pk-col-1440 pk-nowrap">${esc(MODE_LABELS[x.mode] || x.mode)}<small>alle ${int(x.interval)} Min.${x.version ? ` · v${esc(x.version)}` : ""}</small></td>
      <td data-label="Letzte Daten" data-value="${int(x.last_seen)}" class="pk-col-1280">${when(x.last_seen)}</td></tr>`;
  const draw = () => {
    const groups = [...new Set(rows.map((x) => x.group).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de"));
    const q = f.q.trim().toLowerCase();
    const list = rows.filter((x) => stateMatch(f.state, x.state) && (!f.group || (f.group === "-" ? !x.group : x.group === f.group || x.group.startsWith(f.group + "/")))
      && (!q || [x.name, x.remote, x.group, x.url].some((v) => String(v || "").toLowerCase().includes(q)))).sort(byIState);
    setOptions(qs("[data-gsel]", el), [["", "Alle Ordner"], ["-", "Ohne Ordner"], ...groups.map((g) => [g, g])], f.group);
    redraw(qs("[data-list]", el), !rows.length ? `<div class="pk-pad">${empty("Noch keine Kunden", "Trag deinen ersten Kunden mit seinem PK95-Monitoring-Container ein.", addBtn("data-add2"), "apps")}</div>`
      : !list.length ? `<div class="pk-pad">${empty("Keine Treffer", "Such nach etwas anderem oder ändere den Filter.", "", "search")}</div>`
        : tableWrap(sortTh("Kunde") + sortTh("Zustand") + sortTh("Geräte") + sortTh("Alarme") + `<th class="pk-table__num pk-col-1440"><button type="button" data-pk-tip="Anteil der letzten 30 Tage, in dem sich der Container gemeldet hat">Erreichbar</button></th>` + sortTh("Alarme 30 T.", "pk-table__num pk-col-1440") + sortTh("Verbindung", "pk-col-1440") + sortTh("Letzte Daten", "pk-col-1280"),
          list.map(row).join("")));
    qs("[data-count]", el).textContent = `${list.length === rows.length ? "" : `${list.length} von `}${plural(rows.length, "Kunde", "Kunden")}`;
    const b = qs("[data-add2]", el);
    if (b) b.onclick = () => instanceForm(null);
    setQuery("/instances", f);
  };
  const load = async () => { const r = await GET("/api/instances?stats=1"); if (token !== pageToken) return; rows = r.instances || []; draw(); };
  el.innerHTML = pageHead("Kunden", "Jeder Kunde hat seinen eigenen PK95-Monitoring-Container.", addBtn()) +
    panel("Alle Kunden", `<div data-list>${nothing("Wird geladen")}</div>`, { flush: true, foot: "<span data-count></span>",
      actions: `<div class="pk-filters">${selectBox("data-ssel", "Zustand", IFILTERS, f.state)}${selectBox("data-gsel", "Ordner", [["", "Alle Ordner"]], "")}${searchBox("data-q", f.q)}</div>` });
  qs("[data-add]", el).onclick = () => instanceForm(null);
  qs("[data-q]", el).oninput = (e) => { f.q = e.target.value; draw(); };
  qs("[data-ssel]", el).onchange = (e) => { f.state = e.target.value; draw(); };
  qs("[data-gsel]", el).onchange = (e) => { f.group = e.target.value; draw(); };
  await load();
  every(15000, token, load);
};

// ---------- add / edit a customer ----------
function instanceForm(inst, done) {
  const isNew = !inst;
  const v = inst || { mode: "push", interval: 0, enabled: true };
  const groups = [...new Set(((state.ov && state.ov.instances) || []).map((x) => x.group).filter(Boolean))].sort();
  return formDialog({
    title: isNew ? "Kunde anlegen" : `${v.name} bearbeiten`, button: isNew ? "Anlegen" : "Speichern",
    fields: [
      { name: "mode", label: "Wie kommen die Daten an?", type: "radio", value: v.mode, options: [
        ["push", "Push vom Container", "Der Container schickt seine Daten selbst, auch hinter Firewall und NAT. Du bekommst gleich URL und Token für den Container."],
        ["pull", "Abruf durch die Zentrale", "Die Zentrale fragt die API des Containers ab. Dafür braucht sie einen API-Token."]] },
      { name: "name", label: "Name", value: v.name, placeholder: "Name aus dem Container", hint: "Leer lassen, dann kommt er beim ersten Kontakt aus dem Container." },
      { name: "group", label: "Ordner", value: v.group, list: "dl-groups", placeholder: "z. B. Kunden/Nord", hint: "Ein Schrägstrich trennt die Ebenen." },
      { name: "alias", label: "Kürzel für anonyme Dashboards", value: v.alias, placeholder: v.number ? `Kunde ${int(v.number)}` : "Kunde und laufende Nummer", hint: "Steht dort statt des Namens. Nichts eintragen, was den Kunden verrät." },
      { name: "interval", label: "Intervall in Minuten", type: "number", min: 1, max: 60, value: v.interval || "", placeholder: "Push 5, Abruf 1", hint: "Bei Push wie im Container eingestellt. Nach drei verpassten Intervallen, mindestens 5 Minuten, gilt der Kunde als offline." },
      { name: "url", label: "Adresse des Containers", required: true, value: v.url, mono: true, wide: true, placeholder: "https://monitor.kunde.example:8443", hint: "Ohne /api am Ende." },
      { name: "api_token", label: "API-Token", required: !v.has_api_token, type: "password", mono: true, wide: true, placeholder: v.has_api_token ? "unverändert" : "pk95_…", hint: v.has_api_token ? "Gespeichert. Leer lassen, um ihn zu behalten." : "Im Container unter „Einstellungen“, „API-Zugriff“ erstellen." },
      { name: "fingerprint", label: "Fingerabdruck des Zertifikats (SHA-256)", value: v.fingerprint, mono: true, wide: true, placeholder: "leer: das Zertifikat muss gültig sein", hint: "Für das selbst signierte Zertifikat des Containers. „Verbindung testen“ zeigt ihn an." },
      { name: "insecure", label: "Jedes Zertifikat annehmen", type: "checkbox", value: v.insecure, wide: true, hint: "Nicht empfohlen: Die Zentrale merkt dann nicht, wenn sich jemand dazwischenschaltet." },
      { type: "html", name: "probe", wide: true, html: `<div><button class="pk-btn pk-btn--plain" type="button" data-probe>${icon("signal")} Verbindung testen</button></div><div data-probe-out></div>` },
      { name: "notes", label: "Notizen", type: "textarea", value: v.notes, wide: true, rows: 2, placeholder: "Ansprechpartner, Standort, Besonderheiten" },
      ...(isNew ? [] : [
        { name: "enabled", label: "Aktiv", type: "checkbox", value: v.enabled !== false, hint: "Aus: keine Abrufe, Push wird abgelehnt, nicht in Übersicht und Summen." },
        { name: "no_alerts", label: "Keine Benachrichtigungen der Zentrale", type: "checkbox", value: v.no_alerts, hint: "Ausfall und Alarme dieses Kunden werden nur angezeigt." }]),
    ],
    extra: `<datalist id="dl-groups">${groups.map((g) => `<option value="${esc(g)}">`).join("")}</datalist>`,
    submit: async (vals) => {
      const body = { name: vals.name, alias: vals.alias, group: vals.group, notes: vals.notes, mode: vals.mode, interval: vals.interval || 0, url: vals.url, api_token: vals.api_token,
        fingerprint: vals.fingerprint, insecure: vals.insecure };
      if (!isNew) { body.enabled = vals.enabled; body.no_alerts = vals.no_alerts; }
      const r = isNew ? await POST("/api/instances", body) : await PUT(`/api/instances/${enc(v.id)}`, body);
      state.ovAt = 0;
      toast(isNew ? "Kunde angelegt." : "Gespeichert.");
      if (done) done(r.instance);
      else if (isNew) go(instHref(r.instance.id));
      if (r.token) setTimeout(() => pushSetupDialog(r.instance, r.token, r.push_url), 0);
    },
    onMount: (dlg) => {
      const pullOnly = ["url", "api_token", "fingerprint", "insecure", "probe"];
      const sync = () => {
        const mode = (qs('[name="mode"]:checked', dlg) || {}).value;
        pullOnly.forEach((n) => { const x = qs(`[data-field="${n}"]`, dlg); if (x) x.hidden = mode !== "pull"; });
      };
      qsa('[name="mode"]', dlg).forEach((x) => x.onchange = sync);
      sync();
      const out = qs("[data-probe-out]", dlg);
      qs("[data-probe]", dlg).onclick = (e) => run(e.currentTarget, async () => {
        const vals = formValues(qs("form", dlg));
        out.innerHTML = "";
        const r = await POST("/api/instances/probe", { id: v.id || "", url: vals.url, api_token: vals.api_token, fingerprint: vals.fingerprint, insecure: vals.insecure });
        const cert = r.cert;
        const certTxt = cert ? kv([["Zertifikat", `${esc(cert.subject || "—")} ${cert.trusted ? pill("Gültig", "green") : pill("Selbst signiert", "yellow")}`],
          ["Fingerabdruck", `<span class="pk-mono pk-break--any">${esc(cert.fingerprint)}</span>`], cert.not_after && ["Gültig bis", esc(fmtTime(cert.not_after, true))]]) : "";
        const take = cert && !cert.trusted && cert.fingerprint !== vals.fingerprint ? `<button class="pk-btn pk-btn--plain" type="button" data-take>Fingerabdruck übernehmen</button>` : "";
        out.innerHTML = r.ok
          ? callout("green", "Verbindung klappt", `${esc(r.instance || "PK95 Monitoring")}, Version ${esc(r.version || "—")}, ${plural(int(r.devices), "Gerät", "Geräte")}, ${plural(int(r.alerts), "aktiver Alarm", "aktive Alarme")}${certTxt}`, take)
          : callout("red", "Keine Verbindung", esc(r.error) + certTxt, take);
        const t = qs("[data-take]", out);
        if (t) t.onclick = () => { qs('[name="fingerprint"]', dlg).value = cert.fingerprint; qs('[name="insecure"]', dlg).checked = false; dlg.dataset.dirty = "1"; t.remove(); toast("Fingerabdruck übernommen. Bitte noch einmal testen."); };
        if (r.ok && !vals.name && r.instance) qs('[name="name"]', dlg).placeholder = r.instance;
      });
    },
  });
}

// pushSetupDialog shows URL and token for the container's settings (the token only once).
function pushSetupDialog(inst, token, url) {
  const local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(url);
  const part = (label, text) => `<div class="pk-field"><span class="pk-label">${label}</span>${codeBlock(text)}</div>`;
  const d = openDialog(dialogHTML({
    title: "Im Container eintragen",
    body: `<p>Im PK95 Monitoring von ${esc(inst.name || "diesem Kunden")} unter „Einstellungen“, „API-Zugriff“, „Zentrale“ das Senden einschalten und eintragen:</p>
      ${part("URL der Zentrale", url)}${part("Token", token)}${part("Alle (Minuten)", String(inst.interval || 5))}
      ${callout("yellow", "Token jetzt kopieren", "Er wird nur dieses eine Mal angezeigt. Einen neuen gibt es beim Kunden unter „Verbindung“.")}
      ${local ? callout("red", "Adresse prüfen", "Die URL zeigt auf diesen Rechner. Trag unter „Einstellungen“, „Allgemein“ die Adresse ein, unter der die Container die Zentrale erreichen.") : ""}`,
    foot: `<button class="pk-btn" type="button" data-pk-close>Fertig</button>`,
  }));
  qs(".pk-dialog__foot button", d).focus();
}

async function deleteInstance(r, done) {
  if (!(await confirmDialog({ title: `${r.name} löschen?`, text: "Verlauf, Messwerte und Alarme dieses Kunden werden entfernt. Der Container selbst bleibt, wie er ist. Schalte dort die Zentrale aus, sonst wird sein Push abgelehnt." }))) return;
  await run(null, async () => { await DEL(`/api/instances/${enc(r.id)}`); state.ovAt = 0; toast("Kunde gelöscht."); if (done) done(); });
}

function maintenanceDialog(r, done) {
  const opts = [["1", "1 Stunde"], ["4", "4 Stunden"], ["24", "1 Tag"], ["72", "3 Tage"], ["168", "1 Woche"]];
  const active = r.maintenance_until > nowSec();
  formDialog({
    title: active ? "Wartung ändern" : "Wartung eintragen", cls: "",
    text: `Während der Wartung meldet die Zentrale für ${esc(r.name)} weder Ausfälle noch Alarme.${active ? ` Sie läuft bis ${esc(fmtTime(r.maintenance_until, true))}.` : ""}`,
    fields: [{ name: "hours", label: "Dauer ab jetzt", type: "select", value: "4", options: opts, wide: true }],
    extraButtons: active ? `<button class="pk-btn pk-btn--plain" type="button" data-end>Wartung beenden</button>` : "",
    submit: async (v) => { await POST(`/api/instances/${enc(r.id)}/maintenance`, { until: nowSec() + Number(v.hours) * 3600 }); toast("Wartung eingetragen."); done(); },
    onMount: (d) => { const b = qs("[data-end]", d); if (b) b.onclick = () => run(b, async () => { await POST(`/api/instances/${enc(r.id)}/maintenance`, { until: 0 }); d.close(); toast("Wartung beendet."); done(); }); },
  });
}

// alertsTable: alerts with customer, start and duration.
function alertsTable(list, withInstance = true) {
  if (!list.length) return nothing("Keine Alarme.");
  const inst = (a) => `<a href="${instHref(a.instance_id, "alerts")}" data-go>${esc(a.instance_name)}</a>`;
  return tableWrap(sortTh("Gerät und Check") + (withInstance ? sortTh("Kunde", "pk-col-1280") : "") + sortTh("Stufe") + th("Meldung", "pk-col-1280") + sortTh("Beginn") + sortTh("Dauer", "pk-table__num"),
    list.map((a) => `<tr><td class="pk-break--any"><b>${a.device_id ? deviceLink(a.instance_id, a.device_id, esc(a.device_name)) : esc(a.device_name)}</b>${a.check_name ? " · " + alertCheck(a) : ""}${withInstance ? `<small class="pk-alt-1280">${inst(a)}</small>` : ""}<small class="pk-alt-1280">${esc(a.message || "")}</small>${a.acked_by ? `<small>quittiert von ${esc(a.acked_by)}</small>` : ""}</td>
      ${withInstance ? `<td data-label="Kunde" class="pk-col-1280 pk-break--any">${inst(a)}</td>` : ""}
      <td data-label="Stufe">${sevPill(a.severity)}</td>
      <td data-label="Meldung" class="pk-col-1280 pk-break--any">${esc(a.message || "")}</td>
      <td data-label="Beginn" data-value="${int(a.started)}" class="pk-nowrap">${esc(fmtTime(a.started))}</td>
      <td data-label="Dauer" data-value="${a.ended ? int(a.ended - a.started) : 1e9}" class="pk-table__num">${a.ended ? esc(fmtDur(a.started, a.ended)) : "offen"}</td></tr>`).join(""));
}

// deviceTable: devices of one customer or of all.
function deviceTable(list, inst) {
  const cust = (d) => `<a href="${instHref(d.instance_id, "devices")}" data-go>${esc(d.instance_name)}</a>${["offline", "maintenance"].includes(d.instance_state) ? " " + iPill(d.instance_state) : ""}`;
  const type = (d) => esc(TYPE_LABELS[d.type] || d.type);
  return tableWrap(sortTh("Gerät") + (inst ? "" : sortTh("Kunde", "pk-col-800")) + sortTh("Zustand") + sortTh("Typ", "pk-col-1280") + (inst ? sortTh("Ordner", "pk-col-1440") : "") + th("Checks", "pk-col-800") + sortTh("Letzter Kontakt", "pk-col-1280"),
    list.map((d) => `<tr>
      <td class="pk-break--any"><b>${deviceLink(inst || d.instance_id, d.id, esc(d.name))}</b>${d.host && d.host !== d.name ? `<small class="pk-mono">${esc(d.host)}</small>` : ""}${d.message ? `<small${devState(d) === "crit" ? ' class="ze-red"' : ""}>${esc(d.message)}</small>` : ""}${inst ? "" : `<small class="pk-alt-800">${cust(d)}</small>`}<small class="pk-alt-1280">${type(d)}, zuletzt ${esc(fmtAgo(d.last_seen))}</small><small class="pk-alt-800">${checksSummary(d.checks)}</small></td>
      ${inst ? "" : `<td data-label="Kunde" class="pk-col-800 pk-break--any">${cust(d)}</td>`}
      <td data-label="Zustand" data-value="${9 - RANK[devState(d)]}">${statePill(devState(d))}</td>
      <td data-label="Typ" class="pk-col-1280">${type(d)}</td>
      ${inst ? `<td data-label="Ordner" class="pk-col-1440 pk-break--any">${d.group ? esc(d.group) : NONE}</td>` : ""}
      <td data-label="Checks" class="pk-col-800">${checksSummary(d.checks)}</td>
      <td data-label="Letzter Kontakt" data-value="${int(d.last_seen)}" class="pk-col-1280">${when(d.last_seen)}</td></tr>`).join(""));
}
const deviceMatch = (d, q) => !q || [d.name, d.host, d.group, d.message, d.instance_name].some((x) => String(x || "").toLowerCase().includes(q));

// ---------- a customer ----------
const ITABS = [["overview", "Übersicht"], ["devices", "Geräte"], ["alerts", "Alarme"], ["thresholds", "Schwellwerte"], ["connection", "Verbindung"]];

PAGES["/instances/:id"] = async (el, token) => {
  const id = decodeURIComponent(location.pathname.split("/")[2]);
  let data = null;
  let tab = ITABS.some(([k]) => k === location.hash.slice(1)) ? location.hash.slice(1) : "overview";
  const devFilter = { q: "", state: "" };
  const setTab = (k) => { tab = k; history.replaceState({}, "", location.pathname + (k === "overview" ? "" : "#" + k)); draw(); };

  const headHTML = () => {
    const { instance: inst, row: r } = data;
    const actions = [
      monUrl(r.url) ? containerLink(r.url, "/", `${icon("external")} Monitoring öffnen`, "pk-btn pk-btn--plain") : "",
      inst.mode === "pull" ? `<button class="pk-btn pk-btn--plain" type="button" data-pull data-op>${icon("refresh")} Jetzt abrufen</button>` : "",
      `<button class="pk-btn pk-btn--plain" type="button" data-board data-op>${icon("chart")} Dashboard</button>`,
      `<button class="pk-btn pk-btn--plain" type="button" data-maint data-op>${icon("wrench")} Wartung</button>`,
      `<button class="pk-btn" type="button" data-edit data-adm>${icon("pencil")} Bearbeiten</button>`,
    ].join("");
    const sub = [r.remote && r.remote !== r.name ? `Im Container: ${esc(r.remote)}` : "", r.group ? esc(r.group) : "",
      `${esc(MODE_LABELS[r.mode])} alle ${int(r.interval)} Min.`, r.last_seen ? `letzte Daten ${esc(fmtAgo(r.last_seen))}` : "noch keine Daten"].filter(Boolean).join(" · ");
    let notice = "";
    if (!inst.enabled) notice = callout("", "Deaktiviert", "Keine Abrufe, Push wird abgelehnt, nicht in Übersicht und Summen.");
    else {
      if (r.state === "maintenance") notice += callout("yellow", "Wartung", `Bis ${esc(fmtTime(r.maintenance_until, true))} meldet die Zentrale nichts zu diesem Kunden.`);
      if (r.raw === "offline") notice += callout("red", "Der Kunde ist offline", `${r.last_seen ? `Letzte Daten ${esc(fmtAgo(r.last_seen))} (${esc(fmtTime(r.last_seen, true))}).` : "Noch nie Daten erhalten."} ${r.error ? esc(r.error) : inst.mode === "push" ? "Läuft der Container? Stehen dort unter „Einstellungen“, „API-Zugriff“, „Zentrale“ noch URL und Token?" : ""}`);
      else if (r.error) notice += callout("yellow", "Der letzte Abruf ist fehlgeschlagen", esc(r.error));
      if (r.raw === "new" && inst.mode === "push") notice += callout("", "Wartet auf die ersten Daten", `Im Container unter „Einstellungen“, „API-Zugriff“, „Zentrale“ die URL <span class="pk-mono pk-break--any">${esc(data.push_url)}</span> und den Push-Token eintragen, der mit <span class="pk-mono">${esc(inst.token_prefix || "pk95z_")}</span> beginnt. Einen neuen Token gibt es unter „Verbindung“.`);
    }
    return pageHead(`<span class="pk-break--any">${esc(r.name)}</span> ${iPill(r.state)}`, sub, actions, ["/instances", "Kunden"]) + notice;
  };
  const draw = () => {
    const { instance: inst, row: r } = data, sum = data.status.summary || null;
    if (!qs("[data-head]", el)) {
      el.innerHTML = `<div class="pk-stack" data-head></div><div data-tabs></div><div class="pk-stack" data-pane></div>`;
      qs("[data-tabs]", el).innerHTML = tabBar("Bereiche", ITABS, tab, (k) => ` <span data-n="${k}"></span>`);
      bindTabs(qs("[data-tabs]", el), setTab);
    }
    const head = qs("[data-head]", el), pane = qs("[data-pane]", el);
    keepView(head, () => { head.innerHTML = headHTML(); });
    qsa("[data-n]", el).forEach((x) => { const n = int(x.dataset.n === "alerts" ? r.alerts : x.dataset.n === "devices" ? r.devices : 0); x.textContent = n || ""; });
    qsa("[data-tab]", el).forEach((b) => { const on = b.dataset.tab === tab; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; });
    qs("[data-edit]", el).onclick = () => instanceForm(inst, () => load());
    qs("[data-board]", el).onclick = (e) => run(e.currentTarget, async () => {
      const mine = ((await GET("/api/dashboards")).dashboards || []).find((b) => b.scope === "instances" && b.instances.length === 1 && b.instances[0] === id);
      if (mine) go("/dashboards/" + enc(mine.id)); else await newBoard({ name: r.name, scope: "instances", instances: [id] });
    });
    qs("[data-maint]", el).onclick = () => maintenanceDialog(r, () => load());
    const pb = qs("[data-pull]", el);
    if (pb) pb.onclick = () => run(pb, async () => { try { await POST(`/api/instances/${enc(id)}/pull`); toast("Abgerufen."); } finally { await load(); } });
    const same = pane.dataset.tab === tab;
    pane.dataset.tab = tab;
    if (tab === "overview") keepView(pane, () => paneOverview(pane, r, sum));
    else if (tab === "devices") paneDevices(pane, r, sum, same);
    else if (tab === "alerts") paneAlerts(pane, r);
    else if (tab === "connection") paneConnection(pane, inst, r, data.status);
    else if (!same) paneThresholds(pane, inst, () => token === pageToken && tab === "thresholds", load).catch((e) => { pane.innerHTML = callout("red", "Die Schwellwerte konnten nicht geladen werden", esc(e.message)); });
  };

  const paneOverview = (pane, r, sum) => {
    const c = r.counts || {}, now = nowSec();
    const stats = [["ok", "check", "OK", "green", "in Ordnung"], ["warn", "warn", "Warnung", "yellow", "beobachten"], ["crit", "x", "Kritisch", "red", "mit Fehler"], ["unknown", "info", "Unbekannt", "", "ohne Werte"], ["maintenance", "wrench", "Wartung", "yellow", "geplant"], ["disabled", "power", "Deaktiviert", "", "nicht überwacht"]].filter(([k], i) => i < 3 || int(c[k]));
    const bad = ((sum && sum.devices) || []).filter((d) => ["crit", "warn"].includes(devState(d))).sort((a, b) => RANK[devState(b)] - RANK[devState(a)] || byName(a, b));
    pane.innerHTML = (sum ? `<div class="pk-stats"><section><h2>${plural((sum.devices || []).length, "Gerät", "Geräte")}</h2><div>${stats.map(([k, ic, l, t, s]) => stat("button", `type="button" data-devstate="${k}"`, ic, t, int(c[k]), l, s)).join("")}</div></section></div>` : "") +
      panel("Zustand der letzten 7 Tage", `<div class="pk-stack">${timelineBar(data.timeline, now - 7 * 86400, now)}</div>`, { actions: `<span class="pk-muted">Erreichbar: 7 Tage ${avail(data.avail_7d)}, 30 Tage ${avail(data.avail_30d)}</span>` }) +
      `<div class="ze-cols">${panel("Geräte mit Problemen", bad.length ? `<ul class="pk-list">${bad.map((d) => `<li><div class="pk-break--any"><b>${deviceLink(r.id, d.id, esc(d.name))}</b> <span class="pk-muted">${esc(TYPE_LABELS[d.type] || d.type)}</span>${d.message ? `<small class="ze-msg">${esc(d.message)}</small>` : ""}</div>${statePill(devState(d))}</li>`).join("")}</ul>` : nothing(sum ? "Alle Geräte sind in Ordnung." : "Noch keine Daten."),
        { flush: true, count: bad.length, actions: `<button class="pk-btn pk-btn--plain pk-btn--small" type="button" data-alldev>Alle Geräte</button>` })}
      ${panel("Ereignisse", (data.events || []).length ? `<ul class="pk-list">${data.events.slice(0, 10).map((e) => eventRow(e, false)).join("")}</ul>` : nothing("Noch keine Ereignisse."), { flush: true, actions: allLink("/events?instance=" + enc(r.id)) })}</div>`;
    qsa("[data-devstate]", pane).forEach((b) => b.onclick = () => { devFilter.state = b.dataset.devstate; setTab("devices"); });
    qs("[data-alldev]", pane).onclick = () => { devFilter.state = ""; setTab("devices"); };
  };

  const paneDevices = (pane, r, sum, same) => {
    if (!sum) { pane.innerHTML = empty("Noch keine Geräte", "Sie erscheinen mit den ersten Daten des Containers.", "", "server"); return; }
    const all = sum.devices || [];
    const drawList = () => {
      const q = devFilter.q.trim().toLowerCase();
      const list = all.filter((d) => (!devFilter.state || devState(d) === devFilter.state) && deviceMatch(d, q))
        .sort((a, b) => RANK[devState(b)] - RANK[devState(a)] || String(a.group).localeCompare(String(b.group), "de") || byName(a, b));
      redraw(qs("[data-dlist]", pane), list.length ? deviceTable(list, r.id) : `<div class="pk-pad">${empty("Keine Treffer", "Such nach etwas anderem oder ändere den Filter.", "", "search")}</div>`);
      qs("[data-count]", pane).textContent = list.length === all.length ? plural(all.length, "Gerät", "Geräte") : `${list.length} von ${all.length} Geräten`;
    };
    if (!same || !qs("[data-dlist]", pane)) {
      pane.innerHTML = panel("Geräte", `<div data-dlist></div>`, { flush: true, foot: "<span data-count></span>",
        actions: `<div class="pk-filters">${selectBox("data-dst", "Zustand", [["", "Alle Zustände"], ...DEV_STATES.map(([k, [l]]) => [k, l])], devFilter.state)}${searchBox("data-dq", devFilter.q)}</div>` });
    }
    qs("[data-dq]", pane).oninput = (e) => { devFilter.q = e.target.value; drawList(); };
    qs("[data-dst]", pane).onchange = (e) => { devFilter.state = e.target.value; drawList(); };
    drawList();
  };

  const paneAlerts = (pane, r) => {
    const list = data.alerts || [], active = list.filter((a) => !a.ended), ended = list.filter((a) => a.ended);
    redraw(pane, panel("Aktive Alarme", active.length ? `<ul class="pk-list">${active.map((a) => alertRow(a, false)).join("")}</ul>` : nothing("Keine aktiven Alarme."),
      { flush: true, count: active.length, actions: monUrl(r.url) ? containerLink(r.url, "/alerts", `${icon("external")} Im Monitoring quittieren`, "pk-btn pk-btn--plain pk-btn--small") : "" }) +
      panel("Verlauf", alertsTable(ended, false), { flush: true, actions: allLink(`/alerts?tab=all&instance=${enc(r.id)}`) }));
  };

  const paneConnection = (pane, inst, r, st) => {
    const push = inst.mode === "push";
    keepView(pane, () => {
      pane.innerHTML = `<div class="pk-stack">
        ${push ? panel("Push vom Container", `<div class="pk-stack"><p class="pk-muted">Im Container unter „Einstellungen“, „API-Zugriff“, „Zentrale“ eintragen:</p>
            <div class="pk-field"><span class="pk-label">URL der Zentrale</span>${codeBlock(data.push_url)}</div>
            ${kv([["Token", `<span class="pk-mono">${esc(inst.token_prefix || "")}…</span> <span class="pk-muted">wird nur beim Erzeugen angezeigt</span>`],
    ["Intervall", `alle ${int(inst.interval)} Min., im Container gleich einstellen`], ["Absender zuletzt", `<span class="pk-mono">${esc(st.remote_ip || "—")}</span>`]])}
            <div class="pk-actions pk-actions--end"><button class="pk-btn pk-btn--plain" type="button" data-rotate data-adm>${icon("key")} Neuen Token erzeugen</button></div></div>`)
    : panel("Abruf durch die Zentrale", kv([["Adresse", `<span class="pk-mono">${esc(inst.url)}</span>`], ["API-Token", inst.has_api_token ? "hinterlegt" : '<b class="ze-red">fehlt</b>'],
      ["Zertifikat", inst.fingerprint ? `<span class="pk-mono">${esc(inst.fingerprint)}</span>` : inst.insecure ? '<b class="ze-red">jedes wird angenommen</b>' : "muss gültig sein"],
      ["Intervall", `alle ${int(inst.interval)} Min.`], ["Letzter Versuch", `${esc(fmtAgo(st.last_try))}${st.error ? `<br><b class="ze-red">${esc(st.error)}</b>` : ""}`]]))}
        ${panel("Kunde", kv([["Name im Container", esc(r.remote || "—")], ["PK95 Monitoring", r.version ? "Version " + esc(r.version) : "—"],
    ["Weboberfläche", r.url ? containerLink(r.url, "/", esc(r.url)) : "—"], ["Empfangen", `${esc(fmtNum(st.summaries, 0))}-mal Daten`], ["Letzte Daten", esc(fmtTime(st.last_seen, true))],
    ["Offline nach", `${esc(fmtUptime(r.stale_after))} ohne Daten`], ["Angelegt", esc(fmtTime(inst.created, true))], inst.notes && ["Notizen", `<span class="ze-pre">${esc(inst.notes)}</span>`]]))}
        <section class="pk-panel" data-adm><div class="pk-setting"><div>Kunden löschen<small>Verlauf, Messwerte und Alarme werden entfernt. Der Container beim Kunden bleibt, wie er ist.</small></div><button class="pk-btn pk-btn--red" type="button" data-del>Löschen</button></div></section></div>`;
    });
    const rb = qs("[data-rotate]", pane);
    if (rb) rb.onclick = async () => {
      if (!(await confirmDialog({ title: `Neuen Token für ${r.name} erzeugen?`, text: "Der bisherige gilt sofort nicht mehr. Bis der neue im Container eingetragen ist, kommen keine Daten an.", button: "Erzeugen", tone: "" }))) return;
      run(rb, async () => { const t = await POST(`/api/instances/${enc(inst.id)}/token`); pushSetupDialog(inst, t.token, t.push_url); await load(); });
    };
    qs("[data-del]", pane).onclick = () => deleteInstance(r, () => go("/instances"));
  };

  const load = async () => {
    const r = await GET(`/api/instances/${enc(id)}`);
    if (token !== pageToken) return;
    data = r;
    setTitle(r.row.name);
    draw();
  };
  el.innerHTML = pageHead("Kunde", "", "", ["/instances", "Kunden"]) + loadingPanel();
  await load();
  every(30000, token, load);
};

// ---------- devices of all customers ----------
PAGES["/devices"] = async (el, token) => {
  const p = new URLSearchParams(location.search);
  const f = { q: p.get("q") || "", state: p.get("state") || "", instance: p.get("instance") || "", type: p.get("type") || "" };
  let rows = [];
  const draw = () => {
    const q = f.q.trim().toLowerCase();
    const insts = [...new Map(rows.map((d) => [d.instance_id, d.instance_name])).entries()].sort((a, b) => a[1].localeCompare(b[1], "de"));
    const list = rows.filter((d) => {
      const s = devState(d);
      return (!f.state || (f.state === "bad" ? ["crit", "warn"].includes(s) : s === f.state)) && (!f.instance || d.instance_id === f.instance) && (!f.type || d.type === f.type) && deviceMatch(d, q);
    }).sort((a, b) => RANK[devState(b)] - RANK[devState(a)] || a.instance_name.localeCompare(b.instance_name, "de") || byName(a, b));
    setOptions(qs("[data-isel]", el), [["", "Alle Kunden"], ...insts], f.instance);
    redraw(qs("[data-list]", el), list.length ? deviceTable(list.slice(0, 500)) : `<div class="pk-pad">${rows.length ? empty("Keine Treffer", "Such nach etwas anderem oder ändere den Filter.", "", "search") : empty("Noch keine Geräte", "Sie erscheinen, sobald die Container der Kunden ihre ersten Daten schicken.", "", "server")}</div>`);
    qs("[data-count]", el).textContent = (list.length === rows.length ? plural(rows.length, "Gerät", "Geräte") : `${list.length} von ${rows.length} Geräten`) + (list.length > 500 ? ", gezeigt werden die ersten 500. Filter verfeinern, um den Rest zu sehen." : "");
    setQuery("/devices", f);
  };
  const load = async () => { const d = await GET("/api/devices"); if (token !== pageToken) return; rows = d.devices || []; draw(); };
  el.innerHTML = pageHead("Geräte", "Die Geräte aller Kunden. Der Name öffnet Checks und Verlauf.") +
    panel("Alle Geräte", `<div data-list>${nothing("Wird geladen")}</div>`, { flush: true, foot: "<span data-count></span>",
      actions: `<div class="pk-filters">${selectBox("data-ssel", "Zustand", [["", "Alle Zustände"], ["bad", "Mit Problemen"], ...DEV_STATES.map(([k, [l]]) => [k, l])], f.state)}${selectBox("data-isel", "Kunde", [["", "Alle Kunden"]], "")}${selectBox("data-tsel", "Typ", [["", "Alle Typen"], ...Object.entries(TYPE_LABELS)], f.type)}${searchBox("data-q", f.q)}</div>` });
  qs("[data-q]", el).oninput = (e) => { f.q = e.target.value; draw(); };
  qs("[data-ssel]", el).onchange = (e) => { f.state = e.target.value; draw(); };
  qs("[data-isel]", el).onchange = (e) => { f.instance = e.target.value; draw(); };
  qs("[data-tsel]", el).onchange = (e) => { f.type = e.target.value; draw(); };
  await load();
  every(30000, token, load);
};

// ---------- alerts ----------
const moreRow = `<div class="pk-actions ze-more"><button class="pk-btn pk-btn--plain" type="button" data-more>Ältere laden</button></div>`;
PAGES["/alerts"] = async (el, token) => {
  const p = new URLSearchParams(location.search);
  let tab = p.get("tab") === "all" ? "all" : "open";
  const inst = p.get("instance") || "";
  let hist = [], seq = 0;
  const draw = async (append) => {
    const my = ++seq, box = qs("[data-list]", el);
    if (tab === "open") {
      const [r, ov] = await Promise.all([GET("/api/alerts"), loadOverview()]);
      if (token !== pageToken || my !== seq) return;
      const list = (r.alerts || []).filter((a) => !inst || a.instance_id === inst);
      const off = (ov.instances || []).filter((x) => x.state === "offline" && (!inst || x.id === inst));
      redraw(box, (off.length ? panel("Kunden offline", `<ul class="pk-list">${off.map((x) => `<li><div class="pk-break--any"><b><a href="${instHref(x.id)}" data-go>${esc(x.name)}</a></b><small class="ze-msg">${esc(x.error || "Keine Daten mehr")}</small><small>letzte Daten ${esc(fmtAgo(x.last_seen))}</small></div>${iPill("offline")}</li>`).join("")}</ul>`, { flush: true, count: off.length }) : "") +
        (list.length ? groupBy(list, (a) => a.instance_id).map(([id, items]) => panel(items[0].instance_name, `<ul class="pk-list">${items.sort((a, b) => (b.severity === "crit") - (a.severity === "crit") || b.started - a.started).map((a) => alertRow(a, false)).join("")}</ul>`, { flush: true, count: items.length, actions: allLink(instHref(id, "alerts"), "Zum Kunden") })).join("")
          : off.length ? "" : empty("Keine aktiven Alarme", "Bei keinem Kunden ist gerade etwas offen.", "", "check")));
      return;
    }
    const before = append && hist.length ? hist[hist.length - 1].id : 0;
    const r = await GET(`/api/alerts?state=all&before=${before}${inst ? "&instance=" + enc(inst) : ""}`);
    if (token !== pageToken || my !== seq) return;
    hist = append ? hist.concat(r.alerts || []) : r.alerts || [];
    redraw(box, panel("Verlauf", alertsTable(hist), { flush: true, foot: hist.length ? plural(hist.length, "Alarm", "Alarme") + (r.more ? ", ältere sind noch nicht geladen" : "") : "" }) + (r.more ? moreRow : ""));
    const m = qs("[data-more]", box);
    if (m) m.onclick = () => run(m, () => draw(true));
  };
  el.innerHTML = pageHead("Alarme", "Die Alarme aller Kunden. Quittiert wird im Monitoring des jeweiligen Kunden." + (inst ? ` <a href="/alerts" data-go>Alle Kunden zeigen</a>` : "")) +
    `<div>${tabBar("Alarme", [["open", "Aktiv"], ["all", "Verlauf"]], tab)}</div><div class="pk-stack" data-list>${loadingPanel()}</div>`;
  bindTabs(el, (k) => { tab = k; setQuery("/alerts", { tab: k === "all" ? k : "", instance: inst }); qs("[data-list]", el).innerHTML = loadingPanel(); draw(false).catch(toastErr); });
  await draw(false);
  every(30000, token, () => (tab === "open" ? draw(false) : null));
};

// ---------- events ----------
PAGES["/events"] = async (el, token) => {
  const inst = new URLSearchParams(location.search).get("instance") || "";
  let sev = "", list = [], seq = 0;
  const load = async (append) => {
    const my = ++seq, before = append && list.length ? list[list.length - 1].id : 0;
    const r = await GET(`/api/events?severity=${enc(sev)}&before=${enc(before)}${inst ? "&instance=" + enc(inst) : ""}`);
    if (token !== pageToken || my !== seq) return;
    list = append ? list.concat(r.events || []) : r.events || [];
    redraw(qs("[data-list]", el), list.length ? `<ul class="pk-list ze-events">${list.map((e) => eventRow(e, true, true)).join("")}</ul>${r.more ? moreRow : ""}` : `<div class="pk-pad">${empty("Keine Ereignisse", sev ? "Mit dieser Stufe gibt es keine." : "Hier steht bald, was die Zentrale beobachtet.", "", "list")}</div>`);
    const m = qs("[data-more]", el);
    if (m) m.onclick = () => run(m, () => load(true));
  };
  el.innerHTML = pageHead("Ereignisse", "Ausfälle, Zustandswechsel, neue und beendete Alarme, Änderungen." + (inst ? ` <a href="/events" data-go>Alle Kunden zeigen</a>` : "")) +
    panel("Verlauf", `<div data-list>${nothing("Wird geladen")}</div>`, { flush: true, actions: `<div class="pk-filters">${selectBox("data-sev", "Stufe", [["", "Alle Stufen"], ["warning", "Ab Warnung"], ["critical", "Nur Kritisch"]], "")}</div>` });
  qs("[data-sev]", el).onchange = (e) => { sev = e.target.value; load(false).catch(toastErr); };
  await load(false);
  every(30000, token, () => (list.length <= 50 ? load(false) : null));
};
