# bolzplatzboerse

## Google (nicht entfernen)
- `index.html`: im Kopf stehen `google-site-verification`, Titel, Beschreibung, canonical, og-Angaben und JSON-LD statt `noindex`. Unter `#aub` stehen drei Ratgeber-Links. Beim Hochladen einer neuen `index.html` müssen beide Teile erhalten bleiben.
- Eigene Seiten: `vereinswechsel/`, `spieler-sucht-verein/`, `verein-sucht-spieler/`, dazu `seite.css`, `robots.txt`, `sitemap.xml`, `vorschau.jpg`.
- `impressum/` und `datenschutz/` sind Kopien der Texte aus der App und bleiben auf `noindex`. Ändert sich der Text in der App, hier mit ändern.
- Fristen in `vereinswechsel/` jede Saison prüfen (Spielordnung des WDFV).

## Bilder der App

`bild/` enthält eigene Bilder: Platz, Abendhimmel, Ball (Startseite und Anmeldung) und das Zeichen der Bolzplatzbörse (für Leute ohne Foto). index.html braucht sie, nicht löschen.

## Bot-Schutz

Cloudflare Turnstile bei Anmelden, Registrieren, Code per E-Mail und Passwort zurücksetzen (`tsTok` in index.html). Im Code steht nur der öffentliche Site Key, der Secret Key gehört allein in Supabase (Authentication, Attack Protection). Prüfen: Seite mit `?bot-test` öffnen.
