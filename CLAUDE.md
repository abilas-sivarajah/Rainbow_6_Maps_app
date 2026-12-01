# CLAUDE.md — Projektstatus & Entwicklung

Dieses Dokument gibt zukünftigen KIs/Entwicklern eine schnelle Übersicht über den aktuellen Fortschritt, die Befehle und die Architektur des Repositories. **Bitte bei relevanten Änderungen aktuell halten** — es ist der „Speicherpunkt", den jede neue Session/KI zuerst liest.

**Arbeitsbranch:** `claude/rainbow-six-data-app-zq3sfw` (nicht auf einen anderen Branch pushen). Deployment: Vercel, Live-Domain `r6wikiabi-psi.vercel.app`.

---

## 🛠️ Befehle (Commands)

* **Entwicklungsserver starten:** `npm run dev`
* **Produktions-Build erstellen:** `npm run build`
* **Demo-Modus** (Tracker mit Mock-Daten, kein Netz/Key nötig): `R6_DEMO=1 npm run dev`
* **Datenbank übersetzen (DE/FR):** `node scripts/translate-db.mjs`
* **Neue Maps rendern:** `node scripts/render-new-maps.mjs`
* **Vorschaubilder kopieren:** `node scripts/copy-thumbnails.mjs`
* **Replay-WASM neu bauen** (nur nach Änderung an `wasm/main.go` oder r6-dissect-Update): siehe `wasm/README.md`

---

## 📈 Aktueller Fortschritt (Features)

1. **Interaktiver Map-Viewer:** 18 Maps, Etage für Etage mit Zoom/Drag. Bilder als `public/maps-img/<id>/floor-*.webp` + `thumbnail.avif` (Manifest: `public/maps-img/manifest.json`).

2. **Interaktive Waffenliste (`/weapons`):** Detail-Browser für 118 Waffen mit URL-Query-Sync (`/weapons?name=L85A2`).

3. **Operator-Seiten (`/operators`, `/operators/[id]`):** Filter/Suche, Loadout-Waffen sind Links zur Waffen-Detailansicht. Operator-Renders liegen als WebP unter `public/img/operators/<slug>_render.webp` (Icons weiterhin PNG — werden u.a. von `ReplayScorecard` direkt referenziert).

4. **Mehrsprachigkeit (DE, EN, FR):** UI über `src/data/i18n.ts` (Key→{de,en,fr}); Spieldaten über `R6_bundle/R6_complete_[de|en|fr].json`. State in `LanguageContext.tsx` (localStorage, Browsersprache-Erkennung). `useLanguage()` liefert `{ operators, weapons, gadgets, t, language, setLanguage }`. Umschalter in `SiteHeader.tsx`.

