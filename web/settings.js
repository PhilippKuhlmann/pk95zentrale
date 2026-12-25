// PK95 Zentrale web UI: settings, backups, users and the own account.
"use strict";

function heartbeatState(h) {
  const s = h.status || {};
  if (!h.enabled) return "";
  if (s.error) return callout("yellow", "Das letzte Lebenszeichen kam nicht an", esc(s.error));
  return `<p class="pk-help">${s.last_ok ? `Zuletzt angekommen: ${esc(fmtTime(s.last_ok))}` : "Noch keines gesendet, seit der Server läuft."}</p>`;
}
const iconBtn = (attr, ic, label, red = false) => `<button class="pk-iconbtn${red ? " pk-iconbtn--red" : ""}" type="button" ${attr} ${tip(label)}>${icon(ic)}</button>`;
const pwField = (name = "password", label = "Dein Passwort") => ({ name, label, type: "password", required: true, autocomplete: "current-password", wide: true, hint: "Das Passwort, mit dem du dich anmeldest." });
const newPw = { type: "password", required: true, autocomplete: "new-password", hint: pwHint };
const notInDemo = (text, ic) => `<div class="pk-panel">${empty("In der Demo nicht zu sehen", text, "", ic)}</div>`;

// ---------- backups of the server ----------
const BKINDS = { __proto__: null, auto: "Täglich", manual: "Von Hand", restore: "Vor Wiederherstellung" };

// uploadForm sends a form with a file; the fields go first, the server checks them before it
// reads the file.
async function uploadForm(path, fields, file) {
  if (!file) throw Object.assign(new Error("Bitte eine Datei auswählen."), { fields: { file: "Bitte eine Datei auswählen." } });
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  fd.append("file", file);
  let res;
  try { res = await fetch(path, { method: "POST", headers: { "X-PK95": "1" }, credentials: "same-origin", body: fd }); }
  catch (e) { pk95ui.checkConnection(); throw Object.assign(new Error("Die Verbindung zum Server ist abgebrochen. Steht ein Reverse Proxy davor, lässt er so große Dateien vielleicht nicht durch."), { network: true }); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 413 && !data.error) throw new Error("Der Reverse Proxy vor dem Server lässt so große Dateien nicht durch.");
  if (!res.ok) throw Object.assign(new Error(data.error || `Fehler ${res.status}`), { fields: data.fields || null, status: res.status });
  return data;
}

// restoring waits for the restart with the restored backup and opens the sign-in.
function restoring() {
  qsa("dialog[open]").forEach((d) => { delete d.dataset.dirty; d.close(); });
  state.user = null; pageToken++; pageTick = null;
  mount(sheet("Wiederherstellung", `<div class="pk-actions" role="status"><span class="pk-spinner"></span> Der Server startet mit der Sicherung neu</div>
    <p class="pk-muted">Danach meldest du dich mit dem Konto und Passwort aus der Sicherung an.</p>
    <div data-late hidden>${callout("yellow", "Das dauert länger als üblich", "Hat sich mit der Sicherung das Zertifikat geändert, muss der Browser ihm erst wieder vertrauen.", `<a class="pk-btn pk-btn--plain" href="/">Neu laden</a>`)}</div>`));
  const began = Date.now();
  const tick = async () => {
    try { if ((await fetch("/api/session", { cache: "no-store" })).ok) { location.href = "/"; return; } } catch (e) { /* restarting */ }
    if (Date.now() - began > 20000) qs("[data-late]").hidden = false;
    setTimeout(tick, 1500);
  };
  setTimeout(tick, 2500);
}

// restoreCall sends a restore and waits for the restart. After 502 and 504 the server goes on:
// only the proxy in front of it gave up waiting.
async function restoreCall(fn) {
  try { await fn(); } catch (e) { if (e.status !== 502 && e.status !== 504) throw e; }
  restoring();
  return false;
}

