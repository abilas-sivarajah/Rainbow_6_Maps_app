'use client';

// Operator-Tabelle im tracker.gg-/stats.cc-Stil: Season- und Playlist-Filter
// (lädt per /api/player/operators nach), Angriff/Verteidigung, sortierbare
// Spalten und eine Summenzeile über die gefilterten Operatoren.

import { useRef, useState, type ReactNode } from 'react';

import { FIRST_OPERATOR_SEASON, OPERATOR_MODES, seasonCode } from '@/lib/playlists';
import type { OperatorDetail, OperatorStatsResult, Platform } from '@/lib/types';

type SortKey =
  | 'rounds'
  | 'roundWinPct'
  | 'kd'
  | 'kills'
  | 'deaths'
  | 'assists'
  | 'headshotPct'
  | 'kpr'
  | 'entry'
  | 'clutches'
  | 'aces';

type Side = 'all' | 'atk' | 'def';

const DEFAULT_MODE = 'ranked';

function kdClass(kd: number): string {
  if (kd >= 1.2) return 'kd-high';
  if (kd >= 1.0) return 'kd-good';
  if (kd >= 0.8) return 'kd-warning';
  return 'kd-low';
}

const sideOf = (o: OperatorDetail): 'atk' | 'def' | '' =>
  /^att/i.test(o.side) ? 'atk' : /^def/i.test(o.side) ? 'def' : '';

const entryOf = (o: OperatorDetail): number => o.firstBloods - o.firstDeaths;

const fmt = (n: number, digits = 0): string =>
  n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const COLUMNS: Array<{
  key: SortKey;
  label: string;
  title: string;
  value: (o: OperatorDetail) => number;
  render: (o: OperatorDetail) => ReactNode;
}> = [
  { key: 'rounds', label: 'Runden', title: 'Gespielte Runden', value: (o) => o.rounds, render: (o) => fmt(o.rounds) },
  {
    key: 'roundWinPct',
    label: 'Win %',
    title: 'Runden-Winrate',
    value: (o) => o.roundWinPct,
    render: (o) => `${fmt(o.roundWinPct, 1)}%`,
  },
  {
    key: 'kd',
    label: 'K/D',
    title: 'Kills pro Tod',
    value: (o) => o.kd,
    render: (o) => <span className={kdClass(o.kd)}>{fmt(o.kd, 2)}</span>,
  },
  { key: 'kills', label: 'Kills', title: 'Kills', value: (o) => o.kills, render: (o) => fmt(o.kills) },
  { key: 'deaths', label: 'Tode', title: 'Tode', value: (o) => o.deaths, render: (o) => fmt(o.deaths) },
  { key: 'assists', label: 'Assists', title: 'Assists', value: (o) => o.assists, render: (o) => fmt(o.assists) },
  {
    key: 'headshotPct',
    label: 'HS %',
    title: 'Anteil Headshot-Kills',
    value: (o) => o.headshotPct,
    render: (o) => `${fmt(o.headshotPct, 1)}%`,
  },
  { key: 'kpr', label: 'KPR', title: 'Kills pro Runde', value: (o) => o.kpr, render: (o) => fmt(o.kpr, 2) },
  {
    key: 'entry',
    label: 'Entry',
    title: 'Opening Kills − Opening Deaths (erster Kill/Tod der Runde)',
    value: entryOf,
    render: (o) => {
      const e = entryOf(o);
      return (
        <span className={e > 0 ? 'win' : e < 0 ? 'loss' : undefined} title={`${o.firstBloods} Opening Kills / ${o.firstDeaths} Opening Deaths`}>
          {e > 0 ? '+' : ''}
          {fmt(e)}
        </span>
      );
    },
  },
  { key: 'clutches', label: 'Clutches', title: 'Gewonnene Clutches', value: (o) => o.clutches, render: (o) => fmt(o.clutches) },
  { key: 'aces', label: 'Aces', title: '5 Kills in einer Runde', value: (o) => o.aces, render: (o) => fmt(o.aces) },
];

