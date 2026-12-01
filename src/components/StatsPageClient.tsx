'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import PlayerProfile from '@/components/PlayerProfile';
import {
  removeSavedPlayer,
  useSavedPlayers,
  type SavedPlayer,
} from '@/lib/playerFavorites';
import type { ApiError, PlayerData, Platform } from '@/lib/types';

const PLATFORMS: { value: Platform; label: string }[] = [
  { value: 'uplay', label: 'PC (Ubisoft)' },
  { value: 'psn', label: 'PlayStation' },
  { value: 'xbl', label: 'Xbox' },
];

const PLATFORM_SHORT: Record<Platform, string> = {
  uplay: 'PC',
  psn: 'PS',
  xbl: 'Xbox',
};

/** Gemerkte Spieler als Chips unter dem Suchfeld — Klick sucht direkt. */
function SavedPlayers({ onSelect }: { onSelect: (p: SavedPlayer) => void }) {
  const saved = useSavedPlayers();
  if (saved.length === 0) return null;
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginTop: 14,
      }}
    >
      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
        ★ Gespeichert:
      </span>
      {saved.map((p) => (
        <span
          key={`${p.platform}:${p.username}`}
          className="badge"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
        >
          <button
            onClick={() => onSelect(p)}
            title={`${p.username} im Tracker suchen`}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--accent-2)',
              font: 'inherit',
              fontWeight: 700,
              cursor: 'pointer',
              padding: 0,
            }}
          >
            {p.username}{' '}
            <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>
              ({PLATFORM_SHORT[p.platform]})
            </span>
          </button>
          <button
            onClick={() => removeSavedPlayer(p)}
            aria-label={`${p.username} aus der Merkliste entfernen`}
            title="Entfernen"
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: 0,
              font: 'inherit',
              lineHeight: 1,
            }}
          >
            ✕
          </button>
        </span>
      ))}
    </div>
  );
}

interface LeaderboardEntry {
  id: string;
  kd: number;
  matchesPlayed: number;
  rankPoints: number;
  position: number;
}

interface GameStatus {
  playersOnline: number | null;
  monthlyActive: number | null;
  steamConcurrent?: number | null;
  totalRegistered?: number | null;
  platforms?: { pc: number; playstation: number; xbox: number } | null;
  lastUpdated?: string | null;
  services: Array<{ name: string; status: string; details?: string[] }>;
  twitch?: {
    viewers: number;
    peakViewers: number;
    liveChannels: number;
    followers: number;
    categoryRank: number | null;
  } | null;
}

type LbPlatform = 'pc' | 'psn' | 'xbl';
type LbRegion = 'EUMENA' | 'NCSA' | 'APAC';

const LB_PLATFORMS: Array<{ value: LbPlatform; label: string; search: Platform }> = [
  { value: 'pc', label: 'PC', search: 'uplay' },
  { value: 'psn', label: 'PlayStation', search: 'psn' },
  { value: 'xbl', label: 'Xbox', search: 'xbl' },
];

const LB_REGIONS: Array<{ value: LbRegion; label: string }> = [
  { value: 'EUMENA', label: 'Europa / MENA' },
  { value: 'NCSA', label: 'Amerika' },
  { value: 'APAC', label: 'Asien / Pazifik' },
];

const LB_MAX_PAGE = 50;

