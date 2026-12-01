// Gemeinsame Helfer für Playlists und Season-Codes (Server + Client).

/** board_id (full_profiles) bzw. Segment-gamemode ohne "pvp_" → Anzeigename. */
const PLAYLIST_LABELS: Record<string, string> = {
  ranked: 'Ranked',
  standard: 'Unranked',
  casual: 'Quick Match',
  event: 'Event',
  warmup: 'Aufwärmen',
};

/** Reihenfolge, in der Playlists angezeigt werden. */
export const PLAYLIST_ORDER = ['ranked', 'standard', 'casual', 'event', 'warmup'];

export function playlistLabel(id: string): string {
  const key = id.replace(/^pvp_/, '');
  return PLAYLIST_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

export function playlistSortKey(id: string): number {
  const i = PLAYLIST_ORDER.indexOf(id.replace(/^pvp_/, ''));
  return i === -1 ? PLAYLIST_ORDER.length : i;
}

/** Modi, die v2 /operators akzeptiert (Wert → Anzeigename). */
export const OPERATOR_MODES: Array<{ value: string; label: string }> = [
  { value: 'ranked', label: 'Ranked' },
  { value: 'standard', label: 'Unranked' },
  { value: 'quick-match', label: 'Quick Match' },
  { value: 'dual-front', label: 'Dual Front' },
  { value: 'siege-cup', label: 'Siege Cup' },
  { value: 'all', label: 'Alle Playlists' },
];

export const OPERATOR_MODE_VALUES = OPERATOR_MODES.map((m) => m.value);

/** Erste Season, für die v2 /operators Daten hat (Y8S1). */
export const FIRST_OPERATOR_SEASON = 29;

/** Season-Nummer → Code, z. B. 43 → "Y11S3" (4 Seasons pro Jahr, Y1S1 = 1). */
export function seasonCode(n: number): string {
  return `Y${Math.ceil(n / 4)}S${((n - 1) % 4) + 1}`;
}

/** Season-Code → Nummer, z. B. "Y11S3" → 43; ungültig → null. */
export function seasonNumber(code: string): number | null {
  const m = /^Y(\d+)S([1-4])$/i.exec(code.trim());
  if (!m) return null;
  return (Number(m[1]) - 1) * 4 + Number(m[2]);
}

/** Gültiger seasonYear-Filter für die API: "all" oder Y8S1 … */
export function isValidSeasonFilter(v: string): boolean {
  if (v === 'all') return true;
  const n = seasonNumber(v);
  return n != null && n >= FIRST_OPERATOR_SEASON;
}
