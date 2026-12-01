// R6Data provider — seit Aug. 2026 umbenannt in **Arenyze**
// (https://r6.arenyze.com). Ein gehosteter Dienst, der die offiziellen
// Rainbow-Six-Siege-Daten serverseitig holt und hinter einem API-Key anbietet.
// Das umgeht den Ubisoft-Login komplett (kein DataDome, kein 2FA, kein
// IP-Limit), funktioniert also von überall und auch auf Vercel.
//
// Die alte v1-API (api.r6data.com/api/stats?type=…) ist abgeschaltet und
// antwortet mit HTTP 410 API_V1_REMOVED. Alles läuft jetzt über die v2-API:
//   v1 stats/fullStats/seasonalStats/isBanned/accountInfo -> GET /v2/profile
//   v1 operatorStats -> GET /v2/operators
//   v1 leaderboards  -> GET /v2/leaderboard   (platform: pc | psn | xbl)
//   v1 gameStats     -> GET /v2/gamestats
// Doku: https://docs.arenyze.com/r6 — Header bleibt `api-key`, der bisherige
// Key (Env R6DATA_API_KEY) gilt weiter.

import { OPERATOR_ICONS } from './operatorIcons';
import { parseFullProfiles, type FullProfilesData } from './fullProfiles';
import { playlistLabel, playlistSortKey, seasonCode } from './playlists';
import type {
  BoardStats,
  DataWarning,
  GeneralStats,
  OperatorBrief,
  OperatorDetail,
  OperatorStatsResult,
  PlayerData,
  Platform,
  PlaylistBoard,
  RankHistoryPoint,
  RankInfo,
  RecentMatch,
  SeasonRank,
} from './types';

const BASE = 'https://public-api.arenyze.com/r6/api';

export function hasR6DataKey(): boolean {
  return !!(process.env.R6DATA_API_KEY ?? process.env.R6_DATA_KEY);
}

function apiKey(): string {
  const k = process.env.R6DATA_API_KEY ?? process.env.R6_DATA_KEY;
  if (!k) throw new Error('Missing R6DATA_API_KEY in .env.local');
  return k;
}

/** GET auf einen v2-Endpoint, z. B. v2Get('/profile', {...}). */
async function v2Get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  return r6dataGetPath<T>(`/v2${path}`, params);
}

async function r6dataGetPath<T>(
  path: string,
  params: Record<string, string> = {},
): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const url = `${BASE}${path}${qs ? `?${qs}` : ''}`;
  const res = await fetch(url, { headers: { 'api-key': apiKey() } });
  const text = await res.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`R6Data non-JSON response (HTTP ${res.status}): ${text.slice(0, 120)}`);
  }
  if (!res.ok) {
    const msg = (data as { message?: string; error?: string })?.message ??
      (data as { error?: string })?.error ?? `HTTP ${res.status}`;
    // 401/403 = Key fehlt, ungültig oder abgelaufen ("API Key expired ...").
    if (res.status === 401 || res.status === 403) {
      throw new Error(`R6Data: invalid API key (${res.status}): ${msg}`);
    }
    if (res.status === 404) return null as T;
    throw new Error(`R6Data error (HTTP ${res.status}): ${msg}`);
  }
  return data as T;
}

/** Defensively read a ban flag from R6Data's isBanned response. */
function pickBanned(res: unknown): boolean {
  if (!res || typeof res !== 'object') return false;
  const r = res as Record<string, unknown>;
  for (const k of ['isBanned', 'banned', 'is_banned']) {
    if (typeof r[k] === 'boolean') return r[k] as boolean;
  }
  // Some APIs return a list of bans.
  const bans = (r.bans ?? r.sanctions) as unknown;
  if (Array.isArray(bans)) return bans.length > 0;
  return false;
}

/** Ban reasons/dates from isBanned's banAlerts (documented shape). */
function pickBanAlerts(res: unknown): PlayerData['banAlerts'] {
  const alerts = (res as { banAlerts?: unknown })?.banAlerts;
  if (!Array.isArray(alerts)) return undefined;
  const mapped = alerts
    .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object')
    .map((a) => ({
      reason: typeof a.reasonName === 'string' ? a.reasonName : '',
      date: typeof a.banDate === 'string' ? a.banDate : '',
      reversed: a.banReversed === true,
    }));
  return mapped.length > 0 ? mapped : undefined;
}