/** Kompakte Zahl: 15.300.000 → "15,3 Mio.", 72.000 → "72.000". */
function compact(n: number): string {
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mio.`;
  }
  return n.toLocaleString('de-DE');
}

/** Serverstatus kommt live als "No Issues" (früher "Online") — beides = läuft. */
const isUp = (status: string) => /online|no issues|operational/i.test(status);

/** Leaderboard-IDs sind teils Profil-UUIDs statt Namen — die sind nicht suchbar. */
const looksLikeUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

function PlayerSkeleton() {
  return (
    <div>
      {/* Profile header skeleton */}
      <div className="card section profile">
        <div className="skeleton skeleton-avatar"></div>
        <div className="profile-details" style={{ flex: 1 }}>
          <div className="skeleton skeleton-title" style={{ width: '40%' }}></div>
          <div className="skeleton skeleton-meta" style={{ width: '25%', height: '14px', marginTop: '10px' }}></div>
          <div className="skeleton skeleton-meta" style={{ width: '50%', height: '8px', marginTop: '14px' }}></div>
        </div>
      </div>

      {/* Tabs skeleton */}
      <div className="profile-tabs" style={{ gap: '12px' }}>
        <div className="skeleton" style={{ width: '100px', height: '36px' }}></div>
        <div className="skeleton" style={{ width: '100px', height: '36px' }}></div>
        <div className="skeleton" style={{ width: '100px', height: '36px' }}></div>
        <div className="skeleton" style={{ width: '100px', height: '36px' }}></div>
      </div>

      {/* Ranks grid skeleton */}
      <div className="grid cols-2">
        <div className="card skeleton skeleton-card"></div>
        <div className="card skeleton skeleton-card"></div>
      </div>
    </div>
  );
}

/** Live-Panel: Spielerzahlen, Plattform-Verteilung, Serverstatus, Twitch (aus /api/gamestatus). */
function GameStatusBar() {
  const [status, setStatus] = useState<GameStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/gamestatus')
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (!cancelled && s && !('error' in s)) setStatus(s as GameStatus);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!status) return null;

  const allOnline =
    status.services.length > 0 && status.services.every((s) => isUp(s.status));
  const p = status.platforms;
  const pTotal = p ? p.pc + p.playstation + p.xbox : 0;
  const split = p && pTotal > 0
    ? [
        { label: 'PC', value: p.pc, color: 'var(--accent-2)' },
        { label: 'PlayStation', value: p.playstation, color: '#3b82f6' },
        { label: 'Xbox', value: p.xbox, color: '#10b981' },
      ]
    : null;
  const tw = status.twitch;
  const updated = status.lastUpdated ? new Date(status.lastUpdated) : null;

  const stats: Array<{ value: string; label: string }> = [];
  if (status.playersOnline != null) stats.push({ value: compact(status.playersOnline), label: '👥 gerade online (geschätzt)' });
  if (status.steamConcurrent != null) stats.push({ value: compact(status.steamConcurrent), label: '🎮 auf Steam online' });
  if (status.monthlyActive != null) stats.push({ value: compact(status.monthlyActive), label: '📆 aktive Spieler / Monat' });
  if (status.totalRegistered != null) stats.push({ value: compact(status.totalRegistered), label: '🧾 registrierte Spieler' });
  if (tw) {
    stats.push({ value: compact(tw.viewers), label: `📺 Twitch-Zuschauer (Peak ${compact(tw.peakViewers)})` });
    stats.push({ value: compact(tw.liveChannels), label: '🔴 Live-Kanäle auf Twitch' });
  }

  return (
    <div className="section" style={{ marginTop: 20 }}>
      <p className="section-title">
        <span>📡 Live-Status</span>
        {status.services.length > 0 ? (
          <span
            style={{ fontSize: '0.78rem', textTransform: 'none', letterSpacing: 0, color: 'var(--text-muted)' }}
            title={status.services
              .map((s) => `${s.name}: ${s.status}${s.details?.length ? ` (${s.details.join(', ')})` : ''}`)
              .join('\n')}
          >
            <span style={{ color: allOnline ? 'var(--win)' : 'var(--loss)' }}>●</span>{' '}
            Server:{' '}
            {allOnline
              ? 'alle online'
              : status.services
                  .filter((s) => !isUp(s.status))
                  .map((s) => `${s.name} ${s.status}`)
                  .join(', ')}
          </span>
        ) : null}
      </p>
      <div className="card" style={{ padding: '14px 18px' }}>
        {stats.length > 0 ? (
          <div className="live-grid">
            {stats.map((s) => (
              <div key={s.label} className="live-stat">
                <div className="value">{s.value}</div>
                <div className="label">{s.label}</div>
              </div>
            ))}
          </div>
        ) : null}
        {split ? (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Monatlich aktive Spieler nach Plattform
            </div>
            <div className="split-bar" role="img" aria-label="Verteilung nach Plattform">
              {split.map((s) => (
                <span key={s.label} style={{ width: `${(s.value / pTotal) * 100}%`, background: s.color }} />
              ))}
            </div>
            <div className="split-legend">
              {split.map((s) => (
                <span key={s.label}>
                  <span className="dot" style={{ background: s.color }} />
                  {s.label} {((s.value / pTotal) * 100).toFixed(0)}% · {compact(s.value)}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {status.services.length > 0 ? (
          <div className="split-legend" style={{ marginTop: 12 }}>
            {status.services.map((s) => (
              <span key={s.name} title={s.details?.join('\n')}>
                <span className="dot" style={{ background: isUp(s.status) ? 'var(--win)' : 'var(--loss)' }} />
                {s.name}: {s.status}
              </span>
            ))}
          </div>
        ) : null}
        {updated && !Number.isNaN(updated.getTime()) ? (
          <div style={{ marginTop: 10, fontSize: '0.72rem', color: 'var(--text-muted)' }}>
            Schätzwerte von R6Data/Arenyze · Stand {updated.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} Uhr
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Bestenliste (aus /api/leaderboard): Top-RP je Plattform oder die
 * Legend-Division einer Region. Klick auf einen Namen sucht den Spieler auf
 * der passenden Plattform.
 */
function Leaderboard({ onSelect }: { onSelect: (name: string, platform: Platform) => void }) {
  const [entries, setEntries] = useState<LeaderboardEntry[] | null>(null);
  const [platform, setPlatform] = useState<LbPlatform>('pc');
  const [legends, setLegends] = useState(false);
  const [region, setRegion] = useState<LbRegion>('EUMENA');
  const [page, setPage] = useState(1);
  // true bei Erstladung; bei Seiten-/Filterwechsel setzen es die Handler.
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ page: String(page), platform });
    if (legends) {
      params.set('type', 'legends');
      params.set('region', region);
    }
    fetch(`/api/leaderboard?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((list) => {
        if (!cancelled) setEntries(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setEntries([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, platform, legends, region]);

  // Filterwechsel: zurück auf Seite 1 und Ladezustand setzen (im Handler,
  // nicht im Effect — vermeidet kaskadierende Renders).
  const change = (fn: () => void) => {
    fn();
    setPage(1);
    setLoading(true);
  };

  // Erste Ladung fehlgeschlagen/leer → Sektion ganz ausblenden (wie bisher).
  if (entries === null && !loading) return null;
  if (entries !== null && entries.length === 0 && page === 1 && !legends && platform === 'pc' && !loading) {
    return null;
  }

  const searchPlatform = LB_PLATFORMS.find((p) => p.value === platform)?.search ?? 'uplay';
  const platformLabel = LB_PLATFORMS.find((p) => p.value === platform)?.label ?? 'PC';
  const list = entries ?? [];

  return (
    <div className="section">
      <p className="section-title">
        <span>
          🏆 {legends ? 'Legend-Division' : 'Top-Spieler'} ({platformLabel}
          {legends ? ` · ${LB_REGIONS.find((r) => r.value === region)?.label}` : ''})
        </span>
      </p>
      <div className="filter-bar">
        <div className="seg-group" role="group" aria-label="Bestenliste">
          <button className={`seg-btn ${!legends ? 'active' : ''}`} onClick={() => change(() => setLegends(false))}>
            Top RP
          </button>
          <button
            className={`seg-btn ${legends ? 'active' : ''}`}
            onClick={() => change(() => setLegends(true))}
            title="Die Legend-Division: die besten Champions je Region"
          >
            Legends
          </button>
        </div>
        <div className="seg-group" role="group" aria-label="Plattform">
          {LB_PLATFORMS.map((p) => (
            <button
              key={p.value}
              className={`seg-btn ${platform === p.value ? 'active' : ''}`}
              onClick={() => change(() => setPlatform(p.value))}
            >
              {p.label}
            </button>
          ))}
        </div>
        {legends ? (
          <div className="seg-group" role="group" aria-label="Region">
            {LB_REGIONS.map((r) => (
              <button
                key={r.value}
                className={`seg-btn ${region === r.value ? 'active' : ''}`}
                onClick={() => change(() => setRegion(r.value))}
                title={r.label}
              >
                {r.value}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className={`card ${loading && list.length > 0 ? 'table-loading' : ''}`} style={{ padding: '10px 18px' }}>
        <div className="table-scroll">
          <table className="team-table">
            <thead>
              <tr>
                <th style={{ width: 46 }}>#</th>
                <th>Spieler</th>
                <th style={{ textAlign: 'center' }}>RP</th>
                <th style={{ textAlign: 'center' }}>K/D</th>
                <th style={{ textAlign: 'center' }}>Matches</th>
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={`${e.position}-${e.id}`}>
                  <td style={{ color: e.position <= 3 ? 'var(--accent-2)' : 'var(--text-muted)', fontWeight: e.position <= 3 ? 800 : 400 }}>
                    {e.position}
                  </td>
                  <td className="team-player-name">
                    {looksLikeUuid(e.id) ? (
                      <span style={{ color: 'var(--text-muted)' }} title={e.id}>
                        Spieler {e.id.slice(0, 8)}…
                      </span>
                    ) : (
                      <button
                        onClick={() => onSelect(e.id, searchPlatform)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--accent-2)',
                          fontWeight: 700,
                          cursor: 'pointer',
                          padding: 0,
                          font: 'inherit',
                        }}
                        title={`${e.id} im Tracker suchen`}
                      >
                        {e.id}
                      </button>
                    )}
                  </td>
                  <td style={{ textAlign: 'center', fontWeight: 700 }}>
                    {e.rankPoints.toLocaleString('de-DE')}
                  </td>
                  <td style={{ textAlign: 'center' }}>{e.kd > 0 ? e.kd.toFixed(2) : '–'}</td>
                  <td style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                    {e.matchesPlayed > 0 ? e.matchesPlayed : '–'}
                  </td>
                </tr>
              ))}
              {loading && list.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 20 }}>
                    Bestenliste wird geladen…
                  </td>
                </tr>
              ) : null}
              {!loading && list.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 20 }}>
                    Keine Einträge für diese Auswahl.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 12, padding: '12px 0 6px' }}>
          <button
            className="badge"
            style={{ cursor: page > 1 ? 'pointer' : 'not-allowed', opacity: page > 1 ? 1 : 0.4 }}
            disabled={page <= 1 || loading}
            onClick={() => {
              setPage((p) => Math.max(1, p - 1));
              setLoading(true);
            }}
          >
            ← Zurück
          </button>
          <span style={{ alignSelf: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Seite {page} / {LB_MAX_PAGE}
          </span>
          <button
            className="badge"
            style={{ cursor: 'pointer', opacity: loading ? 0.5 : 1 }}
            disabled={loading || list.length === 0 || page >= LB_MAX_PAGE}
            onClick={() => {
              setPage((p) => Math.min(LB_MAX_PAGE, p + 1));
              setLoading(true);
            }}
          >
            Weiter →
          </button>
        </div>
      </div>
    </div>
  );
}

