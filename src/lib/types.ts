// Shared, serialisable shapes returned by /api/player and consumed by the UI.
// Kept free of any r6api.js types so they can be imported by client components.

export type Platform = 'uplay' | 'psn' | 'xbl';

export interface RankInfo {
  id: number;
  name: string;
  mmr: number;
  icon: string;
}

export interface BoardStats {
  current: RankInfo;
  max: RankInfo;
  mmr: number;
  wins: number;
  losses: number;
  abandons: number;
  matches: number;
  winRate: string;
  kills: number;
  deaths: number;
  kd: number;
  lastMatch: {
    result: string;
    mmrChange: number;
  };
}

export interface SeasonRank {
  seasonId: number;
  seasonName: string;
  seasonColor?: string;
  /** Playlist des Segments: ranked | standard | casual | event | warmup … */
  mode?: string;
  region: string;
  rank: RankInfo;
  maxRank: RankInfo;
  mmr: number;
  wins: number;
  losses: number;
  abandons: number;
  matches: number;
  winRate: string;
  kd: number;
}

export interface OperatorBrief {
  name: string;
  icon: string;
  kills: number;
  deaths: number;
  kd: number;
  winRate: string;
  matches: number;
  playtime: number;
}

/** Ausführliche Operator-Zeile (tracker.gg-Stil), aus v2 /operators. */
export interface OperatorDetail {
  name: string;
  icon: string;
  side: string; // 'Attacker' | 'Defender'
  rounds: number;
  roundWinPct: number;
  matches: number;
  kills: number;
  deaths: number;
  assists: number;
  kd: number;
  headshotPct: number;
  headshots: number;
  kpr: number;
  aces: number;
  clutches: number;
  firstBloods: number;
  firstDeaths: number;
  playtimeH: number;
}

/** Operator-Statistik für eine Season/Playlist-Kombination. */
export interface OperatorStatsResult {
  seasonYear: string; // z. B. "Y11S4" oder "all"
  seasonNumber: number | null;
  mode: string; // ranked | standard | quick-match | dual-front | siege-cup | all
  operators: OperatorDetail[];
}

/** Board einer Playlist der aktuellen Season (Ranked, Unranked, Quick Match …). */
export interface PlaylistBoard {
  id: string; // board_id aus full_profiles
  label: string;
  board: BoardStats;
}

export interface GeneralStats {
  kills: number;
  deaths: number;
  kd: number;
  wins: number;
  losses: number;
  winRate: string;
  matches: number;
  headshots: number;
  headshotPercent: string;
}

export interface RankHistoryPoint {
  date: string; // ISO timestamp
  rank: string;
  rankImage: string;
  color?: string;
  rp: number;
}

export interface PlayerMatchStat {
  username: string;
  rank: string;
  rankImage: string;
  mmr: number;
  kills: number;
  deaths: number;
  assists: number;
  hsPercent: string;
  isMe?: boolean;
}

export interface MatchDetails {
  mapName: string;
  mapImage: string;
  scoreBlue: number;
  scoreOrange: number;
  teamBlue: PlayerMatchStat[];
  teamOrange: PlayerMatchStat[];
}

export interface RecentMatch {
  date: string; // ISO timestamp
  result: 'win' | 'loss' | 'neutral';
  rpChange: number;
  rp: number;
  rank: string;
  rankImage: string;
  details?: MatchDetails;
}

export type DataWarning = 'history' | 'history-pending' | 'operators-limit' | 'operators';

export interface PlayerData {
  id: string;
  username: string;
  platform: Platform;
  avatar: string;
  level: number;
  xp: number;
  ranked: BoardStats | null;
  casual: BoardStats | null;
  currentSeasonName: string;
  currentRegion: string;
  banned?: boolean;
  banAlerts?: Array<{ reason: string; date: string; reversed: boolean }>;
  inactiveSeasons?: number; // how many seasons behind the current one (0 = active)
  history: SeasonRank[];
  /** Season-Segmente aller Playlists (history = nur Ranked). */
  seasonStats?: SeasonRank[];
  /** Alle Playlist-Boards der aktuellen Season. */
  playlists?: PlaylistBoard[];
  /** Nummer der aktuellen Season (z. B. 44), für Season-Filter. */
  currentSeasonId?: number;
  rankHistory?: RankHistoryPoint[];
  recentMatches?: RecentMatch[];
  general: GeneralStats | null;
  topOperators: OperatorBrief[];
  /** Vollständige Operator-Tabelle (Standardfilter: Ranked). */
  operatorStats?: OperatorStatsResult | null;
  /**
   * Teile, die R6Data diesmal nicht liefern konnte:
   * - history: RP-Verlauf/Matches fehlen (z. B. "Upstream budget exceeded")
   * - history-pending: fehlen, weil R6Data gerade aktualisiert
   *   ("Stats refresh is already running or deferred") → einmal nachfragen
   * - operators-limit: Operator-Abruf am Stundenlimit (HTTP 429)
   * - operators: Operator-Abruf aus anderem Grund fehlgeschlagen
   */
  dataWarnings?: DataWarning[];
  // Match-by-match history is not exposed by Ubisoft's unofficial API.
  // Reserved so the UI/struct is ready when a match source is wired up later.
  matches: unknown[];
}

export interface ApiError {
  error: string;
}