5. **R6 Tracker (`/stats`) — Spielerstatistiken über R6Data (jetzt „Arenyze"):**
   * Datenquelle ist **R6Data**, seit Aug. 2026 umbenannt in **Arenyze** (`src/lib/r6data.ts`), Key via Env `R6DATA_API_KEY` (der alte Key gilt weiter, Header bleibt `api-key`). Basis-URL **`https://public-api.arenyze.com/r6/api`**, Doku `https://docs.arenyze.com/r6` (Markdown: `/r6.md`), Antwort-Typen im SDK-Repo `Arenyze-Network/rainbow-six-siege` (`types/result-interfaces.d.ts`). **Die v1-API (`api.r6data.com/api/stats?type=…`) ist abgeschaltet** (HTTP 410 `API_V1_REMOVED`) — Ende Nov. 2026 auf v2 migriert. Ohne Key liefert `/api/player` eine klare Konfig-Fehlermeldung (500).
   * Genutzte Endpoints: `GET /v2/profile` (Boards aller Playlists, Season-Segmente, RP-Verlauf, Bans, Account — die Unterobjekte `stats`/`seasons`/`history`/`banned` haben die alten v1-Formen), `GET /v2/operators` (`seasonYear` Y8S1…/all, `modes` ranked|standard|quick-match|dual-front|siege-cup|all; liefert Assists, Aces, Clutches, First Bloods …), `GET /v2/leaderboard` (`platform` pc|psn|xbl, Seite 1–50; mit `type=legends&region=EUMENA|NCSA|APAC` die Legend-Division), `GET /v2/gamestats`, `GET /v2/twitchstats`, `GET /servicestatus` (ohne v2). Nicht eingebaut (bewusst): statische Spieldaten (`/operators`, `/weapons`, `/maps` — haben wir als Snapshot), `/charms`/`/universalSkins`/`/attachment`/`/seasons`/`/ranks`/`/searchAll` (Antwortformate undokumentiert), Replay-Upload (wir parsen lokal per WASM), `/v2/fullstats` (Spielzeit-Summe war früher irreführend).
   * Live-Test 01.12.2026 (Season-Start Y11S4): Bestenliste, Legends, gamestats, twitchstats, servicestatus liefern echte Daten; `/v2/profile` und `/v2/operators` antworteten nach ~20 s mit **HTTP 503 „stats service is temporarily overloaded"** (Upstream-Last bei Arenyze, Key wurde akzeptiert). Die Routen melden das als 503 mit verständlichem Text. Serverstatus kommt live als `"No Issues"` (nicht `"Online"`).
   * **Teilausfälle & Limits:** `/v2/profile` kann `meta.partial` mit `errors.history = "Upstream budget exceeded"` liefern (dann kein RP-Verlauf/keine Matches), `/v2/operators` antwortet am Plan-Limit mit HTTP 429 „Too many uncached players this hour". `errors.history` kann auch „Stats refresh is already running or deferred" sein (Daten kommen gleich), und `/v2/operators` antwortet bei Überlast mit 503. Alles landet als `dataWarnings` (`history`, `history-pending`, `operators-limit`, `operators`) in `PlayerData`; das Profil zeigt dazu ein Banner und passende Leertexte. Schlägt schon `/v2/profile` mit 429 fehl, antwortet `/api/player` mit 429 und Klartext. Demo-Test: `R6_DEMO=1`, Spielername mit „limit" (z. B. `demo-limit`) simuliert Kontingent/Limit, mit „pending" (`demo-pending`) eine laufende Aktualisierung.
   * Die stille Nachfass-Kette startet nur, wenn ein RP-Verlauf vorhanden ist (sonst kann sie neuere Daten nicht erkennen), übernimmt keine Antworten ohne Verlauf und bricht bei 429/503 ab. Bei `history-pending` gibt es statt der Kette genau EINE Nachfrage nach 30 s.
   * `src/lib/r6.ts` wählt automatisch R6Data, wenn ein Key gesetzt ist. Der Ranked-2.0-Parser lebt in `src/lib/fullProfiles.ts`; Playlist-Namen/Season-Codes in `src/lib/playlists.ts` (board_id `standard` = Unranked, `casual` = Quick Match; Season 43 = Y11S3).
   * **Eine Suche = 2 R6Data-Aufrufe** (`/v2/profile` + `/v2/operators?modes=ranked`), plus stille Nachfass-Abrufe (s.u.). Wichtig: Die R6Data-**API liefert immer nur deren Cache**; die Suche selbst stößt R6Datas Aktualisierung aus Ubisoft an, die aber **~30–60 s dauert** (Nutzertest 19.07.2026: erneute Suche nach ~1 Min war frisch). Deshalb fasst der Client nach jeder Suche **still bei 6 s / 15 s / 35 s / 70 s nach** und stoppt, sobald neuere Daten ankommen (Vergleich über den neuesten `rankHistory`-Zeitstempel); solange läuft die Kette, zeigt die Datenstand-Zeile „⏳ aktualisiere…". Profiltausch ohne Flackern, neue Suche bricht die Kette ab. Worst Case = 10 R6Data-Calls pro Suche (Kontingent: `GET https://public-api.arenyze.com/r6/api/me/usage`, Free-Plan laut Fremdprojekt 3.000/Monat) — wird es knapp, Versuche in `StatsPageClient.runSearch` reduzieren. Operator-Filterwechsel im Profil kosten je 1 Call (`/api/player/operators`, 2 Min Browser-Cache). Sackgassen, NICHT wieder probieren: unsichtbares iframe der Profilseite (blockt `X-Frame-Options: sameorigin`); der serverseitige Seiten-Ping `triggerR6DataRefresh` (jetzt direkt `r6.arenyze.com/stats`) läuft weiter (best effort, Wirkung unklar).
   * Profil (`PlayerProfile.tsx`): Ranked-Rang + **Playlist-Tabelle** (alle Boards der Season), **RP-Verlaufs-Graph** (`RpChart.tsx`), Karriere-/Season-Stats inkl. KPR, Assists, Opening Kills/Deaths, Clutches, Aces, **Operator-Tab** als sortierbare Tabelle mit Season-/Playlist-/Seiten-Filter (`OperatorStatsTable.tsx`), **Saisons-Tab** mit Playlist-Umschalter (aus den Season-Segmenten, kein Extra-Call), Ban-Details, „Datenstand"-Hinweis mit „🔄 Neu laden" und Link zum Arenyze-Profil. `/api/player` sendet `Cache-Control: no-store`, Client-Fetch mit `cache: 'no-store'`. Debug: `/api/player?raw=1&username=…` (rohe v2-Antworten), `&probeType=profile|fullstats|operators&<param>=…` reicht Parameter durch.
   * Startansicht: **Live-Panel** (`/api/gamestatus`: Ubisoft-/Steam-Spielerzahlen, MAU, Registrierte, Plattform-Verteilung, Server je Plattform, Twitch-Zuschauer/Live-Kanäle) + **Bestenliste** (`/api/leaderboard`: Top RP oder Legends je Region, PC/PlayStation/Xbox, Seite 1–50, Klick sucht den Spieler auf der passenden Plattform; UUID-IDs sind nicht klickbar). Beide 10-Min-Edge-Cache + Demo-Modus.
   * **Spieler-Merkliste:** „☆ Merken"-Button im Profilkopf speichert Name+Plattform in localStorage (`src/lib/playerFavorites.ts`, gleiches useSyncExternalStore-Muster wie `favorites.ts`); gespeicherte Spieler erscheinen als Chips unter dem Suchfeld (Klick sucht direkt, ✕ entfernt, max. 24).

6. **Match-Replay-Analyse (`/replays`) — 100% lokal im Browser:**
   * `.rec`-Replays werden per **WebAssembly** geparst (r6-dissect nach WASM kompiliert). **Kein Upload, kein Server, kein Größenlimit, kein Kontingent.** WASM liegt fertig unter `public/wasm/r6dissect.wasm` (+ `wasm_exec.js`) → Vercel braucht **kein Go-Toolchain**. Go-Quellcode + Build-Anleitung: `wasm/`.
   * Loader/Aggregation: `src/lib/replayParser.ts` (`ensureParserReady`, `parseRecFile`, `aggregateRounds`). Pro `.rec` = eine Runde; Runden werden clientseitig zu einem Match aggregiert.
   * Anzeige: `src/components/ReplayScorecard.tsx` — Map-Hero, Runden-Tabs, beide Team-Roster (Operator-Icons, K/D/A, HS%, Spawn), Kill-Feed-Timeline. JSON-Download.
   * **Grenze:** r6-dissect dekodiert (noch) KEINE Bewegungs-/Positionsdaten → keine 2D-Bewegungskarte/kein Video möglich. Nur zeitliche Events (Kills, Objectives, Plants).

7. **PWA / „App installieren":** Manifest (`src/app/manifest.ts`) + Service Worker (`public/sw.js`) + `InstallAppButton.tsx` im Header (nativer Install-Prompt; iOS: Anleitung). Startseite bewirbt den Tracker. SW-Strategie (seit `r6codex-v2`): Seiten network-first, `/_next/static` cache-first, Bilder (`/img`, `/icons`, `/maps-img`) stale-while-revalidate; **nur `res.ok` wird gecacht**. Bei Änderungen am SW die Konstante `CACHE` hochzählen. `PwaRegister` lädt bei `controllerchange` nur neu, wenn vorher schon ein SW die Seite kontrollierte (sonst Reload beim Erstbesuch).

8. **News-Sektion auf der Startseite (`NewsSection.tsx` + `/api/news`):** Offizielle Ubisoft-News/Patchnotes über die nimbus-API (`src/lib/news.ts`, locale-abhängig de/en/fr, defensiv geparst da undokumentiert), **Steam-News als Fallback** (nur EN), 30-Min-Cache, Demo-Modus. Bei Fehler/leerer Antwort verschwindet die Sektion einfach. **Stand Ende Nov. 2026: nimbus antwortet ohne Autorisierung mit HTTP 401** → aktuell kommen die News immer von Steam (nur Englisch); geloggt wird das nur noch als kurze Warnung. Ein von ubisoft.com abgegriffenes Client-Token wurde bewusst NICHT eingebaut.

---

## 🏗️ Architektur & Daten

* **Feature-Flags:** `src/lib/features.ts` — `TRACKER_ENABLED`, `REPLAYS_ENABLED`, `NEWS_ENABLED` (blenden Nav-Links, Seiten/Sektionen und zugehörige API-Routen aus).
* **Spieldaten:** `R6_bundle/R6_complete[_de|_en|_fr].json`. Typen: `src/data/types.ts`. Tracker-Typen: `src/lib/types.ts`. **Statischer Snapshot** (kein Scraper im Repo) — Balance-Patches müssen manuell nachgepflegt werden; aktueller Stand steht in `meta.patchLevel` (**derzeit Y11S4, 01.12.2026**). Achtung: Basis/EN sind mit `indent=1` formatiert, DE/FR mit `indent=2`, CRLF, kein abschließender Zeilenumbruch, keine `\u`-Escapes (`JSON.stringify(d,null,indent).replace(/\n/g,"\r\n")` ist byte-identisch); in DE/FR sind die Gadget-Namen übersetzt → beim Skript-Patchen über `image`-Pfad matchen.
  * **Update 01.12.2026 (Y11S2.2 → Y11S4):** Alle 78 Operator gegen die offiziellen Seiten `ubisoft.com/en-us/game/rainbow-six/siege/game-info/operators/<slug>` abgeglichen (Loadout, Leben/Tempo/Schwierigkeit als Sterne: 1★=100, 2★=110, 3★=125 HP, `armor` = Leben-Sterne) und Waffenwerte aus den offiziellen Patch-/Designer's Notes (Steam-Ankündigungen, Feed `steam_community_announcements`) übernommen. Neu: Operator **Noor** (Y11S3), Waffe **MBZ-19** (Y11S4), Docs **E-HEAL Monitor** statt Stim Pistol, Thunderbird-Kóna-Werte. Bilder neuer Inhalte zeigen direkt aufs Ubisoft-CDN (`staticctf.ubisoft.com`) — `asset()` reicht `https://` durch; lokale Kopien unter `public/img/` wären robuster. Bewusste Abweichungen von der offiziellen Seite: Kaid behält seine Fähigkeit (fehlt dort nur im Loadout-Widget), Valkyrie hat Glaive-12 (Y11S3.2-Patchnotes, Seite noch nicht nachgezogen). Bei geänderten Basis-Schadenswerten ist `damageDetail` (Schadensabfall) auf `null` gesetzt, wenn keine offiziellen Abfallwerte bekannt sind. Mitkorrigiert: DE/FR-Maschinenübersetzungen ("Anklage wegen Verstoßes"/"Frais de violation" → Sprengladung/Charge de brèche, Rolle "Verstoß" → "Durchbruch", "Bediener" → "Operator"), falsche Mk-14-EBR-Beschreibung, Wiki-Markup im SMG-12-Kaliber.
  * **Karten mit geändertem Grundriss:** `layoutChangedIn` in `src/data/maps.ts` (Villa Y11S3, Bank Y11S4) blendet einen Hinweis ein, bis neue Etagenpläne gerendert sind. Yacht/Favela/Tower (Y11S4 "Modernized Maps") sind nicht in unserer Kartenliste.
* **API-Routen (`src/app/api/`):** `player` (Spielersuche), `player/operators` (Operator-Tabelle mit Season-/Playlist-Filter), `leaderboard`, `gamestatus`, `news`. (Replays haben KEINE Server-Route mehr — alles clientseitig.)
* **Lokaler Build unter Windows:** liegt das Repo in einem sehr langen Pfad, scheitert `next build` (Turbopack) an der 260-Zeichen-Grenze (`path length … exceeds max length`). Dann in einen kurzen Ordner kopieren und dort bauen — Junctions/`subst` helfen nicht (Turbopack löst sie auf).
* **Konvention:** Seiten mit Client-Interaktivität = dünne Server-`page.tsx` + separate `XxxPageClient.tsx` (`'use client'`).
* **Styling:** Tailwind v4, Theme im `@theme`-Block von `src/app/globals.css` (`--color-accent` = Wiki-Orange `#ff7a1a`; auch `--color-win/-loss/-attacker/-defender`). Der Tracker nutzt zusätzlich eigene CSS-Variablen unter `:root` (dort ist `--accent-2` bewusst ebenfalls auf Orange gesetzt, damit `/stats` wie der Rest des Wikis wirkt).
* **Routen:** `/`, `/operators`(+`/[id]`), `/weapons`, `/maps`(+`/[id]`), `/compare`, `/search`, `/favorites`, `/stats`, `/replays`.
* **npm-Override:** `package.json` erzwingt `postcss >= 8.5.10` (Next 16.2.x pinnt intern eine Version mit bekannter XSS-Advisory; Override entfernen, sobald ein Next-Update das selbst mitbringt).

---

## 🔑 Umgebungsvariablen (Vercel)

* `R6DATA_API_KEY` — **einzige nötige Variable** für den Live-Tracker (Key aus dem Arenyze-Dashboard, ehemals r6data.com; derselbe Key funktioniert für v2). Doku: `https://docs.arenyze.com/r6`.
* `R6_DEMO=1` — Mock-Modus für Tracker/Leaderboard/Status ohne Key.
* `R6_CURRENT_SEASON` — optionaler Override für die "inaktiv seit X Seasons"-Anzeige; Standard kommt aus der fullStats-Antwort (`data.metadata.currentSeason`).
* Entfernt (alte Ansätze, auch in Vercel löschen falls noch gesetzt): `UBI_EMAIL`, `UBI_PASSWORD`, `R6_DATADOME`, `UBI_PROXY_URL`, `REDIS_URL`. **Niemals echte Secrets in `.env.example` committen.**

---

## ⚠️ Offene Punkte / Hinweise an den Nutzer

* **Hetzner-Server löschen** (war Test für feste Ausgangs-IP + Replay-Upload-Proxy — beides nicht mehr nötig, ~14 €/Monat sparen).
* **Ubisoft-Passwort ändern** — war früher exponiert (Git-Historie + Terminal-Screenshot). Die App braucht die Zugangsdaten dank R6Data nicht mehr; 2FA kann wieder aktiviert werden.
* Mögliche nächste Ausbaustufe (auf Wunsch): erweiterte interaktive **Runden-Timeline** aus den vorhandenen Replay-Events (Scrubber, Opening Kill, Highlights). Eine 2D-Bewegungskarte ginge erst, wenn r6-dissect Bewegungspakete dekodiert (auf deren Roadmap).
