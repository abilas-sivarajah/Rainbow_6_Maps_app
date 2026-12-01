import { NextResponse } from 'next/server';

import { getDemoOperatorStats } from '@/lib/demo';
import { TRACKER_ENABLED } from '@/lib/features';
import { OPERATOR_MODE_VALUES, isValidSeasonFilter } from '@/lib/playlists';
import { getOperatorStats, hasR6DataKey, isRateLimit } from '@/lib/r6data';
import type { Platform } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_PLATFORMS: Platform[] = ['uplay', 'psn', 'xbl'];

// Operator-Tabelle mit Season-/Playlist-Filter (tracker.gg-Stil). Wird nur bei
// Filterwechsel im Profil geladen = 1 R6Data-Aufruf. Kurzer Browser-Cache,
// damit Hin- und Herschalten zwischen Filtern nicht jedes Mal Kontingent kostet.
const CACHE_HEADER = 'private, max-age=120';

export async function GET(request: Request) {
  if (!TRACKER_ENABLED) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  }

  const { searchParams } = new URL(request.url);
  const username = searchParams.get('username')?.trim();
  const platform = (searchParams.get('platform') ?? 'uplay') as Platform;
  const season = searchParams.get('season')?.trim() ?? '';
  const mode = searchParams.get('mode')?.trim() || 'ranked';

  if (!username) {
    return NextResponse.json({ error: 'Bitte einen Nutzernamen angeben.' }, { status: 400 });
  }
  if (!VALID_PLATFORMS.includes(platform)) {
    return NextResponse.json({ error: `Ungültige Plattform: ${platform}` }, { status: 400 });
  }
  if (season && !isValidSeasonFilter(season)) {
    return NextResponse.json({ error: `Ungültige Season: ${season}` }, { status: 400 });
  }
  if (!OPERATOR_MODE_VALUES.includes(mode)) {
    return NextResponse.json({ error: `Ungültige Playlist: ${mode}` }, { status: 400 });
  }

  if (process.env.R6_DEMO === '1') {
    return NextResponse.json(getDemoOperatorStats(season, mode), {
      headers: { 'Cache-Control': CACHE_HEADER },
    });
  }

  if (!hasR6DataKey()) {
    return NextResponse.json(
      { error: 'Operator-Statistiken benötigen einen R6Data-API-Key.' },
      { status: 503 },
    );
  }

  try {
    const result = await getOperatorStats(platform, username, season, mode);
    if (!result) {
      return NextResponse.json(
        { error: 'Keine Operator-Daten für diese Auswahl gefunden.' },
        { status: 404 },
      );
    }
    return NextResponse.json(result, { headers: { 'Cache-Control': CACHE_HEADER } });
  } catch (err) {
    console.error('[r6-tracker] operator stats failed:', err);
    const message = err instanceof Error ? err.message : String(err);
    const overloaded = message.includes('HTTP 503');
    const limited = isRateLimit(message);
    return NextResponse.json(
      {
        error: limited
          ? 'Das stündliche Abruf-Limit der R6Data-API ist erreicht. Bitte später erneut versuchen.'
          : overloaded
            ? 'Der Stats-Dienst von R6Data/Arenyze ist gerade überlastet. Bitte gleich nochmal versuchen.'
            : 'Operator-Daten konnten nicht geladen werden.',
      },
      { status: limited ? 429 : overloaded ? 503 : 502 },
    );
  }
}