export function StatsPageClient() {
  const [username, setUsername] = useState('');
  const [platform, setPlatform] = useState<Platform>('uplay');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PlayerData | null>(null);
  const [searched, setSearched] = useState(false);
  // Zuletzt gesuchter Spieler — für den "Neu laden"-Button im Profil.
  const [lastSearch, setLastSearch] = useState<{ name: string; plat: Platform } | null>(null);
  // true, solange noch stille Hintergrund-Aktualisierungen ausstehen.
  const [autoUpdating, setAutoUpdating] = useState(false);
  // Laufnummer der Suche + Timer der stillen Hintergrund-Aktualisierung.
  const searchGen = useRef(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    [],
  );

  const runSearch = useCallback(async (name: string, plat: Platform) => {
    if (!name) return;
    const gen = ++searchGen.current;
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    setAutoUpdating(false);
    setLoading(true);
    setError(null);
    setData(null);
    setSearched(true);
    setLastSearch({ name, plat });

    const params = new URLSearchParams({ username: name, platform: plat });
    // no-store: niemals eine gecachte Antwort — Matchhistorie soll live sein.
    const url = `/api/player?${params.toString()}`;

    try {
      const res = await fetch(url, { cache: 'no-store' });
      const body: PlayerData | ApiError = await res.json();
      if (!res.ok) {
        setError((body as ApiError).error ?? 'Abruf fehlgeschlagen.');
        return;
      }
      setData(body as PlayerData);

      // (Ein unsichtbares iframe mit der r6data.com-Profilseite wurde
      // probiert und wieder entfernt: X-Frame-Options 'sameorigin'.)

      // R6Datas erster Abruf liefert deren alten Cache; die Suche selbst
      // stößt die Aktualisierung aus Ubisoft an, die einige Sekunden bis
      // ~1 Minute dauert (Nutzertests: mal <15 s, mal ~1 Min). Deshalb still
      // im Hintergrund nachfassen — bei 6 s, 15 s, 35 s und 70 s — und
      // stoppen, sobald neuere Daten ankommen. Profiltausch ohne Flackern;
      // eine neue Suche bricht die Kette ab (searchGen).
      const newestOf = (d: PlayerData): string =>
        d.rankHistory?.[d.rankHistory.length - 1]?.date ??
        d.recentMatches?.[0]?.date ??
        '';
      const baseline = newestOf(body as PlayerData);
      // Ohne RP-Verlauf (Spieler ohne Ranked-Partien oder R6Data liefert ihn
      // gerade nicht, z. B. "Upstream budget exceeded") lässt sich "neuere
      // Daten" nicht erkennen — dann kostet die Kette nur Kontingent (bis zu
      // 8 zusätzliche API-Aufrufe pro Suche) und bringt nichts.
      const warnings = (body as PlayerData).dataWarnings ?? [];
      // Sonderfall: R6Data aktualisiert gerade ("refresh running/deferred") —
      // dann EINMAL nach ~30 s nachfragen (2 API-Aufrufe), statt der Kette.
      if (warnings.includes('history-pending')) {
        setAutoUpdating(true);
        refreshTimer.current = setTimeout(async () => {
          if (searchGen.current !== gen) return;
          try {
            const res2 = await fetch(url, { cache: 'no-store' });
            if (res2.ok) {
              const fresh: PlayerData = await res2.json();
              if (searchGen.current !== gen) return;
              // Nur übernehmen, wenn der Verlauf jetzt da ist; sonst bleibt
              // der Stand inkl. Hinweis einfach stehen.
              if (newestOf(fresh)) setData(fresh);
            }
          } catch {
            // still: der bisherige Datenstand bleibt einfach stehen
          }
          if (searchGen.current === gen) setAutoUpdating(false);
        }, 30000);
        return;
      }
      if (!baseline || warnings.includes('history')) {
        setAutoUpdating(false);
        return;
      }
      const attempts = [6000, 15000, 35000, 70000];
      setAutoUpdating(true);
      const runAttempt = (idx: number) => {
        refreshTimer.current = setTimeout(async () => {
          if (searchGen.current !== gen) return;
          let updated = false;
          let stop = false;
          try {
            const res2 = await fetch(url, { cache: 'no-store' });
            if (res2.ok) {
              const fresh: PlayerData = await res2.json();
              if (searchGen.current !== gen) return;
              // Antwort ohne Verlauf nicht übernehmen — sie würde Graph und
              // Matches leeren, die wir gerade noch anzeigen.
              if (newestOf(fresh)) {
                setData(fresh);
                updated = newestOf(fresh) !== baseline;
              } else {
                stop = true;
              }
            } else if (res2.status === 429 || res2.status === 503) {
              // Limit/Überlastung: weiteres Nachfragen verschärft es nur.
              stop = true;
            }
          } catch {
            // still: der bisherige Datenstand bleibt einfach stehen
          }
          if (searchGen.current !== gen) return;
          if (!updated && !stop && idx + 1 < attempts.length) {
            runAttempt(idx + 1);
          } else {
            setAutoUpdating(false);
          }
        }, attempts[idx] - (idx > 0 ? attempts[idx - 1] : 0));
      };
      runAttempt(0);
    } catch {
      setError('Netzwerkfehler — bitte erneut versuchen.');
    } finally {
      setLoading(false);
    }
  }, []);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    void runSearch(username.trim(), platform);
  }

  // Klick in der Bestenliste: Namen + Plattform der Liste übernehmen und
  // direkt suchen (vorher wurde fälschlich die Plattform des Suchfelds genutzt).
  const searchFromLeaderboard = (name: string, plat: Platform) => {
    setUsername(name);
    setPlatform(plat);
    void runSearch(name, plat);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const showLanding = !loading && !data;

  return (
    <main className="container">
      <div className="hero">
        <h1>
          R6 <span className="accent">Tracker</span>
        </h1>
        <p>
          Gib einen Rainbow Six Siege Nutzernamen ein, um Ränge, den
          Saison-Verlauf, Operator-Statistiken je Season/Playlist und mehr
          abzurufen. Im stats.cc-/tracker.gg-Stil gestaltet.
        </p>
      </div>

      <form className="search" onSubmit={handleSearch}>
        <select
          value={platform}
          onChange={(e) => setPlatform(e.target.value as Platform)}
          aria-label="Plattform"
        >
          {PLATFORMS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <input
          type="text"
          placeholder="Nutzername suchen..."
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoFocus
        />
        <button type="submit" disabled={loading || !username.trim()}>
          {loading ? 'Suchen...' : 'Suchen'}
        </button>
      </form>

      <SavedPlayers
        onSelect={(p) => {
          setUsername(p.username);
          setPlatform(p.platform);
          void runSearch(p.username, p.platform);
        }}
      />

      {error ? <div className="message error">{error}</div> : null}

      {loading ? (
        <div style={{ marginTop: '28px' }}>
          <div className="message info" style={{ marginBottom: '16px' }}>Daten werden abgerufen...</div>
          <PlayerSkeleton />
        </div>
      ) : null}

      {!loading && !error && data ? (
        <PlayerProfile
          data={data}
          autoUpdating={autoUpdating}
          onRefresh={
            lastSearch ? () => void runSearch(lastSearch.name, lastSearch.plat) : undefined
          }
        />
      ) : null}

      {!loading && !error && !data && searched ? (
        <div className="message info">Kein Spieler mit diesem Namen gefunden.</div>
      ) : null}

      {/* Startansicht: Live-Status + Bestenliste, solange kein Profil offen ist */}
      {showLanding ? (
        <>
          <GameStatusBar />
          <Leaderboard onSelect={searchFromLeaderboard} />
        </>
      ) : null}

    </main>
  );
}
