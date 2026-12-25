// PK95 Zentrale web UI: single page app (vanilla JS) on top of PK95 Design (ui/) and helpers.js.
// This file: labels, API, sign-in and its end, frame, navigation and routing. The pages are in
// pages.js, settings.js, boards.js and device.js.
"use strict";

// ---------- labels ----------
// Devices and checks have theirs in checks.js. "info" (an update is available) is a state of checks
// only, devices count it as OK.
const DEV_STATES = Object.entries(STATES).filter(([k]) => k !== "info");
// instance states (see model.State*)
const ISTATES = {
  __proto__: null, offline: ["Offline", "red"], crit: ["Kritisch", "red"], warn: ["Warnung", "yellow"], ok: ["OK", "green"],
  unknown: ["Unbekannt", ""], new: ["Wartet auf Daten", ""], maintenance: ["Wartung", "yellow"], disabled: ["Deaktiviert", ""],
};
const IRANK = { __proto__: null, offline: 4, crit: 3, warn: 2, unknown: 1, new: 1, ok: 0, maintenance: 0, disabled: -1 };
const iPill = (s) => pill(...(ISTATES[s] || ISTATES.unknown));
const byIState = (a, b) => (IRANK[b.state] ?? 0) - (IRANK[a.state] ?? 0) || byName(a, b);
const MODE_LABELS = { push: "Push", pull: "Abruf" };
// view: the customer and the device whose page is open; ckHost tells checks.js and charts.js where
// their data and links are. Nothing can be changed: the containers cannot be reached from here.
const view = { inst: "", dev: "" };
let onResize = null; // set by pages that draw charts
const deviceHref = (inst, dev) => `/instances/${enc(inst)}/devices/${enc(dev)}`;
const checkKey = (key) => enc(key).replace(/%3A/gi, ":");
const deviceLink = (inst, dev, html) => `<a href="${esc(deviceHref(inst, dev))}" data-go>${html}</a>`;
// alertCheck: the check of an alert as a link to its page.
const alertCheck = (a) => (a.device_id && a.check_key ? `<a href="${esc(`${deviceHref(a.instance_id, a.device_id)}/checks/${checkKey(a.check_key)}`)}" data-go>${esc(a.check_name)}</a>` : esc(a.check_name));
const updateCheck = (k) => k === "updates" || String(k).startsWith("pve:updates:");
const ownCheck = () => true; // the container left out what does not belong to the device
function localInput(ts) {
  const d = new Date(ts * 1000), p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const ckHost = {
  edit: false,
  api: (dev) => `/api/instances/${enc(view.inst)}/devices/${enc(dev)}`,
  checkPath: (dev, key) => `${deviceHref(view.inst, view.dev)}/checks/${checkKey(dev === view.dev ? key : `@${dev}|${key}`)}`,
  setPath: () => instHref(view.inst, "thresholds"),
  store: "pk95zen",
};
// verText: the version with a "v" in front of a number ("dev" stays).
const verText = () => (/^\d/.test(state.version) ? "v" : "") + state.version;
const NONE = '<span class="pk-muted">—</span>';

// countBar: stacked bar of the device states of a customer, the good ones first.
function countBar(c) {
  c = c || {};
  const parts = [["ok", "green"], ["maintenance", "faint"], ["unknown", "faint"], ["warn", "yellow"], ["crit", "red"]].map(([k, t]) => [k, t, int(c[k])]).filter(([, , n]) => n > 0);
  const sum = parts.reduce((a, [, , n]) => a + n, 0) || 1;
  const title = parts.map(([k, , n]) => `${n} ${STATES[k][0]}`).reverse().join(", ") || "Keine Geräte";
  return `<div class="pk-bar pk-bar--split" role="img" data-pk-tip="${esc(title)}" aria-label="${esc(title)}">${parts.map(([, t, n]) => `<span style="--pk-value:${(100 * n / sum).toFixed(2)}%;--pk-series:var(--pk-${t})"></span>`).join("")}</div>`;
}

// monUrl: address of an instance's PK95 Monitoring UI for links. In the public demo the customers
// are made up, so links lead to the configured monitoring demo or are left out ("").
const monUrl = (url) => (state.pub ? state.pub.monitoring_url : url) || "";
// containerLink: link into the PK95 Monitoring UI of an instance (new tab).
const containerLink = (to, path, html, cls = "", url = monUrl(to)) => (url ? `<a class="${cls}" href="${esc(url.replace(/\/+$/, "") + (state.pub ? "/" : path || "/"))}" target="_blank" rel="noopener noreferrer">${html}</a>` : html);
const instHref = (id, tab) => `/instances/${enc(id)}${tab ? "#" + tab : ""}`;

// ---------- state ----------
const state = { user: null, role: "", setup: false, passkeys: false, expired: false, lost: false, version: "", name: "", demo: false, pub: null, ov: null, ovAt: 0 };
let pageTimer = null, pageTick = null;
let pageToken = 0;

// ---------- roles ----------
// The server decides what an account may do (routeRole in internal/api/users.go). Here the UI only
// leaves out what would be refused: pages by "role" in NAV, buttons by data-op and data-adm in
// zentrale.css, which go by the role on <body>.
const ROLE_NAMES = { admin: "Administrator", operator: "Bediener", viewer: "Nur lesen" };
const ROLE_RANK = { viewer: 1, operator: 2, admin: 3 };
const ROLE_HELP = {
  admin: "Darf alles: Kunden, Schwellwerte, Fernseher, Einstellungen, Sicherungen und Benutzer.",
  operator: "Für den Alltag: Wartung setzen, jetzt abrufen und Dashboards bauen. Keine Kunden anlegen, keine Einstellungen.",
  viewer: "Sieht Kunden, Geräte, Alarme und Dashboards, ändert nichts.",
};
const can = (role) => (ROLE_RANK[state.role] || 0) >= ROLE_RANK[role];
const roleOptions = () => Object.keys(ROLE_HELP).map((k) => [k, ROLE_NAMES[k], ROLE_HELP[k]]);

// ---------- API ----------
const AWAY = "Die PK95 Zentrale ist gerade nicht erreichbar.";
async function api(method, path, body) {
  const opt = { method, headers: { "X-PK95": "1", ...(personActive() ? { "X-PK95-Active": "1" } : {}) }, credentials: "same-origin" };
  if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(path, opt); } catch (e) {
    pk95ui.checkConnection();
    throw Object.assign(new Error(method === "GET" ? AWAY : `${AWAY} Deine Eingaben bleiben stehen, versuch es gleich noch einmal.`), { network: true });
  }
  let data = {};
  try { data = await res.json(); } catch (e) { /* empty */ }
  if (res.status === 401 && !path.startsWith("/api/login") && !path.startsWith("/api/setup") && !path.startsWith("/api/account")) {
    if (state.user) sessionEnded();
    throw Object.assign(new Error(state.lost ? "Du bist abgemeldet. Melde dich neu an, dann speichere noch einmal." : data.error || "Bitte anmelden."), { status: 401 });
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `Fehler ${res.status}`), { fields: data.fields || null, status: res.status });
  return data;
}
const GET = (p) => api("GET", p);
const POST = (p, b) => api("POST", p, b ?? {});
const PUT = (p, b) => api("PUT", p, b ?? {});
const DEL = (p) => api("DELETE", p);