function pickAvatar(account: unknown, username: string): string {
  const a = (account ?? {}) as Record<string, unknown>;
  // R6Data returns a ready-to-use avatar URL.
  const pic = a.profilePicture as string | undefined;
  if (pic) return pic.replace('_146_146', '_256_256');
  const uid = (a.profileId as string) ?? (a.userId as string) ?? '';
  if (uid) return `https://ubisoft-avatars.akamaized.net/${uid}/default_256_256.png`;
  const letter = (username[0] ?? 'R').toUpperCase();
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="76" height="76">` +
    `<rect width="76" height="76" rx="12" fill="#4d8bf0"/>` +
    `<text x="38" y="50" font-family="Arial" font-size="34" font-weight="bold" fill="#fff" text-anchor="middle">${letter}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** R6Data hosts rank tier images, e.g. .../bronze-5.webp. */
function rankImageUrl(name: string): string | null {
  if (!name || name === 'Unranked') return null;
  const slug = name.toLowerCase().replace(/\s+/g, '-');
  return `https://r6data.com/assets/img/r6_ranks_img/${slug}.webp`;
}

/** Swap the generated SVG rank icons for R6Data's real tier images. */
function withRealRankIcons(board: BoardStats | null): BoardStats | null {
  if (!board) return board;
  board.current.icon = rankImageUrl(board.current.name) ?? board.current.icon;
  board.max.icon = rankImageUrl(board.max.name) ?? board.max.icon;
  return board;
}

// Ranked 2.0 RP thresholds: tiers start at 1000 RP and span 500 RP each,
// divisions 100 RP each (verified against R6Data's own seasons table, e.g.
// 2562 RP -> Gold 5, 1611 -> Bronze 4, 1359 -> Copper 2). 4500+ = Champions.
const RP_TIERS = ['Copper', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Emerald', 'Diamond'];

function rankNameFromRp(rp: number | null | undefined): string {
  if (rp == null || rp <= 0) return 'Unranked';
  if (rp >= 4500) return 'Champions';
  const clamped = Math.max(rp, 1000);
  const tier = Math.min(Math.floor((clamped - 1000) / 500), RP_TIERS.length - 1);
  const division = 5 - Math.floor(((clamped - 1000) % 500) / 100);
  return `${RP_TIERS[tier]} ${division}`;
}

function rankInfoFromRp(rp: number | null | undefined): RankInfo {
  const name = rankNameFromRp(rp);
  return { id: 0, name, mmr: rp ?? 0, icon: rankImageUrl(name) ?? '' };
}

// One "segment" of R6Data's seasonsStats/fullStats response; the ranked
// per-season segments carry everything the seasons table shows.
interface RawSeasonStat {
  value?: number | null;
  // Tracker-Format: Rang-Stats tragen oft Name/Bild des Rangs gleich mit.
  metadata?: { name?: string; rankName?: string; imageUrl?: string; iconUrl?: string };
}

interface RawSeasonSegment {
  type?: string;
  attributes?: { season?: number; gamemode?: string };
  metadata?: { name?: string; shortName?: string; color?: string };
  stats?: Record<string, RawSeasonStat | undefined>;
}

/**
 * Rang eines Season-Segments: bevorzugt Name/Bild aus den Segment-Metadaten
 * (stimmt auch für Ranked 3.0 / v7), sonst aus der Ranked-2.0-RP-Tabelle.
 */
function segmentRank(stat: RawSeasonStat | undefined, fallbackRp: number | null): RankInfo {
  const meta = stat?.metadata;
  const name = meta?.name ?? meta?.rankName;
  if (name && /^(unranked|copper|bronze|silver|gold|platinum|emerald|diamond|champion)/i.test(name)) {
    return {
      id: 0,
      name,
      mmr: num(stat?.value ?? fallbackRp),
      icon: meta?.imageUrl ?? meta?.iconUrl ?? rankImageUrl(name) ?? '',
    };
  }
  return rankInfoFromRp(stat?.value ?? fallbackRp);
}

/**
 * Map season segments to the per-season history the UI renders.
 * modes = null → alle Playlists (jedes Segment trägt dann `mode`).
 */
function parseSeasonHistory(res: unknown, modes: string[] | null = ['pvp_ranked']): SeasonRank[] {
  const segments =
    (res as { data?: { segments?: RawSeasonSegment[] } })?.data?.segments ?? [];
  const out: SeasonRank[] = [];
  for (const seg of segments) {
    const gamemode = seg.attributes?.gamemode ?? '';
    if (seg.type !== 'season' || !gamemode) continue;
    if (modes && !modes.includes(gamemode)) continue;
    const stat = (key: string): number => num(seg.stats?.[key]?.value);
    const rp = seg.stats?.rankPoints?.value ?? null;
    const maxRp = seg.stats?.maxRankPoints?.value ?? null;
    const wins = stat('matchesWon');
    const losses = stat('matchesLost');
    const matches = stat('matchesPlayed');
    const kills = stat('kills');
    const deaths = stat('deaths');
    out.push({
      seasonId: seg.attributes?.season ?? 0,
      seasonName: seg.metadata?.name ?? seg.metadata?.shortName ?? '',
      seasonColor: seg.metadata?.color,
      mode: gamemode.replace(/^pvp_/, ''),
      region: seg.metadata?.shortName ?? '',
      rank: segmentRank(seg.stats?.rankPoints ?? undefined, maxRp),
      maxRank: segmentRank(seg.stats?.maxRankPoints ?? undefined, null),
      mmr: Number(rp ?? maxRp ?? 0),
      wins,
      losses,
      abandons: Math.max(0, matches - wins - losses),
      matches,
      winRate:
        wins + losses > 0 ? `${((wins / (wins + losses)) * 100).toFixed(1)}%` : '0%',
      kd: deaths > 0 ? Math.round((kills / deaths) * 100) / 100 : kills,
    });
  }
  return out.sort((a, b) => b.seasonId - a.seasonId);
}

/** Small side-coloured operator badge (no external icon hosting needed). */
function operatorIcon(name: string, side: string): string {
  const color = side === 'Attacker' ? '#e8732a' : '#3b82f6';
  const label = name.trim().slice(0, 3);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">` +
    `<rect width="48" height="48" rx="8" fill="${color}"/>` +
    `<text x="24" y="30" font-family="Arial" font-size="15" font-weight="bold" fill="#0b0e14" text-anchor="middle">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// Felder laut SDK-Typen (OperatorStatsEntry von @arenyze/rainbow-six-siege).
// Viele Werte können null sein — deshalb alles optional und über num() gelesen.
interface RawOperator {
  operator: string;
  side: string | null;
  kd?: number | null;
  winPercent?: number | null; // Runden-Winrate
  wins?: number; // gewonnene Runden
  losses?: number;
  kills?: number;
  deaths?: number;
  assists?: number;
  aces?: number;
  headshots?: number;
  headshotPercent?: number | null;
  roundsPlayed?: number;
  matchesPlayed?: number;
  matchesWon?: number;
  matchesLost?: number;
  matchWinPercent?: number | null;
  firstBloods?: number;
  firstDeaths?: number;
  clutches?: number;
  killsPerRound?: number | null;
  timePlayedMs?: number;
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * v2 /operators liefert { operators: { seasonYear, …, operators: [...] } };
 * defensiv auch ein flaches Array bzw. { operators: [...] } akzeptieren.
 */
function extractOperators(res: unknown): RawOperator[] {
  const pick = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : null);
  const outer = (res as { operators?: unknown } | null)?.operators;
  const arr =
    pick(res) ??
    pick(outer) ??
    pick((outer as { operators?: unknown } | undefined)?.operators) ??
    [];
  return arr.filter(
    (o): o is RawOperator =>
      !!o && typeof o === 'object' && typeof (o as RawOperator).operator === 'string',
  );
}

function normalizeOpName(name: string): string {
  return name
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

const opIcon = (o: RawOperator): string =>
  OPERATOR_ICONS[normalizeOpName(o.operator)] ?? operatorIcon(o.operator, o.side ?? '');

const round = (v: number, digits = 2): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

/** Meistgespielte zuerst (nach Runden). */
const byRounds = (ops: RawOperator[]): RawOperator[] =>
  [...ops].sort((a, b) => num(b.roundsPlayed) - num(a.roundsPlayed));

/** Vollständige Operator-Zeilen für die tracker.gg-artige Tabelle. */
function mapOperatorDetails(ops: RawOperator[]): OperatorDetail[] {
  return byRounds(ops)
    .filter((o) => num(o.roundsPlayed) > 0 || num(o.matchesPlayed) > 0)
    .map((o) => {
      const kills = num(o.kills);
      const deaths = num(o.deaths);
      const rounds = num(o.roundsPlayed);
      const wins = num(o.wins);
      const losses = num(o.losses);
      const headshots = num(o.headshots);
      return {
        name: o.operator.trim(),
        icon: opIcon(o),
        side: o.side ?? '',
        rounds,
        roundWinPct:
          o.winPercent != null
            ? round(num(o.winPercent), 1)
            : wins + losses > 0
              ? round((wins / (wins + losses)) * 100, 1)
              : 0,
        matches: num(o.matchesPlayed),
        kills,
        deaths,
        assists: num(o.assists),
        kd: o.kd != null ? round(num(o.kd)) : deaths > 0 ? round(kills / deaths) : kills,
        headshotPct:
          o.headshotPercent != null
            ? round(num(o.headshotPercent), 1)
            : kills > 0
              ? round((headshots / kills) * 100, 1)
              : 0,
        headshots,
        kpr:
          o.killsPerRound != null
            ? round(num(o.killsPerRound))
            : rounds > 0
              ? round(kills / rounds)
              : 0,
        aces: num(o.aces),
        clutches: num(o.clutches),
        firstBloods: num(o.firstBloods),
        firstDeaths: num(o.firstDeaths),
        playtimeH: round(num(o.timePlayedMs) / 3_600_000, 1),
      };
    });
}

/** v2-/operators-Antwort → OperatorStatsResult (inkl. Filter-Echo). */
function toOperatorStatsResult(res: unknown, requestedMode: string): OperatorStatsResult | null {
  if (!res || typeof res !== 'object') return null;
  const block = (res as { operators?: unknown }).operators;
  const meta = (block && typeof block === 'object' && !Array.isArray(block)
    ? block
    : {}) as { seasonYear?: unknown; seasonNumber?: unknown; sessionType?: unknown };
  const filters = ((res as { filters?: unknown }).filters ?? {}) as {
    seasonYear?: unknown;
    modes?: unknown;
  };
  const seasonYear =
    typeof meta.seasonYear === 'string'
      ? meta.seasonYear
      : typeof filters.seasonYear === 'string'
        ? filters.seasonYear
        : '';
  const seasonNum = Number(meta.seasonNumber);
  return {
    seasonYear,
    seasonNumber: Number.isFinite(seasonNum) && seasonNum > 0 ? seasonNum : null,
    mode: typeof filters.modes === 'string' && filters.modes ? filters.modes : requestedMode,
    operators: mapOperatorDetails(extractOperators(res)),
  };
}

/**
 * Operator-Statistik eines Spielers für eine Season + Playlist (lazy geladen,
 * wenn im Profil die Filter geändert werden). seasonYear leer = API-Standard.
 */
export async function getOperatorStats(
  platform: Platform,
  username: string,
  seasonYear: string,
  mode: string,
): Promise<OperatorStatsResult | null> {
  const params: Record<string, string> = {
    nameOnPlatform: username,
    platformType: platform,
    modes: mode,
  };
  if (seasonYear) params.seasonYear = seasonYear;
  const res = await v2Get<unknown>('/operators', params);
  return toOperatorStatsResult(res, mode);
}

function mapOperators(ops: RawOperator[]): OperatorBrief[] {
  return byRounds(ops).slice(0, 8).map((o) => {
    const kills = num(o.kills);
    const deaths = num(o.deaths);
    const wins = num(o.wins);
    const losses = num(o.losses);
    const winPct =
      o.winPercent != null
        ? num(o.winPercent)
        : wins + losses > 0
          ? Math.round((wins / (wins + losses)) * 1000) / 10
          : 0;
    return {
      name: o.operator.trim(),
      icon: opIcon(o),
      kills,
      deaths,
      kd: o.kd != null ? num(o.kd) : deaths > 0 ? Math.round((kills / deaths) * 100) / 100 : kills,
      winRate: `${winPct}%`,
      matches: num(o.matchesPlayed),
      playtime: Math.round((num(o.timePlayedMs) / 3_600_000) * 10) / 10,
    };
  });
}

/** Aggregate per-operator (ranked) stats into a career overview. */
function aggregateGeneral(ops: RawOperator[]): GeneralStats | null {
  if (ops.length === 0) return null;
  let kills = 0, deaths = 0, headshots = 0, wins = 0, losses = 0, rounds = 0;
  for (const o of ops) {
    kills += num(o.kills);
    deaths += num(o.deaths);
    headshots += num(o.headshots);
    wins += num(o.wins);
    losses += num(o.losses);
    rounds += num(o.roundsPlayed);
  }
  return {
    kills,
    deaths,
    kd: deaths > 0 ? Math.round((kills / deaths) * 100) / 100 : kills,
    wins,
    losses,
    winRate: wins + losses > 0 ? `${((wins / (wins + losses)) * 100).toFixed(1)}%` : '0%',
    matches: rounds,
    headshots,
    headshotPercent: kills > 0 ? `${((headshots / kills) * 100).toFixed(1)}%` : '0%',
  };
}

interface RawHistoryPoint {
  0: string; // timestamp
  1: { value: number; metadata?: { rank?: string; color?: string; imageUrl?: string } };
}

function historyArray(seasonal: unknown): RawHistoryPoint[] {
  const data = (seasonal as { data?: { history?: { data?: RawHistoryPoint[] } } })
    ?.data?.history?.data;
  return Array.isArray(data) ? data : [];
}

/** Chronological RP timeline of the current season (for the profile chart). */
function parseRankHistory(seasonal: unknown): RankHistoryPoint[] {
  return historyArray(seasonal) // newest first
    .map((p) => ({
      date: p[0],
      rp: p[1]?.value ?? 0,
      rank: p[1]?.metadata?.rank ?? '',
      rankImage: p[1]?.metadata?.imageUrl ?? '',
      color: p[1]?.metadata?.color,
    }))
    .reverse();
}

/**
 * Derive recent ranked matches from the RP timeline: each consecutive pair of
 * points is one match — RP up = win, RP down = loss. (R6Data has no per-match
 * endpoint; this mirrors how trackers show "recent matches".)
 */
function parseRecentMatches(seasonal: unknown): RecentMatch[] {
  const data = historyArray(seasonal); // newest first
  const out: RecentMatch[] = [];
  for (let i = 0; i < data.length - 1 && out.length < 20; i++) {
    const cur = data[i];
    const prev = data[i + 1];
    const rp = cur[1]?.value ?? 0;
    const rpChange = rp - (prev[1]?.value ?? 0);
    if (rpChange === 0) continue;
    const meta = cur[1]?.metadata ?? {};
    out.push({
      date: cur[0],
      result: rpChange > 0 ? 'win' : 'loss',
      rpChange,
      rp,
      rank: meta.rank ?? '',
      rankImage: meta.imageUrl ?? '',
    });
  }
  return out;
}

// --- Leaderboard, Live-Spielerzahlen & Serverstatus --------------------------

export interface LeaderboardEntry {
  id: string;
  kd: number;
  matchesPlayed: number;
  rankPoints: number;
  position: number;
}

export type LeaderboardPlatform = 'pc' | 'psn' | 'xbl';
export type LegendsRegion = 'EUMENA' | 'NCSA' | 'APAC';

/**
 * Ranked-Bestenliste (Top-RP) oder — mit legendsRegion — die Legend-Division
 * einer Region. v2: { platform, page, entries } (100 Einträge/Seite, 1–50).
 */
export async function getLeaderboard(
  page = 1,
  platform: LeaderboardPlatform = 'pc',
  legendsRegion?: LegendsRegion,
): Promise<LeaderboardEntry[]> {
  const params: Record<string, string> = { page: String(page), platform };
  if (legendsRegion) {
    params.type = 'legends';
    params.region = legendsRegion;
  }
  const res = await v2Get<{ entries?: unknown } | unknown[] | null>('/leaderboard', params);
  const data = Array.isArray(res) ? res : (res as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(data)) return [];
  return data
    .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
    .map((e) => ({
      id: typeof e.id === 'string' ? e.id : '',
      kd: Number(e.kd ?? 0),
      matchesPlayed: Number(e.matchesPlayed ?? 0),
      rankPoints: Number(e.rankPoints ?? 0),
      position: Number(e.position ?? 0),
    }))
    .filter((e) => e.id);
}

export interface TwitchStats {
  viewers: number;
  peakViewers: number;
  liveChannels: number;
  followers: number;
  categoryRank: number | null;
}

export interface GameStatus {
  playersOnline: number | null;
  monthlyActive: number | null;
  steamConcurrent: number | null;
  totalRegistered: number | null;
  /** Geschätzte monatlich aktive Spieler je Plattform. */
  platforms: { pc: number; playstation: number; xbox: number } | null;
  lastUpdated: string | null;
  services: Array<{ name: string; status: string; details: string[] }>;
  twitch: TwitchStats | null;
}

interface RawGameStats {
  steam?: { concurrent?: number; estimate?: number };
  crossPlatform?: {
    totalRegistered?: number;
    monthlyActive?: number;
    platforms?: { pc?: number; playstation?: number; xbox?: number };
  };
  ubisoft?: { onlineEstimate?: number };
  lastUpdated?: string;
}

interface RawTwitchStats {
  liveViewers?: { current?: number; peak?: number };
  channels?: { live?: number };
  category?: { followers?: number; rank?: number };
}

const numOrNull = (v: unknown): number | null => {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export async function getGameStatus(): Promise<GameStatus> {
  const [stats, services, twitch] = await Promise.all([
    v2Get<RawGameStats | null>('/gamestats').catch(() => null),
    // servicestatus hat keinen v2-Pfad, liegt direkt unter /r6/api.
    r6dataGetPath<Array<{ name?: string; status?: string; services?: unknown }>>(
      '/servicestatus',
    ).catch(() => null),
    v2Get<RawTwitchStats | null>('/twitchstats').catch(() => null),
  ]);
  const p = stats?.crossPlatform?.platforms;
  return {
    playersOnline: numOrNull(stats?.ubisoft?.onlineEstimate),
    monthlyActive: numOrNull(stats?.crossPlatform?.monthlyActive),
    steamConcurrent: numOrNull(stats?.steam?.concurrent ?? stats?.steam?.estimate),
    totalRegistered: numOrNull(stats?.crossPlatform?.totalRegistered),
    platforms: p ? { pc: num(p.pc), playstation: num(p.playstation), xbox: num(p.xbox) } : null,
    lastUpdated: typeof stats?.lastUpdated === 'string' ? stats.lastUpdated : null,
    services: Array.isArray(services)
      ? services.map((s) => ({
          name: s.name ?? '',
          status: s.status ?? '',
          details: Array.isArray(s.services)
            ? s.services.filter((d): d is string => typeof d === 'string')
            : [],
        }))
      : [],
    twitch: twitch?.liveViewers
      ? {
          viewers: num(twitch.liveViewers.current),
          peakViewers: num(twitch.liveViewers.peak),
          liveChannels: num(twitch.channels?.live),
          followers: num(twitch.category?.followers),
          categoryRank: numOrNull(twitch.category?.rank),
        }
      : null,
  };
}

/** Nur diese v2-Endpoints dürfen über den Debug-Probe angesprochen werden. */
const PROBE_ENDPOINTS = ['profile', 'fullstats', 'operators'] as const;

/**
 * Debug helper: forward arbitrary params to a v2 player endpoint, so
 * undocumented parameters (e.g. past-season filters) can be probed safely.
 */
export async function r6dataProbe(
  endpoint: string,
  params: Record<string, string>,
): Promise<unknown> {
  if (!(PROBE_ENDPOINTS as readonly string[]).includes(endpoint)) {
    return { __error: `probeType must be one of: ${PROBE_ENDPOINTS.join(', ')}` };
  }
  try {
    return await v2Get<unknown>(`/${endpoint}`, params);
  } catch (err) {
    return { __error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Debug helper: fetch the raw v2 responses the tracker uses, so their exact
 * shapes can be inspected (`/api/player?raw=1&username=…`).
 */
export async function getR6DataRawDebug(
  platform: Platform,
  username: string,
): Promise<Record<string, unknown>> {
  const grab = async (path: string, params: Record<string, string>) => {
    try {
      return await v2Get<unknown>(path, params);
    } catch (err) {
      return { __error: err instanceof Error ? err.message : String(err) };
    }
  };
  const base = { nameOnPlatform: username, platformType: platform };
  const [profile, operators] = await Promise.all([
    grab('/profile', base),
    grab('/operators', { ...base, modes: 'ranked' }),
  ]);
  return { profile, operators };
}

// v2 /profile bündelt, was in v1 fünf Aufrufe waren (stats, seasonsStats,
// seasonalStats, isBanned, accountInfo). Die Unterobjekte behalten die alten
// v1-Formen, daher bleiben die Parser unverändert:
//   stats   -> { platform_families_full_profiles }  (parseFullProfiles)
//   seasons -> { data: { platformInfo, metadata, segments } } (parseSeasonHistory)
//   history -> { data: { history: { data } } }      (parseRankHistory)
//   banned  -> { isBanned, banAlerts }               (pickBanned/pickBanAlerts)
interface ProfileV2Response {
  stats?: FullProfilesData;
  account?: { level?: number; xp?: number; profilePicture?: string };
  banned?: unknown;
  seasons?: {
    data?: {
      platformInfo?: {
        platformUserId?: string;
        platformUserHandle?: string;
        avatarUrl?: string;
      };
      metadata?: { currentSeason?: number; clearanceLevel?: number };
      segments?: unknown[];
    };
  };
  history?: unknown;
  meta?: { partial?: boolean; errors?: Record<string, unknown> };
}

/**
 * Best-effort: die r6data.com-Profilseite des Spielers anpingen. Erst DAS
 * stößt dort die Aktualisierung aus Ubisoft an — die reine API liefert nur
 * R6Datas Cache und hat keinen Refresh-Parameter (nachgewiesen: Matches
 * erschienen erst nach einem Besuch der Profilseite). Der stille
 * Client-Refresh ein paar Sekunden später holt dann die frischen Daten.
 */
async function triggerR6DataRefresh(
  platform: Platform,
  username: string,
): Promise<void> {
  try {
    await fetch(
      // r6data.com leitet inzwischen per 301 hierher um — direkt ansprechen.
      `https://r6.arenyze.com/stats?username=${encodeURIComponent(username)}&platform=${encodeURIComponent(platform)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      },
    );
  } catch {
    // best effort — bei Fehler bleibt es einfach beim Cache-Stand
  }
}