async function backupPanel(box, alive) {
  let info = await GET("/api/serverbackup"), timer = 0;
  const cert = { name: "cert", label: "Zertifikat aus der Sicherung übernehmen", type: "checkbox", value: true, wide: true, hint: "Container und Fernseher vertrauen vielleicht diesem Zertifikat. Nur abwählen, wenn du seitdem ein neueres eigenes hinterlegt hast." };
  const warn = "Alle Daten und Einstellungen werden durch den Stand der Sicherung ersetzt, auch Benutzer und Passwörter. Der jetzige Stand wird vorher gesichert. Der Server startet neu, alle Anmeldungen enden.";
  const draw = () => {
    const i = info, files = i.files || [], sum = files.reduce((a, f) => a + f.size, 0);
    redraw(box, `${i.error ? callout("red", "Die letzte tägliche Sicherung ist fehlgeschlagen", esc(i.error)) : ""}
      ${panel("Sicherung", `<div class="pk-stack"><p class="pk-muted">Enthält die ganze Datenbank (Kunden mit ihren Zugangsdaten, Schwellwerte, Dashboards, Einstellungen, Verlauf, Benutzer) und das Zertifikat. Die Messwerte der Geräte sind nicht dabei.</p>
        ${kv([["Täglich", i.enabled ? `${pill("Aktiv", "green")} nächstes Mal ${esc(fmtTime(i.next, true))}, die letzten ${esc(i.keep)} bleiben` : pill("Deaktiviert")],
    ["Letzte Sicherung", i.running ? pill("Wird ausgeführt", "blue", true) : i.last ? esc(fmtTime(i.last, true)) : "noch keine"], ["Belegter Platz", esc(fmtBytes(sum))]])}
        <div class="pk-actions pk-actions--end"><button class="pk-btn pk-btn--plain" type="button" data-bk-plan>${icon("clock")} Zeitplan ändern</button><button class="pk-btn" type="button" data-bk-now${i.running ? " disabled" : ""}>${icon("archive")} Jetzt sichern</button></div></div>`)}
      ${panel("Vorhandene Sicherungen", files.length ? tableWrap(sortTh("Zeitpunkt") + sortTh("Art") + sortTh("Größe", "pk-table__num") + th('<span class="pk-sr">Aktionen</span>', "pk-table__act"), files.map((f) => {
      const at = fmtTime(f.created, true), n = esc(f.name);
      return `<tr><td class="pk-nowrap" data-value="${int(f.created)}"><b>${esc(at)}</b></td><td data-label="Art">${esc(BKINDS[f.kind] || f.kind)}</td><td data-label="Größe" class="pk-table__num" data-value="${int(f.size)}">${esc(fmtBytes(f.size))}</td>
          <td class="pk-table__act">${iconBtn(`data-bk-get="${n}"`, "download", `Sicherung vom ${at} herunterladen`)}${iconBtn(`data-bk-restore="${n}"`, "restore", `Sicherung vom ${at} wiederherstellen`)}${iconBtn(`data-bk-del="${n}"`, "trash", `Sicherung vom ${at} löschen`, true)}</td></tr>`;
    }).join("")) : `<div class="pk-pad">${empty("Noch keine Sicherung", "Die erste entsteht heute Nacht, oder du legst jetzt eine an.", "", "archive")}</div>`, { flush: true, foot: files.length ? plural(files.length, "Sicherung", "Sicherungen") : "" })}
      ${callout("", "Sicherungen auch woanders aufbewahren", "Diese Dateien liegen im Ordner <span class=\"pk-mono\">backups</span> auf demselben Server. Fällt er aus, sind auch sie weg. Lade regelmäßig eine herunter, oder nimm den Ordner in die Sicherung des Docker-Hosts auf.")}
      <section class="pk-panel"><div class="pk-setting"><div>Aus Datei wiederherstellen<small>Ersetzt alles durch den Stand einer Datei, die du früher heruntergeladen hast.</small></div><button class="pk-btn pk-btn--red" type="button" data-bk-upload>Datei wählen</button></div></section>`);
    clearTimeout(timer);
    if (i.running) timer = setTimeout(async () => { if (alive()) { info = await GET("/api/serverbackup").catch(() => info); if (alive()) draw(); } }, 3000);
    const at = (name) => fmtTime((files.find((f) => f.name === name) || {}).created, true);
    qs("[data-bk-now]", box).onclick = (e) => run(e.currentTarget, async () => { info = await POST("/api/serverbackup/run"); setTimeout(draw); }, "Gesichert.");
    qs("[data-bk-plan]", box).onclick = () => formDialog({
      title: "Tägliche Sicherung", cls: "",
      fields: [
        { name: "enabled", label: "Jeden Tag sichern", type: "checkbox", value: i.enabled, wide: true },
        { name: "time", label: "Uhrzeit", type: "time", value: i.time, wide: true, hint: "War der Server zu der Zeit aus, holt er die Sicherung nach." },
        { name: "keep", label: "So viele aufbewahren", type: "number", min: 1, max: 90, value: i.keep, wide: true, hint: "Ältere tägliche werden gelöscht. Von Hand erstellte bleiben." },
      ],
      submit: async (v) => { info = await PUT("/api/serverbackup", v); toast("Gespeichert."); draw(); },
    });
    qs("[data-bk-upload]", box).onclick = () => formDialog({
      title: "Aus Datei wiederherstellen", tone: "red", button: "Wiederherstellen", text: warn, cls: "",
      fields: [
        { name: "file", label: "Sicherungsdatei", type: "file", wide: true, required: true },
        { name: "file_password", label: "Passwort der Datei", type: "password", autocomplete: "off", wide: true, hint: "Beim Herunterladen vergeben. Leer lassen, wenn die Datei direkt aus dem Ordner backups stammt." },
        pwField(), cert,
      ],
      submit: (v, dl) => restoreCall(() => uploadForm("/api/serverbackup/restore", { password: v.password, file_password: v.file_password, cert: v.cert ? "1" : "" }, qs('[name="file"]', dl).files[0])),
    });
    qsa("[data-bk-restore]", box).forEach((b) => b.onclick = () => formDialog({
      title: `Sicherung vom ${at(b.dataset.bkRestore)} wiederherstellen?`, tone: "red", button: "Wiederherstellen", text: warn, cls: "",
      fields: [pwField(), cert],
      submit: (v) => restoreCall(() => POST(`/api/serverbackup/files/${enc(b.dataset.bkRestore)}/restore`, v)),
    }));
    qsa("[data-bk-get]", box).forEach((b) => b.onclick = () => formDialog({
      title: `Sicherung vom ${at(b.dataset.bkGet)} herunterladen`, button: "Herunterladen", cls: "",
      text: "Die Sicherung enthält alle Zugangsdaten der Zentrale und wird deshalb verschlüsselt. Ohne das Passwort der Datei lässt sie sich nicht wiederherstellen, also gut aufbewahren.",
      fields: [{ ...newPw, name: "file_password", label: "Neues Passwort für die Datei", wide: true }, { ...newPw, name: "repeat", label: "Passwort wiederholen", hint: "", wide: true }, pwField()],
      submit: async (v) => {
        if (v.file_password !== v.repeat) throw Object.assign(new Error("Die Passwörter stimmen nicht überein."), { fields: { repeat: "Stimmt nicht mit dem ersten überein." } });
        await downloadBackup(b.dataset.bkGet, v);
      },
    }));
    qsa("[data-bk-del]", box).forEach((b) => b.onclick = async () => {
      if (await confirmDialog({ title: `Sicherung vom ${at(b.dataset.bkDel)} löschen?`, text: "Sie lässt sich danach nicht mehr wiederherstellen." }))
        run(b, async () => { info = await DEL(`/api/serverbackup/files/${enc(b.dataset.bkDel)}`); draw(); }, "Sicherung gelöscht.");
    });
  };
  draw();
}