// ---------- end of a sign-in ----------
// A sign-in ends after a time without use and at the latest after a maximum duration (settings,
// "Abmeldung"). The pages refresh themselves; only requests shortly after a click, key or scroll
// of the person carry X-PK95-Active and count as use.
let lastInput = Date.now();
for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(ev, () => { lastInput = Date.now(); }, { capture: true, passive: true });
function personActive() { return Date.now() - lastInput < 60000; }
const SESSION_WARN = 120; // s before the end
let sessionDlg = null, maxWarned = false;

// sessionEnded shows the sign-in. With unsaved input the page stays and says so instead: after a
// sign-in in another tab it goes on here, see checkSession.
function sessionEnded() {
  if (sessionDlg) sessionDlg.close();
  if (unsaved()) {
    state.lost = true;
    const box = qsa("dialog[open] .pk-dialog__body").pop() || qs("#page");
    if (box && !qs("[data-lost]", box)) {
      box.insertAdjacentHTML("afterbegin", `<div data-lost>${callout("red", "Du bist abgemeldet", "Deine Eingaben bleiben stehen. Melde dich in einem neuen Tab an und speichere dann hier.", `<a class="pk-btn pk-btn--plain" href="/" target="_blank">Neu anmelden</a>`)}</div>`);
      box.firstElementChild.scrollIntoView({ block: "nearest" });
    }
    return;
  }
  state.user = null; state.expired = true; state.lost = false;
  qsa("dialog[open]").forEach((d) => d.close());
  render();
}
function signedIn(r, name) {
  state.user = r.user || name; state.role = r.role; state.expired = maxWarned = false;
  render();
}
async function signOut() {
  if (!(await mayLeave())) return;
  state.user = null; state.ov = null; // first: a check running meanwhile must not call it expired
  await POST("/api/logout").catch(() => {});
  render();
}
async function checkSession() {
  if (!state.user) return;
  let s;
  try { s = await GET("/api/session"); } catch (e) { return; } // server away: the next round asks again
  if (!state.user) return;
  if (!s.user) return sessionEnded();
  if (state.lost) {
    state.lost = false;
    qsa("[data-lost]").forEach((x) => x.remove());
    if (s.user !== state.user || s.role !== state.role) { // somebody else signed in meanwhile
      state.user = s.user; state.role = s.role;
      if (!unsaved()) return render(true);
    }
  }
  const ss = s.session;
  if (ss.left > SESSION_WARN) { if (sessionDlg) sessionDlg.close(); }
  else if (!ss.max || !maxWarned) sessionWarning(ss);
}
setInterval(checkSession, 30000);
addEventListener("focus", () => { if (state.lost) checkSession(); }); // back from the tab with the sign-in
document.addEventListener("visibilitychange", () => { // e.g. the computer wakes up
  if (document.hidden) return;
  checkSession();
  if (pageTick) pageTick();
});
function sessionWarning(ss) {
  const end = Date.now() + ss.left * 1000;
  if (sessionDlg) { sessionDlg.dataset.end = end; return; }
  if (ss.max) maxWarned = true;
  const idle = ss.idle_minutes;
  const why = ss.max ? "Eine Anmeldung gilt nur begrenzt lange." : `Nach ${sessionTime(idle).replace(/^1 Stunde$/, "einer Stunde")} ohne Benutzung endet die Anmeldung.`;
  const d = sessionDlg = openDialog(dialogHTML({
    title: ss.max ? "Anmeldung endet bald" : "Abmeldung wegen Inaktivität",
    body: `<p>${why} Abmeldung in <b class="pk-mono" data-left></b>.</p>`,
    foot: `<button class="pk-btn pk-btn--plain" type="button" data-out>Jetzt abmelden</button><button class="pk-btn" type="button" data-stay>${ss.max ? "Verstanden" : "Angemeldet bleiben"}</button>`,
  }));
  d.dataset.end = end;
  const out = qs("[data-left]", d);
  const tick = () => {
    const left = Math.max(0, Math.ceil((Number(d.dataset.end) - Date.now()) / 1000));
    out.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    if (left === 0) { clearInterval(timer); setTimeout(checkSession, 1000); }
  };
  const timer = setInterval(tick, 1000);
  tick();
  // closing it in any way is a click or key of the person: the check renews the sign-in
  d.addEventListener("close", () => { clearInterval(timer); sessionDlg = null; checkSession(); });
  qs("[data-stay]", d).onclick = () => d.close();
  qs("[data-out]", d).onclick = () => { d.close(); signOut(); };
  qs("[data-stay]", d).focus();
}
const sessionTime = (min) => min < 60 ? `${min} Minuten` : min === 60 ? "1 Stunde" : min < 1440 || min % 1440 ? `${fmtNum(min / 60, 1)} Stunden` : min === 1440 ? "1 Tag" : `${min / 1440} Tage`;

