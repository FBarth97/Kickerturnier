# Kickerliga

Kleine Web-App für einen Kicker-Spieltag mit 2 Tischen: Teams erfassen, Spielreihenfolge mit Tischvorschlag, Ergebnisse (bis 5 oder 6 Tore), Tabelle, grafischer Doppel-K.-o.-Baum, Rangliste und Spieler-Statistiken.

**Zwei Betriebsarten:**
- **Im Browser / auf dem Handy:** läuft komplett lokal, auch offline. Alle Daten bleiben auf dem Gerät.
- **Am PC mit Docker:** `docker compose up -d --build` startet App und PostgreSQL-Datenbank unter `http://localhost:8090` (nur lokal erreichbar). Vorher eine `.env` mit `POSTGRES_PASSWORD=...` anlegen.

Dieses Repository enthält nur Programmcode, **keine Spieldaten**. Sicherungen lassen sich als JSON exportieren und importieren.

Dateien: `index.html`, `style.css`, `logic.js` (Turnierregeln), `app.js` (Oberfläche), `sw.js` (Offline), `server/` (PC-Server), `Dockerfile`, `docker-compose.yml`.