/** Summen/gewichtete Mittel über die angezeigten Operatoren. */
function summarize(ops: OperatorDetail[]) {
  let rounds = 0, kills = 0, deaths = 0, headshots = 0, winWeighted = 0, aces = 0, clutches = 0, entry = 0;
  for (const o of ops) {
    rounds += o.rounds;
    kills += o.kills;
    deaths += o.deaths;
    headshots += o.headshots;
    winWeighted += o.roundWinPct * o.rounds;
    aces += o.aces;
    clutches += o.clutches;
    entry += entryOf(o);
  }
  return {
    rounds,
    kills,
    kd: deaths > 0 ? kills / deaths : kills,
    winPct: rounds > 0 ? winWeighted / rounds : 0,
    hsPct: kills > 0 ? (headshots / kills) * 100 : 0,
    kpr: rounds > 0 ? kills / rounds : 0,
    aces,
    clutches,
    entry,
  };
}

export default function OperatorStatsTable({
  username,
  platform,
  initial,
  currentSeasonId,
  emptyText,
}: {
  username: string;
  platform: Platform;
  /** Operator-Daten aus der Profilabfrage (Standardfilter: Ranked). */
  initial: OperatorStatsResult | null;
  currentSeasonId?: number;
  /** Text, wenn der Standardfilter leer ist, weil R6Data nicht liefern konnte. */
  emptyText?: string;
}) {
  const [season, setSeason] = useState(''); // '' = Standard der API
  const [mode, setMode] = useState(DEFAULT_MODE);
  const [side, setSide] = useState<Side>('all');
  const [sortKey, setSortKey] = useState<SortKey>('rounds');
  const [loaded, setLoaded] = useState<OperatorStatsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef(new Map<string, OperatorStatsResult>());
  const reqGen = useRef(0);

  // Standardfilter zeigt immer die frischen Profil-Daten (die Profilsuche
  // aktualisiert sich nach einer Suche still im Hintergrund).
  const isDefault = season === '' && mode === DEFAULT_MODE;
  const result = isDefault ? initial : loaded;

  const applyFilter = (nextSeason: string, nextMode: string) => {
    setSeason(nextSeason);
    setMode(nextMode);
    setError(null);
    const gen = ++reqGen.current;
    if (nextSeason === '' && nextMode === DEFAULT_MODE) {
      setLoading(false);
      return;
    }
    const key = `${nextSeason}|${nextMode}`;
    const hit = cache.current.get(key);
    if (hit) {
      setLoaded(hit);
      setLoading(false);
      return;
    }
    setLoading(true);
    const params = new URLSearchParams({ username, platform, mode: nextMode });
    if (nextSeason) params.set('season', nextSeason);
    fetch(`/api/player/operators?${params.toString()}`)
      .then(async (r) => {
        const body = (await r.json().catch(() => null)) as
          | OperatorStatsResult
          | { error?: string }
          | null;
        if (!r.ok || !body || !('operators' in body)) {
          throw new Error((body as { error?: string } | null)?.error ?? 'Laden fehlgeschlagen.');
        }
        return body;
      })
      .then((res) => {
        if (gen !== reqGen.current) return;
        cache.current.set(key, res);
        setLoaded(res);
      })
      .catch((err: unknown) => {
        if (gen !== reqGen.current) return;
        setLoaded(null);
        setError(err instanceof Error ? err.message : 'Laden fehlgeschlagen.');
      })
      .finally(() => {
        if (gen === reqGen.current) setLoading(false);
      });
  };

  const latestSeason = currentSeasonId || initial?.seasonNumber || 0;
  const seasonOptions: string[] = [];
  for (let n = latestSeason; n >= FIRST_OPERATOR_SEASON; n--) seasonOptions.push(seasonCode(n));
  const defaultSeasonLabel = initial?.seasonYear
    ? initial.seasonYear === 'all'
      ? 'Standard (alle Seasons)'
      : `Aktuell (${initial.seasonYear})`
    : 'Aktuell';

  const column = COLUMNS.find((c) => c.key === sortKey) ?? COLUMNS[0];
  const rows = (result?.operators ?? [])
    .filter((o) => side === 'all' || sideOf(o) === side)
    .sort((a, b) => column.value(b) - column.value(a));
  const sum = summarize(rows);

  return (
    <div>
      <div className="filter-bar">
        <select
          aria-label="Season"
          value={season}
          onChange={(e) => applyFilter(e.target.value, mode)}
          disabled={loading}
        >
          <option value="">{defaultSeasonLabel}</option>
          <option value="all">Alle Seasons</option>
          {seasonOptions.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
        <select
          aria-label="Playlist"
          value={mode}
          onChange={(e) => applyFilter(season, e.target.value)}
          disabled={loading}
        >
          {OPERATOR_MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <div className="seg-group" role="group" aria-label="Seite">
          {(
            [
              ['all', 'Alle'],
              ['atk', 'Angriff'],
              ['def', 'Verteidigung'],
            ] as Array<[Side, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              className={`seg-btn ${side === value ? 'active' : ''}`}
              onClick={() => setSide(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {loading ? (
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>⏳ lade…</span>
        ) : null}
      </div>

      {error ? <div className="message error">{error}</div> : null}

      {rows.length > 0 ? (
        <>
          <div className="grid cols-4" style={{ marginBottom: 16 }}>
            <div className="card tile">
              <div className={`value ${kdClass(sum.kd)}`}>{fmt(sum.kd, 2)}</div>
              <div className="label">K/D · {fmt(sum.kills)} Kills</div>
            </div>
            <div className="card tile">
              <div className="value">{fmt(sum.winPct, 1)}%</div>
              <div className="label">Runden-Winrate · {fmt(sum.rounds)} Runden</div>
            </div>
            <div className="card tile">
              <div className="value">{fmt(sum.hsPct, 1)}%</div>
              <div className="label">Headshots · {fmt(sum.kpr, 2)} KPR</div>
            </div>
            <div className="card tile">
              <div className="value">
                {fmt(sum.clutches)} / {fmt(sum.aces)}
              </div>
              <div className="label">
                Clutches / Aces · Entry {sum.entry > 0 ? '+' : ''}
                {fmt(sum.entry)}
              </div>
            </div>
          </div>

          <div className={`card ${loading ? 'table-loading' : ''}`} style={{ padding: '6px 14px' }}>
            <div className="table-scroll">
              <table className="team-table op-table">
                <thead>
                  <tr>
                    <th>Operator</th>
                    {COLUMNS.map((c) => (
                      <th
                        key={c.key}
                        title={`${c.title} — klicken zum Sortieren`}
                        className={`sortable ${sortKey === c.key ? 'sorted' : ''}`}
                        onClick={() => setSortKey(c.key)}
                      >
                        {c.label}
                        {sortKey === c.key ? ' ▾' : ''}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o) => {
                    const s = sideOf(o);
                    return (
                      <tr key={`${o.name}-${o.side}`}>
                        <td>
                          <span className="op-cell">
                            {o.icon ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={o.icon} alt="" />
                            ) : null}
                            <span>{o.name}</span>
                            {s ? (
                              <span className={`side-tag ${s}`}>{s === 'atk' ? 'ATK' : 'DEF'}</span>
                            ) : null}
                          </span>
                        </td>
                        {COLUMNS.map((c) => (
                          <td key={c.key} style={sortKey === c.key ? { fontWeight: 700 } : undefined}>
                            {c.render(o)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 8 }}>
            {result?.seasonYear ? `Season: ${result.seasonYear === 'all' ? 'alle' : result.seasonYear} · ` : ''}
            Playlist: {OPERATOR_MODES.find((m) => m.value === (result?.mode ?? mode))?.label ?? result?.mode}
            {' · '}Quelle: R6Data/Arenyze
          </p>
        </>
      ) : !loading && !error ? (
        <div className="card">
          <p className="message info" style={{ margin: 0 }}>
            {isDefault && emptyText ? emptyText : 'Keine Operator-Daten für diese Auswahl.'}
          </p>
        </div>
      ) : null}
    </div>
  );
}