// ---------- navigation ----------
const NAV = [
  { path: "/", label: "Übersicht", icon: "home" },
  { head: "Überwachung" },
  { path: "/instances", label: "Kunden", icon: "apps" },
  { path: "/devices", label: "Geräte", icon: "server" },
  { path: "/alerts", label: "Alarme", icon: "bell" },
  { path: "/events", label: "Ereignisse", icon: "list" },
  { path: "/dashboards", label: "Dashboards", icon: "chart" },
  { path: "/screens", label: "Fernseher", icon: "desktop", role: "admin" },
  { head: "Einrichtung" },
  { path: "/thresholds", label: "Schwellwerte", icon: "pulse" },
  { path: "/settings", label: "Einstellungen", icon: "cog" },
];
const isHere = (p) => location.pathname === p || (p !== "/" && location.pathname.startsWith(p));

// mayLeave asks before a page with unsaved changes is left.
async function mayLeave() {
  if (!qs("#page form[data-dirty]")) return true;
  return confirmDialog({ title: "Seite verlassen?", text: "Deine Änderungen auf dieser Seite sind noch nicht gespeichert.", button: "Verlassen" });
}
addEventListener("beforeunload", (e) => { if (unsaved()) e.preventDefault(); });
async function go(path) {
  if (!(await mayLeave())) return;
  if (location.pathname + location.search + location.hash !== path) history.pushState({}, "", path);
  if (document.body.classList.contains("pk-menu-open")) qs(".pk-scrim").click();
  render();
  window.scrollTo(0, 0);
}
window.addEventListener("popstate", () => { qsa("dialog[open]").forEach((d) => d.close()); render(); });
document.addEventListener("click", (e) => {
  if (e.button !== 0) return;
  const plain = !e.metaKey && !e.ctrlKey && !e.shiftKey;
  const a = e.target.closest("a[data-go]");
  if (a) { if (plain) { e.preventDefault(); go(a.getAttribute("href")); } return; }
  // table rows with data-href open their page (links and buttons inside keep their own action)
  const tr = e.target.closest("tr[data-href]");
  if (!tr || e.target.closest("a, button, input, select, label") || String(getSelection())) return;
  if (plain) go(tr.dataset.href); else window.open(tr.dataset.href, "_blank");
});

// ---------- frame ----------
// mount replaces the whole page; dialogs, messages and the strip "Keine Verbindung" stay.
function mount(html) {
  [...app.children].forEach((x) => { if (!x.matches("script, dialog, [popover]")) x.remove(); });
  app.insertAdjacentHTML("afterbegin", html);
}
const themeBtn = (cls = "") => `<button class="pk-iconbtn pk-iconbtn--bar${cls}" type="button" data-pk-theme ${tip("Hell oder dunkel")}>${icon("moon")}${icon("sun")}</button>`;

