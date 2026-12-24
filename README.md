# PK95 Monitoring Zentrale

Ein Ort für alle PK95-Monitoring-Container: Jeder Container ist hier ein **Kunde**. Die Zentrale zeigt
alle Kunden, Geräte und Alarme zusammen, merkt, wenn ein Container schweigt, gibt Schwellwerte für alle Kunden vor,
bringt Dashboards auf den Fernseher und leitet auf Wunsch die Alarme aller Kunden an eine Stelle weiter. Gleiches Design und gleiche Technik wie PK95 Monitoring: ein Go-Programm,
SQLite, eigene Weboberfläche.

Teil von PK95, mehr auf [pk95.de/produkte/zentrale/](https://pk95.de/produkte/zentrale/).

```
Kunde A: pk95monitoring ──POST /api/v1/push (Zusammenfassung alle N Min., Bearer pk95z_…)──┐
Kunde B: pk95monitoring ──POST /api/v1/push ───────────────────────────────────────────────┤
                                                                                           ▼
Kunde C: pk95monitoring ◀──GET /api/v1/summary (API-Token pk95_…, jede Minute)── Zentrale ──▶ E-Mail, Telegram, ntfy, Gotify, Webhook
```

- **Push (empfohlen):** Der Container schickt seine Zusammenfassung selbst – auch hinter Firewall oder NAT beim
  Kunden, ohne offenen Port. Nur die Zentrale muss erreichbar sein.
- **Abruf:** Die Zentrale holt `/api/v1/summary` vom Container. Dessen selbst signiertes Zertifikat wird per
  SHA-256-Fingerabdruck gepinnt („Verbindung testen“ zeigt ihn an und übernimmt ihn auf Knopfdruck).

Auf beiden Wegen kommen alle Checks und Messwerte der Geräte mit, siehe [Geräte ansehen](#geräte-ansehen).

## Was die Zentrale zeigt

- **Übersicht:** Gesamtzustand, Kacheln je Zustand (Nicht erreichbar, Kritisch, Warnung, OK, Wartung, Wartet auf
  Daten), eine Karte je Kunde nach Ordnern, offene Alarme aller Kunden, Ereignisse.
- **Kunden:** Tabelle mit Filter (Zustand, Ordner, Suche), Erreichbarkeit und Alarmen der letzten 30 Tage. Je Kunde:
  Geräte-Kacheln, **Zustandsbalken über
  7 Tage** mit Erreichbarkeit (7 und 30 Tage), Geräte mit Problemen, Gerätetabelle, Alarme (aktiv und Verlauf),
  Schwellwerte, eigenes Dashboard, Verbindung (Push-URL, neuer Token, Abruf-Einstellungen), Wartungsfenster, Link ins Monitoring des Kunden.
- **Geräte:** alle Geräte aller Kunden mit Filtern (Zustand, Kunde, Typ); der Name öffnet
  das Gerät mit allen Diensten und Diagrammen.
- **Alarme:** nicht erreichbare Kunden und aktive Alarme, nach Kunde gruppiert; Verlauf.
- **Ereignisse:** Kunde nicht erreichbar / wieder da, Zustandswechsel, neue und beendete Alarme, Änderungen.

## Geräte ansehen

Das Monitoring beim Kunden ist von außen meist nicht erreichbar. Deshalb schickt jeder Container alle Checks mit ihren
Messwerten mit. Die Geräte sehen in der Zentrale genauso aus wie im Monitoring beim Kunden:

- **Gerät:** alle Dienste mit Zustand, Zusammenfassung und Verlauf der letzten 6 Stunden, als Liste oder Kacheln, mit
  Filter und „Auffällig“. Dazu die Reiter **Alle Diagramme** und **Alarme**. Angehängte Agents stehen beim Gerät dabei.
- **Dienst** (Klick auf eine Zeile): aktueller Wert, Erklärung, **Diagramme** von 1 Stunde bis 1 Jahr oder für einen
  eigenen Zeitraum (hineinziehen vergrößert), alle Werte und Angaben, geltende Schwellwerte mit Herkunft, Alarmverlauf.
- Updates, Sicherungen und Systemprotokolle, die im Monitoring eigene Seiten haben, stehen hier als Dienste beim Gerät.

Die Zentrale zeigt nur an. Checks übernehmen, ausblenden, quittieren oder sofort prüfen geht im Monitoring des Kunden.

Der Verlauf beginnt mit der ersten Übertragung und hat einen Messpunkt je Übertragung (Standard: alle 5 Minuten). Wer es
feiner braucht, stellt im Container ein kürzeres Intervall ein. Ist ein Kunde nicht erreichbar, bleibt der letzte Stand
mit seiner Uhrzeit zu sehen.

Voraussetzung ist eine Version von PK95 Monitoring, die Messwerte übermittelt; einzustellen ist nichts. Abschalten lässt
es sich im Container unter *Einstellungen → Schnittstellen → Zentrale*.

**Speicherplatz:** Die Werte liegen in `/data/metrics.db`: einzeln für 3 Tage, je Stunde für 60 Tage, je Tag für
400 Tage. Ein Kunde mit gut 20 Geräten (rund 770 Messreihen) belegt nach einem Jahr etwa 90 MB. Die Sicherung der
Zentrale enthält sie nicht: Nach einem Umzug beginnt der Verlauf neu, außer du kopierst die Datei bei gestopptem
Container mit.

## Dashboards und Fernseher

Unter **Dashboards** stellst du Übersichten aus Kacheln zusammen: Gesamtzustand, Kundenfelder, offene Probleme, Zahl,
Ring, Balken, Alarmverlauf, Zustandsbalken, Ereignisse, Text und Uhr. Kacheln lassen sich verschieben, vergrößern und
kopieren; Vorlagen gibt es für den Leitstand, die Kundenwand und einen einzelnen Kunden.

- **Welche Kunden:** alle, die in bestimmten Ordnern oder einzeln ausgewählte.
- **Mit oder ohne Kundennamen:** Anonymisiert steht „Kunde 3“ (die Nummer bleibt immer gleich) oder das Kürzel, das am
  Kunden eingetragen ist. Gerätenamen, Adressen und Meldungen werden durch die Art ersetzt („Server 2 · Festplatte“).
  Das macht der Server: Der Browser des Fernsehers bekommt die echten Namen gar nicht erst. Selbst geschriebene
  Überschriften und Texte bitte trotzdem prüfen, darin ersetzt die Zentrale nur bekannte Kundennamen.
- **Fernseher:** Jeder bekommt einen eigenen geheimen Link (`/screen#…`), zeigt nur die gewählten Dashboards, wechselt
  sie auf Wunsch durch und braucht keine Anmeldung. Er kann Anonymisierung erzwingen, aber nie aufheben. Den Link wie
  ein Passwort behandeln; ein neuer macht den alten ungültig.

## Zentrale Schwellwerte

Unter **Schwellwerte** legst du Grenzen einmal für alle Kunden fest, am Kunden Abweichungen davon. Der Container bekommt
sie mit der Antwort auf seinen nächsten Push. Es gilt der erste Treffer:

eigene Schwellwerte im Container (Gerät → Profil → alle Geräte) → Abweichung für den Kunden → alle Kunden → eingebauter
Standard

Die Seite zeigt je Kunde, ob die Werte aktiv sind. Voraussetzungen: Verbindung per **Push** (beim Abruf darf die Zentrale
nur lesen) und eine Version von PK95 Monitoring, die zentrale Schwellwerte kennt; ältere stehen auf „Update nötig“. Im
Container lässt es sich abschalten, in der Zentrale lassen sich einzelne Kunden ausnehmen.

## Benachrichtigungen

Die Container benachrichtigen ihre eigenen Empfänger. Die Zentrale ergänzt, was nur sie sieht:

- **Kunde nicht erreichbar** (kritisch): drei Intervalle (mindestens 5 Minuten) keine Zusammenfassung oder der
  Abruf schlägt fehl – und „wieder erreichbar“, wenn sie zurück ist. Standardmäßig an.
- **Alarme weiterleiten** (optional): neue Alarme und „Wieder OK“ aller Kunden, nur kritische oder alle.

Keine Benachrichtigungen für deaktivierte Kunden, Kunden mit „Keine Benachrichtigungen“ und während eines
Wartungsfensters. Wege: E-Mail, Telegram, ntfy, Gotify, Webhook (derselbe Code wie in PK95 Monitoring).

Fällt ein Kunde während der Wartung aus und ist danach noch weg, kommt die Meldung, sobald die Wartung endet.

**Lebenszeichen** (*Einstellungen → Benachrichtigungen*, optional): Die Zentrale ruft jede Minute eine Adresse außerhalb auf,
z. B. bei PK95 Uptime, Uptime Kuma oder healthchecks.io. Fällt sie selbst aus, bleiben die Aufrufe aus, und der andere
Dienst schlägt Alarm.

## Benutzer und Anmeldung

| Rolle | Darf |
|---|---|
| Administrator | alles: Kunden, Schwellwerte, Fernseher, Einstellungen, Sicherungen, Benutzer |
| Bediener | Wartung setzen, jetzt abrufen, Dashboards bauen |
| Nur lesen | Kunden, Geräte, Alarme und Dashboards ansehen |

Jeder richtet unter **Konto** selbst eine **Zwei-Faktor-Anmeldung** (Authenticator-App, zehn Wiederherstellungscodes) und
**Passkeys** ein. Passkeys brauchen einen Hostnamen und ein Zertifikat, dem der Browser vertraut. Wer die Rolle, das
Passwort oder den zweiten Faktor eines Kontos ändert, meldet es überall ab. Anmeldungen enden nach 60 Minuten ohne
Benutzung und spätestens nach 12 Stunden (*Einstellungen → Allgemein*); Fernseher mit eigenem Link betrifft das nicht.

Kommt kein Administrator mehr hinein, setzt dieser Befehl ein neues Passwort und zeigt es an, mit `--reset-2fa` schaltet er
auch den zweiten Faktor ab:

```bash
docker exec <Container> pk95zentrale reset-password [--reset-2fa] <Benutzername>
```

## Sicherung der Zentrale

Jede Nacht um 3 Uhr sichert sich die Zentrale nach `/data/backups` (Datenbank und Zertifikat, die letzten sieben bleiben;
Uhrzeit und Anzahl unter *Einstellungen → Sicherung*). Schlägt das fehl, meldet sie es. Dort lässt sich auch von Hand
sichern, herunterladen (immer mit einem Passwort verschlüsselt) und wiederherstellen. Vor jeder Wiederherstellung sichert
sie den jetzigen Stand. In eine neue Installation spielst du eine Sicherung gleich bei der Ersteinrichtung ein.

Ist die laufende Datenbank beschädigt und lässt sich deshalb nicht mehr sichern, hebt die Zentrale vor der
Wiederherstellung ihre Dateien unverändert unter `/data/backups/damaged-…` auf. Das ist keine Sicherung: Der Ordner
erscheint nicht in der Liste und wird nie automatisch gelöscht.

Die Dateien in `/data/backups` sind unverschlüsselt und enthalten alle Zugangsdaten. Sie liegen auf demselben Server: Lade
regelmäßig eine herunter oder nimm den Ordner in die Sicherung des Docker-Hosts auf.

**Zurück zur vorherigen Version:** Ändert ein Update die Datenbank, liegt der Stand davor in `/data/pk95zentrale.db.bak`.
Container stoppen, `pk95zentrale.db-wal` und `-shm` löschen, die `.bak` nach `pk95zentrale.db` kopieren, altes Image starten.

## Schnellstart (Docker)

```bash
mkdir pk95zentrale && cd pk95zentrale
curl -fsSLO https://raw.githubusercontent.com/PhilippKuhlmann/pk95zentrale/main/docker-compose.yml
# in docker-compose.yml PK95ZEN_PUBLIC_URL setzen: die Adresse, an die die Container pushen
docker compose up -d
docker compose logs pk95zentrale     # Einrichtungscode
```

Das Image `ghcr.io/philippkuhlmann/pk95zentrale` gibt es für amd64 und arm64, als `:latest` und je Version. Aus einem
Checkout des Repositorys baut `docker compose up -d --build` es selbst (braucht BuildKit).

Die Compose-Datei betreibt die Zentrale mit HTTP auf `127.0.0.1:8080` hinter einem Reverse Proxy mit gültigem
Zertifikat – **empfohlen**, denn die Container prüfen beim Push das Zertifikat der Zentrale (ein selbst
signiertes lehnen sie ab). Beispiel mit Caddy:

```
zentrale.example.com {
	reverse_proxy 127.0.0.1:8080
}
```

Ohne Proxy: `PK95ZEN_NO_TLS`/`PK95ZEN_LISTEN` entfernen, `8443:8443` veröffentlichen und ein eigenes Zertifikat als
`cert.pem`/`key.pem` nach `/data` legen (sonst entsteht ein selbst signiertes – reicht für Browser und Abruf,
nicht für Push).

## Kunden anbinden

**Push:** Zentrale → *Kunden hinzufügen* → „Push vom Container“. Der Dialog zeigt URL und Token (nur einmal). Im
PK95 Monitoring des Kunden unter *Einstellungen → Schnittstellen → Zentrale* „Zusammenfassung an die Zentrale
senden“ einschalten, URL (`https://zentrale.example.com/api/v1/push`), Token und Intervall eintragen. Bleibt der
Name leer, wird er mit der ersten Zusammenfassung aus dem Container übernommen.

**Abruf:** Im PK95 Monitoring des Kunden unter *Einstellungen → Schnittstellen* einen API-Token erstellen.
Zentrale → *Kunden hinzufügen* → „Abruf durch die Zentrale“: Adresse des Containers
(`https://monitor.kunde.example:8443`), API-Token, „Verbindung testen“, bei selbst signiertem Zertifikat den
Fingerabdruck übernehmen.

## Umgebungsvariablen

| Variable | Standard | Bedeutung |
|---|---|---|
| `PK95ZEN_LISTEN` | `:8443` | HTTPS-Port (HTTP mit `PK95ZEN_NO_TLS`); mit `PK95_DEMO` `:8080` und immer HTTP |
| `PK95ZEN_DATA_DIR` | `/data` | Datenbank `pk95zentrale.db`, `cert.pem`/`key.pem`, `setup-code`, Sicherungen in `backups/` |
| `PK95ZEN_PUBLIC_URL` | `` | Adresse der Zentrale (Push-URL); gewinnt gegen die Einstellung; leer = Einstellung, sonst aus dem Browser |
| `PK95ZEN_NAME` | `` | Name der Zentrale (Leiste, Benachrichtigungen); gewinnt gegen die Einstellung |
| `PK95ZEN_NO_TLS` | `` | `1` = HTTP hinter einem Reverse Proxy |
| `PK95ZEN_DEMO` | `` | `1` = simulierte Kunden-Container für die Entwicklung (Daten bleiben, Ändern erlaubt) |
| `PK95_DEMO` | `` | `1` = öffentliche Demo, nur ansehen (siehe „Demo“) |
| `PK95_DEMO_MONITORING_URL` | `` | nur in der öffentlichen Demo: Ziel der Links ins Monitoring eines Kunden; leer = keine Links |
| `PK95_TRUSTED_PROXIES` | `` | Adressen und CIDR-Bereiche mit Komma, deren `X-Forwarded-*` zählt; leer = jeder Absender mit privater Adresse |

## Schnittstelle

Sitzungs-API der Oberfläche (Cookie, ändernde Anfragen brauchen `X-PK95: 1`): `/api/overview`,
`/api/instances[/{id}]`, `/api/instances/probe`, `/api/instances/{id}/token|pull|maintenance|timeline|devices/{dev}[/series|sparks|metrics|alerts]`,
`/api/instances/{id}/thresholds`, `/api/thresholds`, `/api/dashboards[/{id}[/data|preview|screen]]`,
`/api/screens[/{id}[/link]]`, `/api/devices`, `/api/alerts`, `/api/events`, `/api/settings`, `/api/system`, `/api/users`,
`/api/account/…`, `/api/passkeys`, `/api/serverbackup`. Was welche Rolle darf, steht in `internal/api/users.go` (`routeRole`). Fernseher
lesen mit ihrem geheimen Link nur `/api/screen` und `/api/screen/boards/{id}`.

Push-Endpunkt für die Container: `POST /api/v1/push` mit `Authorization: Bearer pk95z_…` und der Zusammenfassung
von PK95 Monitoring (`model.Summary`, bis 16 MB). Antworten: `200 {"ok":true,"thresholds":{"rev":…,"list":[…]}}`
(die zentralen Schwellwerte für diesen Kunden), `401` (Token unbekannt), `403`
(Kunde deaktiviert), `422` (keine Zusammenfassung), `413` (zu groß), `429` (10 Fehlversuche in
15 Minuten von einer Adresse, oder vom selben Kunden wird gerade eine andere Zusammenfassung verarbeitet).

## Zustände eines Kunden

| Zustand | Farbe | Bedeutung |
|---|---|---|
| Nicht erreichbar | Dunkelrot (in Listen Rot) | 3 Intervalle (≥ 5 Min.) keine Zusammenfassung oder Abruf fehlgeschlagen (vor den ersten Daten bzw. wenn veraltet) |
| Kritisch | Rot | mindestens ein Gerät ist kritisch |
| Warnung | Orange | mindestens ein Gerät hat eine Warnung, keines ist kritisch |
| OK | Grün | alle Geräte in Ordnung |
| Unbekannt | Grau | der Container kennt den Zustand nicht |
| Wartet auf Daten | Grau (in Listen Blau) | angelegt, noch keine Zusammenfassung |
| Wartung | Blau | Wartungsfenster: wird angezeigt, keine Benachrichtigungen |
| Deaktiviert | Grau | kein Abruf, Push wird abgelehnt, zählt nicht mit |

Zustandsverlauf, beendete Alarme und Ereignisse bleiben 90 Tage (einstellbar).

## Zustellung der Meldungen

Lässt sich eine Meldung nicht zustellen, versucht die Zentrale es nach 1, 5 und 15 Minuten und dann stündlich
erneut – nur über die Wege, die nicht funktioniert haben, höchstens 24 Stunden und auch nach einem Neustart. Eine
verspätete Meldung nennt den ursprünglichen Zeitpunkt; was sich inzwischen erledigt hat, wird nicht nachgereicht.

Nach einem Start der Zentrale gilt niemand sofort als ausgefallen: Erst läuft die übliche Zeit ohne Zusammenfassung ab.

## Demo

`PK95_DEMO=1` startet die öffentliche Demo: Besucher können alles ansehen, aber nichts ändern.

```bash
docker run --rm -p 8080:8080 -e PK95_DEMO=1 ghcr.io/philippkuhlmann/pk95zentrale:latest     # http://localhost:8080
```

Anmeldung: Benutzer `demo`, Passwort `pk95-demo-2026` (steht auch auf der Anmeldeseite).

- **Beispieldaten:** neun erfundene Kunden mit Verlauf über 30 Tage und fünf Dashboards (mit Namen und anonymisiert), bei jedem Start neu in einem temporären
  Verzeichnis. `/data` wird nicht benutzt, ein Einrichtungscode ist nicht nötig. Die Adressen stammen aus den
  Beispielbereichen (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`, `.example`).
- **Nur lesen:** Vor allen Routen liegt eine Sperre (`internal/api/demo.go`). Alles außer Lesen, An- und Abmelden
  antwortet `403 {"error":"In der Demo nicht möglich."}`, auch der Push-Endpunkt und „Verbindung testen“. Neue
  Schreibrouten sind damit automatisch gesperrt.
- **Keine Verbindung nach außen:** Abrufe beantwortet die Simulation, Benachrichtigungen werden verworfen. Links
  ins Monitoring der erfundenen Kunden gibt es nicht; mit `PK95_DEMO_MONITORING_URL` führen sie alle auf diese
  Adresse.
- **Hinter einem Proxy:** Die Demo spricht HTTP auf Port 8080, TLS übernimmt der Proxy. `PK95_TRUSTED_PROXIES` auf
  dessen Adresse setzen, damit die Anmeldesperre (10 Fehlversuche in 15 Minuten) je Besucher zählt und nicht alle
  gemeinsam aussperrt.

`PK95ZEN_PUBLIC_URL`, `PK95ZEN_NAME` und `PK95ZEN_DATA_DIR` wirken in der öffentlichen Demo nicht.

## Entwicklung

```bash
make test        # go test -race ./...
make check       # vet, gofmt, node --check für die Skripte der Oberfläche
make demo        # http://127.0.0.1:18097, Einrichtungscode in data/demo/setup-code
PK95_DEMO=1 go run .   # öffentliche Demo auf http://127.0.0.1:8080
```

## Lizenz

PK95 Monitoring Zentrale ist freie Software unter der [GNU Affero General Public License, Version 3](LICENSE)
(AGPL-3.0-only), Copyright © 2026 Philipp Kuhlmann. Du darfst es nutzen, ändern und weitergeben. Gibst du es weiter
oder bietest du eine geänderte Version über ein Netzwerk an, gehört der Quellcode unter derselben Lizenz dazu.
Mitgelieferte Bibliotheken, Schriften und Daten behalten ihre eigenen Lizenzen.
