<p align="center"><img src="app/icon.png" width="96" alt="Aufgaben"></p>

<h1 align="center">Aufgaben</h1>

<p align="center">To-do-Listen für Windows und den Browser – mit eigenem Sync-Server, Benutzerkonten und Konfetti.</p>

<p align="center"><img src="docs/screenshot.png" alt="Aufgaben: „Mein Tag“ mit geöffneter Detailansicht" width="900"></p>
<p align="center"><img src="docs/screenshot-liste.png" alt="Aufgaben: eigene Liste mit grünem Design und erledigten Aufgaben" width="900"></p>

---

## Funktionen

- **Listen:** „Mein Tag“, „Wichtig“, „Geplant“, „Aufgaben“ und beliebig viele eigene Listen
- **Aufgaben:** Schritte, Notizen, Fälligkeitsdatum, Erinnerungen, Wiederholungen, Verschieben zwischen Listen
- **Bedienung:** Rechtsklick-Menüs, Drag & Drop, Sortieren, Suche, Tastenkürzel (`Strg+N`, `Strg+F`, `Entf`)
- **Designs:** 12 Farben und Verläufe pro Liste
- **Sounds und Konfetti:** eigener Abhak-Sound und eine kleine Konfetti-Tüte beim Erledigen
- **Sync:** Desktop-App, Browser und iPhone gleichen sich sofort über den eigenen Server ab
- **iPhone-App (PWA):** zum Home-Bildschirm hinzufügen, eigene Handy-Ansicht, funktioniert offline
- **Push-Erinnerungen:** Erinnerungen kommen als Benachrichtigung aufs Handy, auch wenn die App geschlossen ist
- **Konten:** Registrierung, Anmeldung, Passwort ändern, Benutzerverwaltung für Admins

## Aufbau

| Ordner | Inhalt |
|---|---|
| `app/` | Oberfläche (HTML, CSS, JavaScript) – wird von Desktop-App und Server gemeinsam genutzt |
| `server/` | Sync-Server mit Konten, API, Push und Web-Oberfläche (Node.js mit eingebautem SQLite) |
| `desktop/` | Desktop-App (Electron) mit Windows-Installer |
| `unraid/` | Unraid-Template |

## Server mit Docker

### Docker Compose

```yaml
services:
  aufgaben:
    image: ghcr.io/gottschalkfelix4-source/aufgaben:latest
    container_name: aufgaben
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - ./data:/data
    environment:
      - ALLOW_REGISTRATION=true
      - PUID=1000
      - PGID=1000
      - TZ=Europe/Berlin
```

```sh
docker compose up -d
```

Danach `http://<server>:3000` öffnen. **Das erste angelegte Konto wird Administrator.**

### Unraid

**1. Template hinzufügen:** Im Unraid-Webinterface oben rechts das Terminal-Symbol (**>_**) öffnen und diesen Befehl einfügen:

```sh
mkdir -p /boot/config/plugins/dockerMan/templates-user && wget -qO /boot/config/plugins/dockerMan/templates-user/my-Aufgaben.xml https://raw.githubusercontent.com/gottschalkfelix4-source/aufgaben/main/unraid/aufgaben.xml && echo "Template Aufgaben hinzugefügt"
```

**2. Container anlegen:** **Docker → Container hinzufügen** → bei **Template** unter *Benutzer-Templates* **Aufgaben** auswählen.

**3. Anwenden:** Port (Standard `3000`) und Datenpfad (Standard `/mnt/user/appdata/aufgaben`) prüfen und auf **Anwenden** klicken. Danach über das Container-Symbol → **WebUI** öffnen und das erste Konto anlegen – es wird Administrator.

> Ein Update holt Unraid wie gewohnt über **Docker → Nach Updates suchen**. Den Befehl aus Schritt 1 erneut auszuführen aktualisiert nur das Template.

### Einstellungen

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` | `3000` | Port im Container |
| `ALLOW_REGISTRATION` | `true` | Neue Konten dürfen sich selbst registrieren (später in der Benutzerverwaltung umstellbar) |
| `SESSION_DAYS` | `90` | Wie lange eine Anmeldung ohne Nutzung gültig bleibt |
| `VAPID_SUBJECT` | Projektseite | Kontaktangabe für Push-Dienste (`mailto:…` oder `https://…`) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | automatisch | Eigene Push-Schlüssel (optional) |
| `PUID` / `PGID` | `1000` | Benutzer-/Gruppen-ID der Dateien in `/data` (Unraid: `99` / `100`) |
| `TZ` | `Europe/Berlin` | Zeitzone |