function shell() {
  const nav = NAV.filter((n) => !n.role || can(n.role)).map((n) => (n.path === "/settings" && !can("admin") ? { ...n, label: "Mein Konto", icon: "user" } : n));
  document.body.dataset.role = state.role;
  const open = !document.documentElement.classList.contains("pk-menu-collapsed") && matchMedia("(min-width: 1024px)").matches;
  mount(`<header class="pk-topbar">
      <div>
        <button class="pk-iconbtn pk-iconbtn--bar" type="button" data-pk-menu aria-label="Menü" aria-expanded="${open}">${icon("menu")}</button>
        <a class="pk-brand" href="/" data-go><img src="/ui/logos/zentrale.svg" alt=""><span>PK95 Zentrale</span></a>
        <span class="pk-tag pk-instance" data-inst${state.name ? "" : " hidden"}>${esc(state.name)}</span>
        ${state.demo ? `<span class="pk-tag pk-only-large" data-pk-tip="Simulierte Kunden">Demo</span>` : ""}
      </div>
      <div>
        <a class="pk-iconbtn pk-iconbtn--bar ze-bell" href="/alerts" data-go data-alert-ind ${tip("Offene Alarme")}>${icon("bell")}<span class="pk-count" hidden></span></a>
        ${themeBtn()}
        <details class="pk-menu"><summary class="pk-user"><span class="pk-avatar" aria-hidden="true">${esc((state.user || "?").slice(0, 2).toUpperCase())}</span><span class="pk-only-large">${esc(state.user)}</span></summary>
          <div class="pk-menu__box"><p><b>${esc(state.user)}</b><br><small class="pk-muted">${esc(ROLE_NAMES[state.role] || state.role)}</small></p>
            <a href="/settings#account" data-go>${icon("user")} Mein Konto</a><hr>
            <button type="button" data-logout>${icon("logout")} Abmelden</button></div></details>
      </div>
    </header>
    <div class="pk-frame">
      <nav class="pk-sidebar" aria-label="Hauptmenü">
        <ul class="pk-nav">${nav.map((n) => n.head ? `<li class="pk-nav__head">${esc(n.head)}</li>`
    : `<li><a href="${n.path}" data-go${isHere(n.path) ? ' aria-current="page"' : ""}>${icon(n.icon)}<span>${esc(n.label)}</span></a></li>`).join("")}</ul>
        <div class="pk-sidebar__foot">PK95 Zentrale ${esc(verText())}</div>
      </nav>
      <div class="pk-scrim"></div>
      <main class="pk-main">${state.pub ? `<div class="pk-note pk-note--slim">${icon("info")}<div><b>Demo:</b> Alle Daten sind Beispieldaten. Du kannst alles ansehen, Speichern und Ändern ist gesperrt.</div></div>` : ""}<div class="ze-page" id="page"></div></main>
    </div>`);
  qs("[data-logout]").onclick = signOut;
  drawAlertInd();
  pollOverview();
}

function setName(name) {
  state.name = name || "";
  const t = qs("[data-inst]");
  if (t) { t.textContent = state.name; t.hidden = !state.name; }
  setTitle();
}
// setTitle names the browser tab: the app first, because a tab cuts off the end, then the page and the
// name of this Zentrale. Without an argument the page stays the same.
function setTitle(page = state.page) {
  state.page = page;
  document.title = ["PK95 Zentrale", page, state.name].filter(Boolean).join(" - ");
}

// ---------- overview polling and alert indicator ----------
let ovTimer = null;
async function loadOverview() {
  const r = await GET("/api/overview");
  state.ov = r; state.ovAt = Date.now();
  drawAlertInd();
  return r;
}
async function pollOverview() {
  clearTimeout(ovTimer);
  if (!state.user || !qs("[data-alert-ind]")) return;
  if (!document.hidden && !state.lost && Date.now() - state.ovAt > 10000) { try { await loadOverview(); } catch (e) { /* keep last state */ } }
  clearTimeout(ovTimer);
  ovTimer = setTimeout(pollOverview, 15000);
}
// The bell counts what needs attention: unreachable customers and unacknowledged alerts.
function drawAlertInd() {
  const a = qs("[data-alert-ind]");
  if (!a) return;
  const ov = state.ov || {};
  const alerts = (ov.alerts || []).filter((x) => !x.acked_by);
  const offline = int((ov.counts || {}).offline);
  const n = alerts.length + offline;
  const c = qs(".pk-count", a);
  c.hidden = !n; c.textContent = n > 99 ? "99+" : String(n);
  const t = n ? [offline ? `${plural(offline, "Kunde", "Kunden")} offline` : "", alerts.length ? plural(alerts.length, "offener Alarm", "offene Alarme") : ""].filter(Boolean).join(", ") : "Keine offenen Alarme";
  a.dataset.pkTip = t; a.setAttribute("aria-label", t);
}

// ---------- pages ----------
const PAGES = {};
// pages with charts draw them again when the window changes (onResize, see checks.js)
let resizeTimer = 0;
window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (onResize) onResize(); }, 150); });

