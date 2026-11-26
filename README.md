# Habit Tracker

Ein schlichter Habit Tracker als Web-App fürs iPhone. Läuft komplett im Browser, funktioniert offline und speichert **alle Daten nur lokal auf dem Gerät** – kein Server, kein Konto, kein Tracking.

## Funktionen

- **Startet leer** – du legst Kategorien einfach beim ersten Eintrag an.
- **Automatische Typ-Erkennung beim ersten Eintrag** (bei Bedarf änderbar):
  - `80,10 kg` → Zahl mit Einheit „kg“
  - `ja` / `nein` (auch `x`, `✓`, `erledigt` …) → Ja/Nein-Habit
  - `10.000 Schritte`, `2 Gläser`, `5,2 km` → Zahl mit Einheit
  - `gut`, `müde` … → Text
- Danach merkt sich die App Kategorie, Typ und Einheit. Ja/Nein-Habits lassen sich auf der Startseite mit **einem Tipp** abhaken (inkl. 🔥-Serie und Wochenübersicht).
- **Nachtragen für die letzten 7 Tage**:
  - Im Eintragsformular gibt es eine Tagesleiste (Fr … Gestern, Heute) – ein Tipp setzt das Datum, die Uhrzeit bleibt.
  - Bei Ja/Nein-Habits auf der Startseite einfach einen der 7 Wochenpunkte antippen → als erledigt nachgetragen (nochmal tippen = entfernen, mit Rückfrage).
  - Ältere Daten weiterhin über das Feld „Zeitpunkt“ frei wählbar.
- Einträge mit optionaler Notiz, bearbeiten und löschen.
- **Statistik**
  - Liniendiagramm über 7 T / 30 T / 90 T / 1 J / Alles (ab ~4 Monaten automatisch Wochenwerte)
  - **Mehrere Kategorien überlagern**: zwei Einheiten → zwei Y-Achsen (links/rechts), mehr Einheiten → normalisiert (0–100 %); optional manuell normalisieren
  - Ja/Nein- und Text-Habits als farbige Zeitleisten unter dem Diagramm
  - Finger übers Diagramm ziehen zeigt die Werte des Tages
  - Kennzahlen (Ø, Min, Max, Veränderung, Quote, aktuelle/längste Serie, häufigste Texte)
  - Kalender-Heatmap der letzten 20 Wochen
- Pro Zahlen-Kategorie einstellbar, ob mehrere Einträge pro Tag **gemittelt** (z. B. Gewicht) oder **summiert** (z. B. Wasser) werden.
- Hell/Dunkel-Modus automatisch, offline nutzbar.

## Datensicherheit

Die Daten liegen im `localStorage` des Browsers. Damit nichts verloren geht:

1. **Backup-Export** (Mehr → „Backup exportieren“): erzeugt eine JSON-Datei, die du über das iOS-Teilen-Menü z. B. in „Dateien“ / iCloud Drive speicherst. Die App erinnert dich, wenn das letzte Backup älter als 7 Tage ist.
2. **Backup-Import**: „Zusammenführen“ (ergänzt fehlende Einträge, keine Duplikate) oder „Ersetzen“. Vor jedem Import wird der aktuelle Stand intern zwischengespeichert.
3. **CSV-Export** für Excel/Numbers (Semikolon-getrennt, deutsches Zahlenformat).
4. Intern: automatische Tageskopie als Schutz gegen beschädigte Daten; die App fordert beim Browser „dauerhaften Speicher“ an (ob iOS das gewährt, entscheidet iOS selbst).

> **Wichtig fürs iPhone**
> - Eine vom Home-Bildschirm gestartete Web-App hat einen **eigenen Speicher, getrennt von Safari**. Also: **erst installieren, dann tracken.** Daten, die du in einem normalen Safari-Tab eingibst, erscheinen nicht in der installierten App (Umzug geht per Backup-Export/-Import).
> - Wird die App vom Home-Bildschirm gelöscht oder werden die Website-Daten in den iOS-Einstellungen gelöscht, sind die Daten weg → regelmäßig Backup exportieren.
> - Safari kann Website-Daten nach längerer Nichtbenutzung entfernen. Für installierte Home-Bildschirm-Apps gilt das nach meinem Kenntnisstand nicht in gleicher Weise – garantieren kann ich es aber nicht. Das Backup ist der eigentliche Schutz.

## Auf GitHub Pages veröffentlichen

1. Neues Repository auf GitHub anlegen (z. B. `habit-tracker`) und alle Dateien dieses Ordners hochladen:
   ```bash
   git init
   git add .
   git commit -m "Habit Tracker"
   git branch -M main
   git remote add origin https://github.com/<DEIN-NAME>/habit-tracker.git
   git push -u origin main
   ```
2. Auf GitHub: **Settings → Pages → Build and deployment → Source: „Deploy from a branch“**, Branch `main`, Ordner `/ (root)` → Save.
3. Nach 1–2 Minuten ist die App erreichbar unter `https://<DEIN-NAME>.github.io/habit-tracker/`.

Hinweis: Das Repository ist bei kostenlosen GitHub-Konten für Pages in der Regel öffentlich – das betrifft nur den **Code**. Deine getrackten Daten landen nie auf GitHub.

## Auf dem iPhone installieren

1. Die GitHub-Pages-Adresse in **Safari** öffnen.
2. **Teilen** → **„Zum Home-Bildschirm“** → Hinzufügen.
3. Ab jetzt die App über das Icon starten und dort tracken.

## Updates

Änderungen einfach ins Repository pushen. Die App lädt bei Internetverbindung immer die neueste Version (offline die zuletzt geladene). Die Daten bleiben bei Updates erhalten. Bei Änderungen an `sw.js` die Cache-Version (`habittracker-v1` → `v2`) hochzählen.

## Lokal testen

```bash
python3 -m http.server 8765
```
Dann http://localhost:8765 öffnen.

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html` | Grundgerüst, iOS-Meta-Tags |
| `app.js` | Komplette App-Logik (Speicher, Eingabe, Diagramme, Backup) |
| `style.css` | Design (hell/dunkel) |
| `sw.js` | Service Worker für Offline-Betrieb |
| `manifest.webmanifest`, `icons/` | App-Name und Icons für den Home-Bildschirm |

Keine externen Bibliotheken, kein Build-Schritt.