Alle Daten liegen in `/data/aufgaben.db`. Für ein Backup reicht es, diesen Ordner zu sichern.

> Für den Zugriff von außerhalb des Heimnetzes den Server hinter einen Reverse-Proxy mit HTTPS stellen (z. B. Nginx Proxy Manager, Traefik, Caddy).

## iPhone (Web-App mit Push)

Aufgaben lässt sich auf dem iPhone wie eine App installieren und schickt Erinnerungen als Push-Benachrichtigung – auch wenn die App geschlossen ist.

**Voraussetzungen**

- iOS bzw. iPadOS **16.4 oder neuer**
- Der Server ist über **HTTPS mit gültigem Zertifikat** erreichbar (z. B. `https://aufgaben.example.de` über Nginx Proxy Manager, Traefik, Caddy oder einen Cloudflare-Tunnel). Über `http://` oder eine IP-Adresse erlaubt iOS weder die Installation mit Push noch Benachrichtigungen.

**Einrichten**

1. Die HTTPS-Adresse des Servers in **Safari** öffnen.
2. Unten auf **Teilen** tippen → **Zum Home-Bildschirm** → **Hinzufügen**.
3. Aufgaben **vom Home-Bildschirm** starten und anmelden.
4. Oben links auf das Profil tippen → **Benachrichtigungen einschalten** → erlauben. Zur Kontrolle kommt sofort eine Test-Benachrichtigung.

**Bedienung auf dem iPhone**

- Aufgabe **nach rechts wischen**: erledigen · **nach links wischen**: löschen
- **Vom linken Rand nach rechts wischen**: zurück (Details → Aufgaben → Listen)
- **Lange drücken**: Menü mit allen Optionen

**Zuverlässige Zustellung**

- Der Server wacht genau zum fälligen Zeitpunkt auf und verschickt die Erinnerung sofort mit hoher Priorität.
- Ist ein Gerät kurz nicht erreichbar, versucht er es nur für dieses Gerät erneut (nach 30 s, 2, 5, 15, 30 und 60 Minuten). Ist das Handy offline, hält der Push-Dienst die Nachricht bis zu 24 Stunden vor.
- Läuft ein Push-Abo ab, merkt sich der Server das. Die App legt beim nächsten Öffnen automatisch ein neues Abo an, und der Service Worker erneuert Abos auch im Hintergrund.
- Wiederholende Aufgaben nehmen ihre Erinnerung in die nächste Wiederkehr mit.
- Unter Profil → **Geräte für Benachrichtigungen** steht für jedes Gerät, wann zuletzt etwas zugestellt wurde oder welcher Fehler auftrat.

Ab dann schickt der Server jede Erinnerung pünktlich aufs iPhone. Ein Tippen auf die Benachrichtigung öffnet direkt die Aufgabe. Das funktioniert genauso auf Android und in Desktop-Browsern (Chrome, Edge, Firefox, Safari).

> Die Schlüssel für Push (VAPID) erzeugt der Server beim ersten Start selbst und speichert sie in der Datenbank. Wer sie fest vorgeben möchte, setzt `VAPID_PUBLIC_KEY` und `VAPID_PRIVATE_KEY`.

## Desktop-App