const ROUTES = [
  [/^\/instances\/[^/]+$/, "/instances/:id"],
  [/^\/instances\/[^/]+\/devices\/[^/]+$/, "/instances/:id/devices/:dev"],
  [/^\/instances\/[^/]+\/devices\/[^/]+\/checks\/[^/]+$/, "/instances/:id/devices/:dev/checks/:key"],
  [/^\/dashboards\/[^/]+$/, "/dashboards"],
];
const route = (p) => PAGES[p] || PAGES[(ROUTES.find(([re]) => re.test(p)) || [])[1]];

// ERRORS: what happened and the one way on, as on the pages the server answers itself
// (errorTexts in internal/api/pages.go).
const ERRORS = {
  403: ["Kein Zugriff", "Diese Seite ist für dein Konto gesperrt."],
  404: ["Diese Seite gibt es nicht", "Vielleicht wurde der Eintrag gelöscht oder die Adresse ist falsch geschrieben."],
  429: ["Zu viele Anfragen", "Bitte warte einen Moment und versuch es dann noch einmal."],
  500: ["Da ist etwas schiefgelaufen", "Der Fehler liegt an der PK95 Zentrale, nicht an dir. Kommt er wieder, steht der Grund im Protokoll."],
};
function errorView(el, code, text = "") {
  const [title, std] = ERRORS[code] || ERRORS[500];
  const back = code === 403 || code === 404;
  setTitle(title);
  el.innerHTML = `<div class="pk-panel" data-error-page="${code}">${empty(title, esc(text || std), back ? `<a class="pk-btn" href="/" data-go>Zur Übersicht</a>` : `<button class="pk-btn" type="button" data-again>Erneut versuchen</button>`, back ? (code === 403 ? "lock" : "search") : "warn")}</div>`;
  const b = qs("[data-again]", el);
  if (b) b.onclick = () => render();
}