export async function getPlayerDataViaR6Data(
  platform: Platform,
  username: string,
): Promise<PlayerData | null> {
  const base = { nameOnPlatform: username, platformType: platform };

  // Eine Suche = 2 API-Aufrufe (v1 brauchte 4): /v2/profile bündelt Boards,
  // Seasons, RP-Verlauf, Bans und Account; /v2/operators die Operatoren.
  // Parallel dazu: Refresh auf der Profilseite anstoßen (siehe oben).
  const warnings: DataWarning[] = [];
  const [profile, operatorsRes] = await Promise.all([
    v2Get<ProfileV2Response | null>('/profile', base),
    v2Get<unknown>('/operators', { ...base, modes: 'ranked' }).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      // 429 = Stundenlimit des API-Plans ("Too many uncached players this hour").
      warnings.push(isRateLimit(msg) ? 'operators-limit' : 'operators');
      console.warn('[r6-tracker] R6Data operators failed (continuing):', msg);
      return null;
    }),
    triggerR6DataRefresh(platform, username),
  ]);
  // Keine Profilstruktur => Spieler nicht gefunden.
  if (!profile || (!profile.stats?.platform_families_full_profiles && !profile.seasons?.data)) {
    return null;
  }
  if (profile.meta?.partial) {
    console.warn('[r6-tracker] R6Data profile is partial:', JSON.stringify(profile.meta.errors ?? {}));
  }
  // RP-Verlauf fehlt → ohne ihn gibt es weder Graph noch "letzte Matches";
  // das soll die UI klar sagen. Zwei Fälle laut Arenyze:
  //  - "Stats refresh is already running or deferred" → kommt gleich, einmal nachfragen
  //  - sonst (z. B. "Upstream budget exceeded") → Nachfragen bringt nichts
  if (!profile.history || profile.meta?.errors?.history) {
    const reason = String(profile.meta?.errors?.history ?? '');
    warnings.push(/refresh|running|deferred/i.test(reason) ? 'history-pending' : 'history');
  }

  const profiles = parseFullProfiles(profile.stats ?? {});
  const ranked = withRealRankIcons(profiles.ranked);
  const casual = withRealRankIcons(profiles.casual);
  const seasonal = profile.history;
  const banRes = profile.banned;

  const info = profile.seasons?.data?.platformInfo ?? {};
  const meta = profile.seasons?.data?.metadata ?? {};
  const level = num(profile.account?.level ?? meta.clearanceLevel);
  const xp = num(profile.account?.xp);
  const operators = extractOperators(operatorsRes);

  // Inactivity: how many seasons behind the current one is the player's data.
  // Das Profil liefert die aktuelle Season gleich mit — kein Hardcoding nötig;
  // R6_CURRENT_SEASON bleibt als manueller Override.
  const currentSeason = Number(process.env.R6_CURRENT_SEASON ?? meta.currentSeason ?? 0);
  const inactiveSeasons =
    profiles.seasonId > 0 && profiles.seasonId < currentSeason
      ? currentSeason - profiles.seasonId
      : 0;

  // Make the current ranked rank authoritative: use R6Data's own rank name +
  // image from the latest seasonalStats point. This stays correct across rank
  // system changes (e.g. Ranked 3.0 / v7) without hardcoding the rank table.
  const latest = historyArray(seasonal)[0];
  const latestMeta = latest?.[1]?.metadata;
  if (ranked && latestMeta?.rank) {
    ranked.current = {
      ...ranked.current,
      name: latestMeta.rank,
      mmr: latest[1]?.value ?? ranked.current.mmr,
      icon: latestMeta.imageUrl || ranked.current.icon,
    };
  }

  // Alle Playlists der aktuellen Season (Ranked immer, sonst nur mit Spielen).
  const playlists: PlaylistBoard[] = profiles.boards
    .filter((b) => b.id === 'ranked' || b.board.matches > 0)
    .sort((a, b) => playlistSortKey(a.id) - playlistSortKey(b.id))
    .map((b) => ({ id: b.id, label: playlistLabel(b.id), board: b.board }));

  const seasonStats = parseSeasonHistory(profile.seasons, null);
  const currentSeasonId =
    currentSeason ||
    profiles.seasonId ||
    seasonStats.reduce((max, s) => Math.max(max, s.seasonId), 0);

  return {
    id: info.platformUserId ?? username,
    username: info.platformUserHandle ?? username,
    platform,
    avatar:
      info.avatarUrl ||
      pickAvatar(
        { profilePicture: profile.account?.profilePicture, profileId: info.platformUserId },
        username,
      ),
    level,
    xp,
    ranked,
    casual,
    currentSeasonName:
      profiles.seasonId > 0 ? `Season ${profiles.seasonId} · ${seasonCode(profiles.seasonId)}` : '',
    currentRegion: '',
    banned: pickBanned(banRes),
    banAlerts: pickBanAlerts(banRes),
    inactiveSeasons,
    history: seasonStats.filter((s) => s.mode === 'ranked'),
    seasonStats,
    playlists,
    currentSeasonId: currentSeasonId || undefined,
    rankHistory: parseRankHistory(seasonal),
    recentMatches: parseRecentMatches(seasonal),
    general: aggregateGeneral(operators),
    topOperators: mapOperators(operators),
    operatorStats: toOperatorStatsResult(operatorsRes, 'ranked'),
    dataWarnings: warnings.length ? warnings : undefined,
    matches: [],
  };
}

/** Fehlertext stammt von einem HTTP 429 (Rate-/Stundenlimit von R6Data)? */
export function isRateLimit(message: string): boolean {
  return /HTTP 429|too many/i.test(message);
}