Den Installer `Aufgaben-Setup-x.y.z.exe` gibt es unter [Releases](https://github.com/gottschalkfelix4-source/aufgaben/releases). Zur Signierung siehe [Code signing policy](#code-signing-policy).

Die Desktop-App funktioniert auch ganz ohne Server. Zum Synchronisieren oben links auf das Profil klicken → **Mit Sync-Server verbinden …** und die Server-Adresse eintragen, z. B. `http://192.168.1.10:3000`. Vorhandene lokale Aufgaben werden dabei ins Konto übernommen.

## Entwicklung

Voraussetzung: Node.js 22.13 oder neuer.

```sh
# Server mit Web-Oberfläche starten (http://localhost:3000)
cd server
npm install
npm start

# Desktop-App starten
cd desktop
npm install
npm start

# Windows-Installer bauen (Ergebnis in desktop/dist)
npm run dist
```

Das App-Icon wird mit `node scripts/make-icon.mjs` erzeugt, die Screenshots mit `desktop/node_modules/.bin/electron scripts/screenshot.cjs`.

### Eigene Sounds

Audiodateien in `app/sounds/` ablegen und in `app/sounds/sounds.json` eintragen, z. B. `{ "complete": "complete.mp3", "add": "pop.wav" }`. Mögliche Einträge: `complete` (abhaken), `uncomplete`, `add`, `star`, `remove`, `step` und `reminder` (fällige Erinnerung).

### Wie der Sync funktioniert

Jede Änderung (Aufgabe erstellen, ändern, abhaken, löschen) wird sofort hochgeladen. Über einen Live-Kanal (`/api/events`) meldet der Server sie direkt an alle anderen angemeldeten Geräte, die dann nachladen – in der Regel innerhalb einer Sekunde. Hinter einem Reverse-Proxy sollte dafür das Puffern für diesen Pfad aus sein (Nginx beachtet den Header `X-Accel-Buffering: no` automatisch).

Jede Liste und Aufgabe trägt einen Änderungszeitstempel. Beim Abgleich schickt das Gerät seinen Stand an den Server, der Server führt ihn mit dem gespeicherten Stand zusammen (die neuere Fassung jedes Eintrags gewinnt) und schickt das Ergebnis zurück. Gelöschte Einträge werden als Grabstein vermerkt, damit sie nicht von einem anderen Gerät zurückkommen. Offline gemachte Änderungen werden beim nächsten Kontakt übertragen.

### API

| Methode | Pfad | Beschreibung |
|---|---|---|
| `GET` | `/api/health` | Lebenszeichen |
| `GET` | `/api/config` | Ob Registrierung offen ist und ob es schon Konten gibt |
| `POST` | `/api/register` | Konto anlegen → Token |
| `POST` | `/api/login` | Anmelden → Token |
| `POST` | `/api/logout` | Abmelden |
| `GET`/`PATCH` | `/api/me` | Eigenes Konto lesen / Namen ändern |
| `POST` | `/api/password` | Passwort ändern |
| `POST` | `/api/sync` | Stand abgleichen |
| `GET` | `/api/events` | Live-Kanal (Server-Sent Events), meldet neue Stände |
| `GET` | `/api/push/key` | Öffentlicher Push-Schlüssel |
| `POST` | `/api/push/subscribe` | Gerät für Push anmelden |
| `POST` | `/api/push/unsubscribe` | Gerät abmelden |
| `POST` | `/api/push/test` | Test-Benachrichtigung an alle eigenen Geräte |
| `GET` | `/api/push/devices` | Angemeldete Geräte mit letzter Zustellung |
| `DELETE` | `/api/push/devices/:id` | Gerät entfernen |
| `GET` | `/api/admin/users` | Benutzerliste (Admin) |
| `PATCH`/`DELETE` | `/api/admin/users/:id` | Admin-Recht, Passwort zurücksetzen, löschen (Admin) |
| `PATCH` | `/api/admin/settings` | Registrierung öffnen/schließen (Admin) |

Anmeldung über `Authorization: Bearer <token>`.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- **Committers und Reviewer:** [gottschalkfelix4-source](https://github.com/gottschalkfelix4-source)
- **Approver (Freigabe jeder Signierung):** [gottschalkfelix4-source](https://github.com/gottschalkfelix4-source)

Signiert wird nur der Windows-Installer, und nur wenn er über GitHub Actions direkt aus diesem Repository gebaut wurde ([Workflow](.github/workflows/desktop.yml)). Jede Signierung wird von Hand freigegeben.

### Datenschutz

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

Konkret: Ohne Konto bleiben alle Aufgaben auf dem Gerät. Erst wenn du dich mit einem Sync-Server verbindest, werden deine Aufgaben an **diesen, von dir angegebenen Server** übertragen. Schaltest du Benachrichtigungen ein, schickt dieser Server Erinnerungen über den Push-Dienst deines Geräts bzw. Browsers (z. B. Apple, Google, Mozilla, Microsoft). Die App enthält keine Werbung, kein Tracking und keine Analyse-Dienste.

## Lizenz

[MIT](LICENSE)