async function render(fresh = false) {
  if (location.pathname === "/screen") return screenPage(); // a TV, without an account (boards.js)
  clearTimeout(pageTimer);
  pageTick = null;
  pageToken++;
  onResize = null;
  if (!state.user) {
    try {
      const s = await GET("/api/session");
      state.setup = s.setup; state.version = s.version || ""; state.user = s.user || null; state.role = s.role || ""; state.passkeys = !!s.passkeys; state.demo = !!s.demo; state.pub = s.public_demo || null;
      setName(s.name);
    } catch (e) {
      mount(sheet("Anmeldung", callout("red", "Keine Verbindung", esc(e.message), `<button class="pk-btn pk-btn--plain" type="button" data-again>Erneut versuchen</button>`)));
      qs("[data-again]").onclick = () => render();
      return;
    }
  }
  if (!state.user) { clearTimeout(ovTimer); state.ov = null; state.ovAt = 0; return state.setup ? setupPage() : loginPage(); }
  const tv = /^\/tv\/([^/]+)$/.exec(location.pathname);
  if (tv) return screenPage(decodeURIComponent(tv[1]));
  if (fresh || !qs(".pk-topbar")) shell();
  else qsa(".pk-nav a").forEach((a) => { if (isHere(a.getAttribute("href"))) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  const el = qs("#page");
  const token = pageToken;
  const here = NAV.find((n) => n.path && isHere(n.path) && (n.path !== "/" || location.pathname === "/"));
  if (here) setTitle(here.path === "/settings" && !can("admin") ? "Mein Konto" : here.label);
  if (here && here.role && !can(here.role)) return errorView(el, 403, `Nötig ist die Rolle „${ROLE_NAMES[here.role]}“.`);
  const page = route(location.pathname);
  if (!page) return errorView(el, 404);
  try { await page(el, token); }
  catch (e) {
    if (token !== pageToken || !state.user) return;
    errorView(el, e.network ? 500 : e.status || 500, e.network ? e.message : e.status === 404 || e.status === 429 ? "" : e.status ? e.message : "");
    if (!e.status && !e.network) console.error(e);
  }
}

// pageBusy: somebody is working on the page, a live refresh would get in the way.
const pageBusy = () => state.lost || !!qs("dialog[open], .pk-popup:popover-open") || unsaved();
// every re-runs fn every ms while the page is shown and nobody works on it; also at once when the
// connection is back or the tab is looked at again. It stops on navigation (pageToken).
function every(ms, token, fn) {
  if (token !== pageToken) return;
  let running = false;
  const tick = async () => {
    clearTimeout(pageTimer);
    if (token !== pageToken || running) return;
    running = true;
    if (!document.hidden && !pageBusy()) { try { await fn(); } catch (e) { /* keep last view */ } }
    running = false;
    if (token === pageToken) pageTimer = setTimeout(tick, ms);
  };
  pageTick = tick;
  pageTimer = setTimeout(tick, ms);
}
document.addEventListener("pk-online", () => {
  if (!state.user) { if (qs("[data-again]")) render(); return; }
  checkSession();
  if (qs("#page [data-error-page]")) render(); else if (pageTick) pageTick();
});

// ---------- blocks of the pages ----------
// sortTh: a heading that sorts its table (pk95-ui.js); th is a plain one.
const sortTh = (label, cls = "") => `<th${cls ? ` class="${cls}"` : ""}><button type="button">${esc(label)}</button></th>`;
const th = (label, cls = "") => `<th${cls ? ` class="${cls}"` : ""}>${label}</th>`;
// redraw replaces the content of box and keeps focus, opened parts and the order of the table.
function redraw(box, html) {
  const head = qs("th[aria-sort]", box), at = head && [head.cellIndex, head.getAttribute("aria-sort")];
  keepView(box, () => {
    box.innerHTML = html;
    const t = at && qs(".pk-table", box);
    if (t && t.tHead.rows[0].cells[at[0]]) pk95ui.sort(t, at[0], at[1]);
  });
}
const tableWrap = (head, rows, cls = "") => `<div class="pk-tablewrap"><table class="pk-table pk-table--stack${cls ? " " + cls : ""}"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
// panel with a title; "flush" for tables and lists.
const panel = (title, body, { actions = "", flush = false, foot = "", count = "" } = {}) => `<section class="pk-panel${flush ? " pk-panel--flush" : ""}">${title || actions ? `<div class="pk-panel__head"><h2 class="pk-panel__title">${esc(title)}${count !== "" ? ` <span class="pk-muted">${esc(count)}</span>` : ""}</h2>${actions}</div>` : ""}${body}${foot ? `<div class="pk-panel__foot">${foot}</div>` : ""}</section>`;
const kv = (rows) => `<dl class="pk-kv">${rows.filter(Boolean).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
const searchBox = (attr, value, placeholder = "Suchen …") => `<label class="pk-search">${icon("search")}<input class="pk-input" type="search" ${attr} value="${esc(value)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder.replace(/ …$/, ""))}"></label>`;
const selectBox = (attr, label, options, value) => `<select class="pk-input" ${attr} aria-label="${esc(label)}">${options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
// setOptions changes the options of a select without closing it while it is unchanged.
function setOptions(sel, options, value) {
  const html = options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(l)}</option>`).join("");
  if (sel.dataset.now === html) return;
  sel.innerHTML = html;
  sel.dataset.now = html;
}
// tabBar: tabs over one pane each; bindTabs calls fn(key) also for the arrow keys.
const tabBar = (label, list, cur, extra = () => "") => `<div class="pk-tabs" role="tablist" aria-label="${esc(label)}">${list.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === cur}" tabindex="${k === cur ? 0 : -1}">${esc(l)}${extra(k)}</button>`).join("")}</div>`;
function bindTabs(root, fn) {
  const bar = qs(".pk-tabs", root);
  let cur = (qs('[aria-selected="true"]', bar) || { dataset: {} }).dataset.tab;
  const pick = () => { const b = qs('[role="tab"][aria-selected="true"]', bar); if (b && b.dataset.tab !== cur) { cur = b.dataset.tab; fn(cur); } };
  bar.addEventListener("click", () => setTimeout(pick));
  bar.addEventListener("keydown", () => setTimeout(pick));
}
// setQuery keeps the filters of a list in the address, for links and "back".
function setQuery(path, q) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v) p.set(k, v);
  history.replaceState({}, "", path + (String(p) ? "?" + p : ""));
}
// formSubmit saves a form of a page; prefix = section of the error names (stripErr).
function formSubmit(form, fn, prefix) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      showErrors(form, null);
      await busy(qs('button[type="submit"]', form), () => fn(formValues(form)));
      saved(form);
    } catch (err) { showErrors(form, prefix ? stripErr(err, prefix) : err); }
  };
}
const saveRow = (label = "Speichern", extra = "") => `<div class="pk-form__wide pk-actions pk-actions--end">${extra}<button class="pk-btn" type="submit">${esc(label)}</button></div>`;

// ---------- passkeys (WebAuthn) ----------
// passkeyProblem explains why passkeys cannot work on this address or in this browser ("" = they can).
function passkeyProblem() {
  const h = location.hostname;
  if (/^[\d.]+$/.test(h) || h.startsWith("[")) return `Passkeys brauchen einen Hostnamen. Diese Seite ist über eine IP-Adresse geöffnet (${h}); rufe sie über ihren Namen auf, z. B. https://zentrale.example.de.`;
  if (!window.isSecureContext) return "Passkeys funktionieren nur über HTTPS. Diese Seite ist über HTTP geöffnet.";
  if (!window.PublicKeyCredential || !navigator.credentials) return "Dieser Browser unterstützt keine Passkeys.";
  return "";
}
// The API carries binary values as base64url. (PublicKeyCredential.toJSON and parse…FromJSON do the
// same, but are missing in older browsers and broken by some password managers.)
const b64uEnc = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uDec = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const credList = (list) => (list || []).map((c) => ({ ...c, id: b64uDec(c.id) }));
const credBase = (c, response) => ({ id: c.id, rawId: b64uEnc(c.rawId), type: c.type, clientExtensionResults: {}, response });
async function passkeyCreate(o) {
  const c = await navigator.credentials.create({ publicKey: { ...o, challenge: b64uDec(o.challenge), user: { ...o.user, id: b64uDec(o.user.id) }, excludeCredentials: credList(o.excludeCredentials) } }).catch(passkeyFail);
  const r = c.response;
  return credBase(c, { clientDataJSON: b64uEnc(r.clientDataJSON), attestationObject: b64uEnc(r.attestationObject), transports: r.getTransports ? r.getTransports() : [] });
}
async function passkeyGet(o) {
  const c = await navigator.credentials.get({ publicKey: { ...o, challenge: b64uDec(o.challenge), allowCredentials: credList(o.allowCredentials) } }).catch(passkeyFail);
  const r = c.response;
  return credBase(c, { clientDataJSON: b64uEnc(r.clientDataJSON), authenticatorData: b64uEnc(r.authenticatorData), signature: b64uEnc(r.signature), userHandle: r.userHandle ? b64uEnc(r.userHandle) : "" });
}
// passkeyFail turns the browser's error into a German one.
function passkeyFail(e) {
  if (/certificate/i.test(e.message || "")) throw new Error("Der Browser vertraut dem Zertifikat dieser Seite nicht und lässt deshalb keine Passkeys zu.");
  throw new Error({
    NotAllowedError: "Abgebrochen, oder es wurde kein passender Passkey gefunden.",
    AbortError: "Abgebrochen.",
    InvalidStateError: "Auf diesem Gerät oder in diesem Passwortmanager gibt es schon einen Passkey für dieses Konto.",
    SecurityError: "Der Browser lässt Passkeys für diese Adresse nicht zu.",
    NotSupportedError: "Dieses Gerät unterstützt keine passenden Passkeys.",
  }[e.name] || `Der Browser meldet einen Fehler: ${e.message || e.name}`);
}
// deviceName suggests a name for a new passkey.
const deviceName = () => ([[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows-PC"], [/Mac/, "Mac"], [/Linux/, "Linux-PC"]].find(([re]) => re.test(navigator.userAgent)) || [0, ""])[1];

// ---------- sign-in & set-up ----------
// The drawing next to the sheet from 1024 px on; the theme shows one of the two.
const PLAN = ["", "-dark"].map((x) => `<img class="pk-sheetpage__plan${x && " pk-sheetpage__plan--dark"}" src="/ui/plans/zentrale${x}.svg" alt="" width="760" height="596">`).join("");
const sheet = (title, body, foot = "") => `<div class="pk-sheetpage pk-sheetpage--plan">${themeBtn(" pk-sheetpage__corner")}
    <main class="pk-sheet"><div class="pk-sheet__strip"><span>${esc(title)}</span><span>${esc(verText())}</span></div>
      <div class="pk-sheet__body"><div><h1 class="pk-sheet__brand"><img src="/ui/logos/zentrale.svg" alt=""><span>PK95 Zentrale</span></h1>${state.name ? `<p class="pk-muted">${esc(state.name)}</p>` : ""}</div>${body}</div>
      ${foot ? `<div class="pk-sheet__foot">${foot}</div>` : ""}</main>${PLAN}</div>`;
// sheetForm binds the form of a sheet and puts the cursor into its first field.
function sheetForm(fn) {
  const form = qs(".pk-sheet form");
  formSubmit(form, fn);
  const first = qs("input", form);
  if (first) first.focus();
  return form;
}
const pwHint = "Mindestens 10 Zeichen.";

function loginPage() {
  setTitle("Anmeldung");
  mount(sheet("Anmeldung", `<form novalidate>
      ${state.expired ? callout("yellow", "Deine Anmeldung ist abgelaufen", "Nach dem Anmelden geht es auf dieser Seite weiter.") : ""}
      ${formError()}
      ${state.pub ? `<div class="pk-note" role="note" data-demo-login><div><b>Demo</b>Alle Daten sind Beispieldaten. Die Felder sind schon ausgefüllt.
        <dl class="pk-note__list"><dt>Benutzer</dt><dd>${esc(state.pub.user)}</dd><dt>Passwort</dt><dd>${esc(state.pub.password)}</dd></dl></div></div>` : ""}
      ${field({ name: "username", label: "Benutzername", autocomplete: "username", value: state.pub?.user })}
      ${field({ name: "password", label: "Passwort", type: "password", autocomplete: "current-password", value: state.pub?.password })}
      <button class="pk-btn pk-btn--wide" type="submit">Anmelden</button>${passkeyLogin()}
      ${state.pub ? "" : `<details class="pk-more"><summary>${icon("chevron-down")} Passwort vergessen?</summary>
        <div class="pk-stack"><p>Ein Administrator setzt dir unter „Einstellungen“, „Benutzer“ ein neues.</p>
        <p>Kommt kein Administrator mehr hinein, hilft dieser Befehl auf dem Docker-Host. Er zeigt ein neues Passwort an:</p>
        ${codeBlock("docker exec <Container> pk95zentrale reset-password <Benutzername>")}</div></details>`}</form>`, "Das PK95 Monitoring aller deiner Kunden an einem Ort."));
  const form = sheetForm(async (v) => {
    const r = await POST("/api/login", v);
    if (r.totp) totpLogin(r.ticket, v.username); else signedIn(r, v.username);
  });
  if (state.pub) qs("[type=submit]", form).focus(); // filled in already: no keyboard on a phone
  const pk = qs("[data-passkey]", form);
  if (pk) pk.onclick = async () => {
    showErrors(form, null);
    try {
      await busy(pk, async () => {
        const b = await POST("/api/login/passkey/begin");
        const r = await POST("/api/login/passkey", { id: b.id, credential: await passkeyGet(b.options) });
        signedIn(r.user);
      });
    } catch (err) { showErrors(form, err); }
  };
}
// totpLogin is the second step of a password sign-in with two-factor sign-in: the code from the
// app or a recovery code. A ticket that ran out goes back to the password.
function totpLogin(ticket, name) {
  mount(sheet("Anmeldung", `<form novalidate>
      <p class="pk-muted">Gib den Code aus deiner Authenticator-App ein.</p>
      ${formError()}
      ${field({ name: "code", label: "Code", mono: true, autocomplete: "one-time-code", placeholder: "123456", hint: "Telefon nicht zur Hand? Dann einen deiner Wiederherstellungscodes." })}
      <button class="pk-btn pk-btn--wide" type="submit">Anmelden</button>
      <button class="pk-btn pk-btn--plain pk-btn--wide" type="button" data-back>Zurück</button></form>`));
  const form = sheetForm(async (v) => {
    try {
      const r = await POST("/api/login/totp", { ticket, code: v.code });
      signedIn(r, name);
      if (r.recovery_left !== undefined) toast(`Mit einem Wiederherstellungscode angemeldet, noch ${r.recovery_left} übrig. Neue gibt es unter „Mein Konto“.`, r.recovery_left <= 3 ? "error" : "ok");
    } catch (err) {
      if (err.status !== 401) throw err;
      loginPage(); showErrors(qs(".pk-sheet form"), err);
    }
  });
  qs("[data-back]", form).onclick = () => loginPage();
}
// passkeyLogin is the passkey part of the sign-in: nothing while no passkey exists, the reason
// instead of the button where the browser cannot use them.
function passkeyLogin() {
  if (!state.passkeys) return "";
  const problem = passkeyProblem();
  return problem ? `<p class="pk-help">${esc(problem)}</p>`
    : `<div class="pk-or">oder</div><button class="pk-btn pk-btn--plain pk-btn--wide" type="button" data-passkey>${icon("key")} Mit Passkey anmelden</button>`;
}

function setupPage() {
  setTitle("Ersteinrichtung");
  mount(sheet("Ersteinrichtung", `<form novalidate>
      <p class="pk-muted">Willkommen! Den Einrichtungscode findest du im Protokoll des Containers:</p>${codeBlock("docker logs <Container>")}
      ${formError()}
      ${field({ name: "code", label: "Einrichtungscode", placeholder: "ABCD-EFGH", mono: true, required: true })}
      ${field({ name: "username", label: "Benutzername für dich", value: "admin", autocomplete: "username", required: true })}
      ${field({ name: "password", label: "Passwort", type: "password", hint: pwHint, autocomplete: "new-password", required: true })}
      <button class="pk-btn pk-btn--wide" type="submit">Konto anlegen und starten</button>
      <div class="pk-or">oder</div><button class="pk-btn pk-btn--plain pk-btn--wide" type="button" data-restore>${icon("refresh")} Sicherung wiederherstellen</button></form>`, "Danach trägst du deine Kunden mit ihren PK95-Monitoring-Containern ein."));
  const form = sheetForm(async (v) => {
    const r = await POST("/api/setup", v);
    state.setup = false; history.replaceState({}, "", "/"); signedIn(r, v.username);
  });
  qs("[data-restore]", form).onclick = () => setupRestore(formValues(form).code);
}

// setupRestore puts a backup into a new installation, with its accounts and its certificate.
function setupRestore(code) {
  mount(sheet("Sicherung wiederherstellen", `<form novalidate>
      <p class="pk-muted">Spielt eine Sicherung samt Benutzern und Zertifikat in diese neue Installation ein. Danach meldest du dich mit deinem bisherigen Konto an.</p>
      ${formError()}
      ${field({ name: "code", label: "Einrichtungscode", placeholder: "ABCD-EFGH", mono: true, value: code, required: true })}
      ${field({ name: "file", label: "Sicherungsdatei", type: "file", required: true })}
      ${field({ name: "file_password", label: "Passwort der Datei", type: "password", hint: "Leer lassen, wenn die Datei direkt aus dem Ordner backups stammt." })}
      <button class="pk-btn pk-btn--wide" type="submit">Wiederherstellen</button>
      <button class="pk-btn pk-btn--plain pk-btn--wide" type="button" data-back>Zurück</button></form>`));
  const form = sheetForm((v) => restoreCall(() => uploadForm("/api/setup/restore", { code: v.code, file_password: v.file_password }, qs('[name="file"]', form).files[0])));
  qs("[data-back]", form).onclick = () => setupPage();
}

document.addEventListener("DOMContentLoaded", () => render()); // when all files have added their pages