async function downloadBackup(name, v) {
  let res;
  try {
    res = await fetch(`/api/serverbackup/files/${enc(name)}/download`, { method: "POST", headers: { "X-PK95": "1", "Content-Type": "application/json" }, credentials: "same-origin",
      body: JSON.stringify({ password: v.password, file_password: v.file_password }) });
    if (!res.ok) { const d = await res.json().catch(() => ({})); throw Object.assign(new Error(d.error || `Fehler ${res.status}`), { fields: d.fields || null, status: res.status }); }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url; a.download = name.replace(/\.tar\.gz$/, "") + ".pk95backup";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { if (e.status) throw e; pk95ui.checkConnection(); throw new Error("Der Download ist abgebrochen."); }
}

// ---------- the own account (all roles) ----------
function accountPane() {
  const problem = passkeyProblem();
  return `${panel("Konto", kv([["Angemeldet als", `<b>${esc(state.user)}</b>`], ["Rolle", esc(ROLE_NAMES[state.role] || state.role)]]))}
      ${panel("Passwort ändern", `<form class="pk-form" data-pw novalidate>${formError()}
          ${field({ name: "old", label: "Aktuelles Passwort", type: "password", required: true, autocomplete: "current-password" })}
          ${field({ ...newPw, name: "new", label: "Neues Passwort", hint: `${pwHint} Andere Sitzungen werden abgemeldet, Passkeys gelten weiter.` })}
          ${saveRow("Passwort ändern")}</form>`)}
      <section class="pk-panel" data-totp>${nothing("Wird geladen")}</section>
      <section class="pk-panel pk-panel--flush"><div class="pk-panel__head"><h2 class="pk-panel__title">Passkeys</h2>${problem ? "" : `<button class="pk-btn pk-btn--plain" type="button" data-pk-add>${icon("plus")} Passkey anlegen</button>`}</div>
        <div class="pk-pad pk-stack"><p class="pk-muted">Ohne Benutzername und Passwort anmelden: mit Fingerabdruck, Gesicht, Geräte-PIN oder Sicherheitsschlüssel. Das Passwort funktioniert weiterhin.</p>
          ${problem ? callout("yellow", "Hier nicht möglich", esc(problem)) : ""}<div data-signed hidden>${callout("yellow", "Selbst signiertes Zertifikat", "Browser lassen Passkeys nur zu, wenn sie dem Zertifikat der Seite vertrauen. Eine bestätigte Warnung reicht nicht: Es braucht ein gültiges Zertifikat, zum Beispiel über einen Reverse Proxy.")}</div></div>
        <div data-passkeys></div></section>`;
}
function bindAccount(el, pks) {
  qs("[data-signed]", el).hidden = !pks.self_signed || !!passkeyProblem();
  const drawPasskeys = (list) => {
    redraw(qs("[data-passkeys]", el), list.length ? tableWrap(sortTh("Name") + sortTh("Gilt für") + sortTh("Angelegt", "pk-col-800") + sortTh("Zuletzt benutzt") + th('<span class="pk-sr">Aktionen</span>', "pk-table__act"),
      list.map((p) => `<tr><td class="pk-break--any"><b>${esc(p.name)}</b></td><td data-label="Gilt für" class="pk-break--any">${esc(p.rp_id)}</td>
        <td data-label="Angelegt" data-value="${int(p.created)}" class="pk-nowrap pk-col-800">${esc(fmtTime(p.created, true))}</td><td data-label="Zuletzt benutzt" data-value="${int(p.last_used)}">${when(p.last_used)}</td>
        <td class="pk-table__act">${iconBtn(`data-pk-del="${esc(p.id)}"`, "trash", `Passkey ${p.name} entfernen`, true)}</td></tr>`).join("")) : nothing("Noch kein Passkey."));
    qsa("[data-pk-del]", el).forEach((b) => b.onclick = async () => {
      const p = list.find((x) => String(x.id) === b.dataset.pkDel);
      if (await confirmDialog({ title: `Passkey ${p.name} entfernen?`, text: "Anmelden geht damit dann nicht mehr, und andere Sitzungen, die damit begonnen wurden, enden. Auf dem Gerät oder im Passwortmanager löschst du ihn bei Bedarf selbst.", button: "Entfernen" }))
        run(b, async () => { await DEL(`/api/passkeys/${enc(b.dataset.pkDel)}`); drawPasskeys((await GET("/api/passkeys")).passkeys || []); }, "Passkey entfernt.");
    });
  };
  drawPasskeys(pks.passkeys || []);
  const pkAdd = qs("[data-pk-add]", el);
  if (pkAdd) pkAdd.onclick = () => formDialog({
    title: "Passkey anlegen", button: "Weiter", cls: "",
    text: `Danach fragt der Browser, wo der Passkey gespeichert werden soll. Er gilt für ${esc(location.hostname)}.`,
    fields: [{ name: "name", label: "Name", required: true, value: deviceName(), placeholder: "z. B. Laptop", hint: "Damit du ihn in der Liste wiedererkennst.", wide: true }, pwField()],
    submit: async (v) => {
      const b = await POST("/api/passkeys/begin", { name: v.name.trim(), password: v.password });
      await POST("/api/passkeys", { id: b.id, credential: await passkeyCreate(b.options) });
      drawPasskeys((await GET("/api/passkeys")).passkeys || []);
      toast("Passkey angelegt.");
    },
  });
  const pf = qs("[data-pw]", el);
  formSubmit(pf, async (v) => { await POST("/api/account/password", { old: v.old, new: v.new }); pf.reset(); toast("Passwort geändert. Andere Sitzungen wurden abgemeldet."); });
  bindTOTP(qs("[data-totp]", el));
}

// bindTOTP fills the panel of the two-factor sign-in (TOTP): set up, new recovery codes, off.
async function bindTOTP(box) {
  const title = `<div class="pk-panel__head"><h2 class="pk-panel__title">Zwei-Faktor-Anmeldung</h2></div>`;
  const draw = (t) => {
    box.innerHTML = `${title}<div class="pk-stack"><p class="pk-muted">Nach dem Passwort zusätzlich ein Code aus einer Authenticator-App oder einem Passwortmanager. Die Anmeldung mit Passkey braucht keinen Code.</p>
      ${kv([["Status", t.enabled ? pill("Aktiv", "green") : pill("Deaktiviert")], t.enabled && ["Wiederherstellungscodes", `${int(t.recovery_left)} übrig`]])}
      ${t.enabled && t.recovery_left <= 3 ? callout("yellow", "Nur noch wenige Wiederherstellungscodes", "Erzeuge neue, solange du dein Telefon hast.") : ""}
      <div class="pk-actions pk-actions--end">${t.enabled
    ? `<button class="pk-btn pk-btn--plain" type="button" data-totp-off>Abschalten</button><button class="pk-btn pk-btn--plain" type="button" data-totp-codes>Neue Wiederherstellungscodes</button>`
    : `<button class="pk-btn" type="button" data-totp-on>Einrichten</button>`}</div></div>`;
    const on = (sel, fn) => { const b = qs(sel, box); if (b) b.onclick = fn; };
    on("[data-totp-on]", () => formDialog({
      title: "Zwei-Faktor-Anmeldung einrichten", button: "Weiter", cls: "", fields: [pwField()],
      submit: async (v) => { const b = await POST("/api/account/totp/begin", { password: v.password }); setTimeout(() => confirm(b), 0); },
    }));
    on("[data-totp-codes]", () => formDialog({
      title: "Neue Wiederherstellungscodes", button: "Erzeugen", cls: "", fields: [pwField()],
      text: "Die bisherigen Codes gelten danach nicht mehr.",
      submit: async (v) => { const r = await POST("/api/account/totp/recovery", { password: v.password }); setTimeout(() => showCodes(r.codes), 0); },
    }));
    on("[data-totp-off]", () => formDialog({
      title: "Zwei-Faktor-Anmeldung abschalten?", tone: "red", button: "Abschalten", cls: "", fields: [pwField()],
      text: "Danach reicht wieder das Passwort. Die Wiederherstellungscodes verfallen.",
      submit: async (v) => { draw(await POST("/api/account/totp/disable", { password: v.password })); toast("Zwei-Faktor-Anmeldung abgeschaltet."); },
    }));
  };
  // confirm shows the QR code; a code from the app turns it on.
  const confirm = (b) => formDialog({
    title: "Mit der App verbinden", button: "Einschalten", cls: "",
    text: "Scanne den QR-Code mit deiner Authenticator-App und gib dann den Code ein, den sie anzeigt.",
    fields: [{ type: "html", name: "qr", wide: true, html: `<img class="ze-qr" src="${esc(b.qr)}" alt="QR-Code für die Authenticator-App" width="196" height="196">
        <details class="pk-more"><summary>${icon("chevron-down")} Schlüssel von Hand eingeben</summary><div class="pk-stack">
          <div class="pk-command"><pre>${esc(b.secret.match(/.{1,4}/g).join(" "))}</pre><button class="pk-iconbtn" type="button" data-pk-copy="${esc(b.secret)}" ${tip("Schlüssel kopieren")}>${icon("copy")}</button></div>
          <p class="pk-help">Zeitbasiert (TOTP), 6 Stellen, 30 Sekunden.</p></div></details>` },
      { name: "code", label: "Code aus der App", required: true, mono: true, autocomplete: "one-time-code", placeholder: "123456", wide: true }],
    submit: async (v) => { const r = await POST("/api/account/totp", { id: b.id, code: v.code }); setTimeout(() => showCodes(r.codes), 0); },
  });
  // showCodes shows the recovery codes, only this once.
  const showCodes = (codes) => {
    const d = openDialog(dialogHTML({
      title: "Wiederherstellungscodes",
      body: `<p>Jeder Code ersetzt einmal den Code aus der App, falls das Telefon fehlt. Bewahre sie sicher auf, zum Beispiel im Passwortmanager.</p>${codeBlock(codes.join("\n"))}${callout("yellow", "Jetzt kopieren", "Die Codes werden nur dieses eine Mal angezeigt.")}`,
      foot: `<button class="pk-btn" type="button" data-pk-close>Fertig</button>`,
    }));
    d.addEventListener("close", async () => { try { draw(await GET("/api/account/totp")); } catch (e) { toastErr(e); } });
    qs("[data-pk-copy]", d).focus();
  };
  try { draw(await GET("/api/account/totp")); } catch (e) { box.innerHTML = title + callout("red", "Konnte nicht geladen werden", esc(e.message)); }
}

// ---------- accounts and their roles (administrators only) ----------
async function usersPanel(box) {
  if (state.pub) { box.innerHTML = notInDemo("Hier legst du Benutzer an und vergibst Rollen.", "users"); return; }
  const draw = (users) => {
    redraw(box, panel("Benutzer", tableWrap(sortTh("Benutzer") + sortTh("Rolle") + sortTh("Passkeys", "pk-table__num pk-col-1280") + sortTh("Zwei-Faktor", "pk-col-1280") + sortTh("Zuletzt angemeldet") + th('<span class="pk-sr">Aktionen</span>', "pk-table__act"),
      users.map((u) => {
        const ib = (act, ic, label, red) => iconBtn(`data-u-${act}="${esc(u.id)}"`, ic, `${u.username}: ${label}`, red);
        return `<tr><td class="pk-break--any"><b>${esc(u.username)}</b>${u.me ? ' <span class="pk-tag">Du</span>' : ""}<small>angelegt ${esc(fmtTime(u.created, true))}</small></td>
        <td data-label="Rolle">${esc(ROLE_NAMES[u.role] || u.role)}</td>
        <td data-label="Passkeys" class="pk-table__num pk-col-1280">${int(u.passkeys)}</td>
        <td data-label="Zwei-Faktor" class="pk-col-1280">${u.totp ? pill("Aktiv", "green") : pill("Deaktiviert")}</td>
        <td data-label="Zuletzt angemeldet" data-value="${int(u.last_login)}">${when(u.last_login)}</td>
        <td class="pk-table__act">${u.me ? "" : `${ib("role", "pencil", "Rolle ändern")}${ib("pw", "key", "Neues Passwort")}${u.passkeys ? ib("pk", "lock", "Passkeys entfernen") : ""}${u.totp ? ib("totp", "shield", "Zwei-Faktor-Anmeldung zurücksetzen") : ""}${ib("del", "trash", "Löschen", true)}`}</td></tr>`;
      }).join("")), { flush: true, foot: plural(users.length, "Benutzer", "Benutzer"), actions: `<button class="pk-btn" type="button" data-u-add>${icon("plus")} Benutzer anlegen</button>` }) +
      panel("Was die Rollen dürfen", kv(Object.keys(ROLE_HELP).map((k) => [ROLE_NAMES[k], esc(ROLE_HELP[k])]))));
    const on = (act, fn) => qsa(`[data-u-${act}]`, box).forEach((b) => b.onclick = () => fn(users.find((u) => String(u.id) === b.getAttribute(`data-u-${act}`)), b));
    const ends = "Das Konto wird überall abgemeldet.";
    qs("[data-u-add]", box).onclick = () => formDialog({
      title: "Benutzer anlegen", button: "Anlegen", cls: "",
      fields: [{ name: "username", label: "Benutzername", required: true, wide: true, placeholder: "z. B. m.muster" },
        { ...newPw, name: "password", label: "Erstes Passwort", wide: true, hint: `${pwHint} Der Benutzer ändert es unter „Mein Konto“.` },
        { name: "role", label: "Rolle", type: "radio", value: "viewer", options: roleOptions() }],
      submit: async (v) => { draw((await POST("/api/users", v)).users); toast("Benutzer angelegt."); },
    });
    on("role", (u) => formDialog({
      title: `Rolle von ${u.username}`, cls: "", text: ends,
      fields: [{ name: "role", label: "Rolle", type: "radio", value: u.role, options: roleOptions() }],
      submit: async (v) => { draw((await PUT(`/api/users/${enc(u.id)}`, v)).users); toast("Gespeichert."); },
    }));
    on("pw", (u) => formDialog({
      title: `Neues Passwort für ${u.username}`, cls: "", text: ends + (u.passkeys ? " Die Passkeys gelten weiter." : ""),
      fields: [{ ...newPw, name: "password", label: "Neues Passwort", wide: true }],
      submit: async (v) => { draw((await POST(`/api/users/${enc(u.id)}/password`, v)).users); toast("Passwort gesetzt."); },
    }));
    on("pk", async (u, b) => {
      if (await confirmDialog({ title: `Passkeys von ${u.username} entfernen?`, text: `Anmelden geht dann nur noch mit dem Passwort. ${ends}`, button: "Entfernen" }))
        run(b, async () => draw((await DEL(`/api/users/${enc(u.id)}/passkeys`)).users), "Passkeys entfernt.");
    });
    on("totp", async (u, b) => {
      if (await confirmDialog({ title: `Zwei-Faktor-Anmeldung von ${u.username} zurücksetzen?`, text: `Danach reicht das Passwort, bis sie unter „Mein Konto“ neu eingerichtet ist. Hilft zum Beispiel, wenn das Telefon verloren ist. ${ends}`, button: "Zurücksetzen" }))
        run(b, async () => draw((await DEL(`/api/users/${enc(u.id)}/totp`)).users), "Zwei-Faktor-Anmeldung zurückgesetzt.");
    });
    on("del", async (u, b) => {
      if (await confirmDialog({ title: `${u.username} löschen?`, text: "Das Konto wird überall abgemeldet und entfernt." }))
        run(b, async () => draw((await DEL(`/api/users/${enc(u.id)}`)).users), "Benutzer gelöscht.");
    });
  };
  draw((await GET("/api/users")).users);
}

// ---------- settings ----------
const STABS = [["general", "Allgemein", "cog"], ["notify", "Benachrichtigungen", "bell"], ["backup", "Sicherung", "archive"], ["users", "Benutzer", "users"], ["account", "Mein Konto", "user"]];

PAGES["/settings"] = async (el, token) => {
  if (!can("admin")) { // the own account is all there is
    const pks = await GET("/api/passkeys");
    if (token !== pageToken) return;
    el.innerHTML = pageHead("Mein Konto") + `<div class="pk-stack pk-narrow">${accountPane()}</div>`;
    bindAccount(el, pks);
    return;
  }
  const [sys, set, pks] = await Promise.all([GET("/api/system"), GET("/api/settings"), GET("/api/passkeys")]);
  if (token !== pageToken) return;
  const g = set.general || {}, n = set.notify || {}, al = set.alerts || {}, envv = set.env || {}, sess = set.sessions || {}, hbt = set.heartbeat || {};
  const times = (list, cur, unit) => [[0, "Nie"], ...[...new Set([...list, cur])].filter(Boolean).sort((a, b) => a - b).map((v) => [v, sessionTime(v * unit)])];
  const secret = (k, spec) => field({ ...spec, name: k, type: "password", ...(n["has_" + k] ? { placeholder: "unverändert", hint: "Gespeichert. Leer lassen, um es zu behalten." } : {}) });
  const part = (title, body) => `<fieldset class="pk-group pk-form__wide"><legend>${title}</legend><div class="pk-form">${body}</div></fieldset>`;
  let cur = STABS.some(([k]) => k === location.hash.slice(1)) ? location.hash.slice(1) : "general";
  const pane = (k, html) => `<div class="pk-stack pk-narrow" data-spane="${k}"${k === cur ? "" : " hidden"}>${html}</div>`;
  el.innerHTML = pageHead("Einstellungen", "Für die Zentrale. Einen Kunden stellst du auf seiner Seite ein.") + `<nav class="pk-tabbar" aria-label="Bereiche">${STABS.map(([k, l, ic]) => `<a href="/settings${k === "general" ? "" : "#" + k}" data-stab="${k}"${k === cur ? ' aria-current="page"' : ""}>${icon(ic)}${l}</a>`).join("")}</nav>` +
    pane("general", `
      ${panel("Allgemein", `<form class="pk-form" data-general novalidate>${formError()}
          ${field({ name: "name", label: "Name der Zentrale", value: envv.name || g.name, placeholder: "z. B. IT-Service Muster", hint: envv.name ? "Durch PK95ZEN_NAME festgelegt." : "Steht oben in der Leiste und in Benachrichtigungen." })}
          ${field({ name: "retention_days", label: "Verlauf aufbewahren (Tage)", type: "number", min: 7, max: 3650, value: g.retention_days, hint: "Zustände, beendete Alarme und Ereignisse." })}
          ${field({ name: "public_url", label: "Adresse der Zentrale", value: envv.public_url || g.public_url, mono: true, wide: true, placeholder: location.origin, hint: envv.public_url ? "Durch PK95ZEN_PUBLIC_URL festgelegt." : "Unter dieser Adresse erreichen die Container die Zentrale. Leer: die Adresse aus dem Browser." })}
          ${saveRow()}</form>`)}
      ${panel("Abmeldung", `<form class="pk-form" data-sessions novalidate>${formError()}
          <p class="pk-form__wide pk-muted">Wann eine Anmeldung von selbst endet. Zwei Minuten vorher fragt die Oberfläche nach.</p>
          ${field({ name: "idle_minutes", label: "Ohne Benutzung abmelden nach", type: "select", value: sess.idle_minutes, options: times([15, 30, 60, 120, 240, 480], sess.idle_minutes, 1), hint: "Dass sich eine Seite selbst aktualisiert, zählt nicht als Benutzung." })}
          ${field({ name: "max_hours", label: "Höchstens angemeldet", type: "select", value: sess.max_hours, options: times([8, 12, 24, 72, 168], sess.max_hours, 60), hint: "Danach ist eine neue Anmeldung nötig, auch bei Benutzung." })}
          ${saveRow()}</form>`)}
      ${panel("System", `<div class="pk-stack">${kv([["Version", `PK95 Zentrale ${esc(sys.version)}${sys.demo ? ' <span class="pk-tag">Demo</span>' : ""}`],
    ["Push-URL für die Container", copyValue(sys.push_url)],
    sys.fingerprint && ["Zertifikat", `${sys.trusted ? pill("Gültig", "green") : pill("Selbst signiert", "yellow")}<br>${copyValue(sys.fingerprint)}`],
    ["Läuft seit", sys.started ? `${esc(fmtTime(sys.started, true))} (${esc(fmtUptime(nowSec() - sys.started))})` : "—"],
    ["Kunden", esc(fmtNum(sys.instances, 0))], ["Geräte", esc(fmtNum(sys.devices, 0))], ["Datenbank", esc(fmtBytes(sys.db_size))], ["Datenverzeichnis", `<span class="pk-mono">${esc(sys.data_dir || "—")}</span>`]])}
        ${sys.fingerprint && !sys.trusted ? callout("yellow", "Container nehmen dieses Zertifikat nicht an", "Sie prüfen beim Push das Zertifikat der Zentrale. Stell sie hinter einen Reverse Proxy mit gültigem Zertifikat oder leg ein eigenes als cert.pem und key.pem in das Datenverzeichnis.") : ""}</div>`)}`) +
    pane("notify", `
      ${panel("Was die Zentrale meldet", `<form class="pk-form" data-alerts novalidate>${formError()}
          <p class="pk-form__wide pk-muted">Die Container benachrichtigen ihre eigenen Empfänger. Die Zentrale meldet, was nur sie sieht: einen Container, der schweigt. Auf Wunsch leitet sie die Alarme aller Kunden weiter.</p>
          ${field({ name: "offline", label: "Kunde offline und wieder da", type: "checkbox", value: al.offline, wide: true, hint: "Wenn drei Intervalle, mindestens 5 Minuten, keine Daten kommen oder der Abruf fehlschlägt." })}
          ${field({ name: "forward", label: "Alarme der Kunden weiterleiten", type: "select", value: al.forward || "", wide: true, options: [["", "Nein, nur anzeigen"], ["crit", "Nur kritische"], ["all", "Warnungen und kritische"]], hint: "Neue Alarme und „Wieder OK“, mit bis zu einem Intervall Verzögerung." })}
          ${saveRow()}</form>`)}
      ${panel("Wege der Benachrichtigung", `<form class="pk-form" data-notify novalidate>${formError()}
          ${field({ name: "min_severity", label: "Melden ab", type: "select", value: n.min_severity || "warning", options: [["info", "Alles, auch „Wieder da“ und Systemmeldungen"], ["warning", "Warnungen und kritische"], ["critical", "Nur kritische"]], wide: true })}
          ${part("E-Mail", `
            ${field({ name: "mail_enabled", label: "Per E-Mail", type: "checkbox", value: n.mail_enabled, wide: true })}
            ${field({ name: "smtp_host", label: "SMTP-Server", value: n.smtp_host, mono: true, placeholder: "smtp.example.org" })}
            ${field({ name: "smtp_port", label: "Port", type: "number", value: n.smtp_port || 587 })}
            ${field({ name: "smtp_security", label: "Verschlüsselung", type: "select", value: n.smtp_security || "starttls", options: [["starttls", "STARTTLS (587)"], ["tls", "TLS (465)"], ["none", "Keine"]] })}
            ${field({ name: "smtp_user", label: "Benutzer", value: n.smtp_user })}
            ${secret("smtp_password", { label: "Passwort" })}
            ${field({ name: "mail_from", label: "Absender", value: n.mail_from, placeholder: "zentrale@example.org" })}
            ${field({ name: "mail_to", label: "Empfänger", value: n.mail_to, placeholder: "ich@example.org, du@example.org", wide: true })}
            ${field({ name: "mail_links", label: "Knopf „Ansehen“ in Mails", type: "checkbox", value: n.mail_links, wide: true })}`)}
          ${part("Push", `
            ${field({ name: "hook_enabled", label: "Per Push (ntfy, Gotify, Webhook)", type: "checkbox", value: n.hook_enabled, wide: true })}
            ${field({ name: "hook_kind", label: "Art", type: "select", value: n.hook_kind || "ntfy", options: [["ntfy", "ntfy"], ["gotify", "Gotify"], ["json", "Webhook (JSON)"]] })}
            ${secret("hook_token", { label: "Token" })}
            ${field({ name: "hook_url", label: "URL", value: n.hook_url, mono: true, placeholder: "https://ntfy.example.org/mein-thema", wide: true })}`)}
          ${part("Telegram", `
            ${field({ name: "telegram_enabled", label: "Per Telegram", type: "checkbox", value: n.telegram_enabled, wide: true, hint: "Bot bei @BotFather anlegen, dem Bot eine Nachricht schreiben oder ihn in die Gruppe aufnehmen, dann „Chat-ID ermitteln“." })}
            ${secret("telegram_token", { label: "Bot-Token", mono: true, wide: true, placeholder: "123456789:AA…" })}
            ${field({ name: "telegram_chat", label: "Chat-ID", value: n.telegram_chat, mono: true, placeholder: "z. B. 123456789 oder -100…", button: "Chat-ID ermitteln", wide: true })}
            ${field({ type: "html", name: "telegram_found", wide: true, html: `<div data-tg-chats></div>` })}`)}
          ${saveRow("Speichern", `<button class="pk-btn pk-btn--plain" type="button" data-test>Testnachricht senden</button>`)}</form>`)}
      ${panel("Lebenszeichen", `<form class="pk-form" data-heartbeat novalidate>${formError()}
          <p class="pk-form__wide pk-muted">Ruft regelmäßig eine Adresse außerhalb auf, zum Beispiel bei PK95 Uptime, Uptime Kuma oder healthchecks.io. Fällt die Zentrale selbst aus, bleiben die Aufrufe aus, und der andere Dienst schlägt Alarm.</p>
          ${field({ name: "enabled", label: "Lebenszeichen senden", type: "checkbox", value: hbt.enabled, wide: true })}
          ${field({ name: "url", label: "Adresse", value: hbt.url, mono: true, wide: true, placeholder: "https://uptime.example.org/api/push/TOKEN" })}
          ${field({ name: "interval", label: "Alle (Minuten)", type: "number", min: 1, max: 60, value: hbt.interval || 1, hint: "Beim anderen Dienst mindestens das Doppelte als Wartezeit einstellen." })}
          <div class="pk-form__wide" data-hb-state>${heartbeatState(hbt)}</div>
          ${saveRow()}</form>`)}`) +
    pane("backup", loadingPanel()) + pane("users", loadingPanel()) + pane("account", accountPane());
  const stabs = qsa("[data-stab]", el);
  stabs.forEach((b) => b.onclick = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return; // a new tab or window
    e.preventDefault(); e.stopPropagation();
    const k = cur = b.dataset.stab;
    stabs.forEach((x) => { if (x === b) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
    qsa("[data-spane]", el).forEach((x) => { x.hidden = x.dataset.spane !== k; });
    history.replaceState({}, "", location.pathname + (k === "general" ? "" : "#" + k));
  });
  if (envv.name) qs('[name="name"]', el).disabled = true;
  if (envv.public_url) qs('[name="public_url"]', el).disabled = true;

  formSubmit(qs("[data-general]", el), async (v) => {
    const body = { retention_days: v.retention_days };
    if (!envv.name) body.name = (v.name || "").trim();
    if (!envv.public_url) body.public_url = (v.public_url || "").trim();
    await PUT("/api/settings", { general: body });
    if (!envv.name) setName(body.name);
    toast("Gespeichert.");
  }, "general");
  formSubmit(qs("[data-sessions]", el), async (v) => { await PUT("/api/settings", { sessions: { idle_minutes: Number(v.idle_minutes), max_hours: Number(v.max_hours) } }); toast("Gespeichert."); }, "sessions");
  formSubmit(qs("[data-alerts]", el), async (v) => { await PUT("/api/settings", { alerts: { offline: v.offline, forward: v.forward } }); toast("Gespeichert."); }, "alerts");

  const nf = qs("[data-notify]", el);
  const nv = () => { const v = formValues(nf); delete v.tg_pick; v.smtp_port = Number(v.smtp_port) || 587; return { notify: v }; };
  formSubmit(nf, async () => { await PUT("/api/settings", nv()); toast("Gespeichert."); }, "notify");
  const tgBtn = qs('[data-fbtn="telegram_chat"]', el), tgBox = qs("[data-tg-chats]", el);
  tgBtn.onclick = () => run(tgBtn, async () => {
    showErrors(nf, null);
    tgBox.innerHTML = "";
    let r;
    try { r = await POST("/api/settings/telegram/chats", { token: qs('[name="telegram_token"]', nf).value }); }
    catch (err) { showErrors(nf, err); return; }
    const chats = r.chats || [];
    const take = (c) => { qs('[name="telegram_chat"]', nf).value = String(c.id); qs('[name="telegram_enabled"]', nf).checked = true; nf.dataset.dirty = "1"; tgBox.innerHTML = ""; toast(`Chat ${c.title || c.id} übernommen. Jetzt speichern.`); };
    if (!chats.length) { tgBox.innerHTML = callout("yellow", "Noch keine Nachricht an den Bot", "Schreib dem Bot in Telegram etwas, zum Beispiel /start, dann noch einmal „Chat-ID ermitteln“."); return; }
    if (chats.length === 1) { take(chats[0]); return; }
    const kind = { private: "Person", group: "Gruppe", supergroup: "Gruppe", channel: "Kanal" };
    tgBox.innerHTML = `<fieldset class="pk-group"><legend>Welcher Chat?</legend><div class="pk-stack">${chats.map((c, i) => `<label class="pk-check"><input type="radio" name="tg_pick" value="${i}"><span>${esc(c.title || String(c.id))}<small>${esc(kind[c.type] || c.type)} · ${esc(c.id)}</small></span></label>`).join("")}</div></fieldset>`;
    qsa('[name="tg_pick"]', tgBox).forEach((x) => x.onchange = () => take(chats[+x.value]));
  });
  qs("[data-test]", el).onclick = (e) => busy(e.currentTarget, async () => {
    showErrors(nf, null);
    try { await POST("/api/settings/test", nv()); toast("Testnachricht verschickt."); }
    catch (err) { showErrors(nf, stripErr(err, "notify")); }
  });
  const hbForm = qs("[data-heartbeat]", el);
  formSubmit(hbForm, async (v) => {
    const r = await PUT("/api/settings", { heartbeat: { enabled: v.enabled, url: v.url.trim(), interval: v.interval || 1 } });
    qs("[data-hb-state]", hbForm).innerHTML = heartbeatState(r.heartbeat || {});
    toast(v.enabled ? "Gespeichert. Das erste Lebenszeichen geht in spätestens 30 Sekunden hinaus." : "Gespeichert.");
  }, "heartbeat");

  const lazy = (k, fn, what) => { const box = qs(`[data-spane="${k}"]`, el); fn(box).catch((e) => { box.innerHTML = callout("red", `${what} konnten nicht geladen werden`, esc(e.message)); }); };
  lazy("backup", (box) => state.pub ? Promise.resolve(box.innerHTML = notInDemo("Hier sichert sich die Zentrale jede Nacht selbst, und du stellst Sicherungen wieder her.", "archive")) : backupPanel(box, () => token === pageToken), "Die Sicherungen");
  lazy("users", usersPanel, "Die Benutzer");
  bindAccount(el, pks);
};
