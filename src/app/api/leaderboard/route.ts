import { NextResponse } from 'next/server';

import { TRACKER_ENABLED } from '@/lib/features';
import {
  getLeaderboard,
  hasR6DataKey,
  type LeaderboardEntry,
  type LeaderboardPlatform,
  type LegendsRegion,
} from '@/lib/r6data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Die Bestenliste ändert sich nicht sekündlich — 10 Minuten Edge-Cache schonen
// das R6Data-Kontingent, wenn mehrere Besucher die Seite öffnen.
const CACHE_HEADER = 's-maxage=600, stale-while-revalidate=1200';

const PLATFORMS: LeaderboardPlatform[] = ['pc', 'psn', 'xbl'];
const REGIONS: LegendsRegion[] = ['EUMENA', 'NCSA', 'APAC'];
const MAX_PAGE = 50; // API liefert Seite 1–50 (je 100 Einträge)

function demoLeaderboard(page: number): LeaderboardEntry[] {
  const names = [
    'Shaiiko.BDS', 'CTZN.G2', 'Solotov.W7M', 'Paluh.LOS', 'Benja.FAZE',
    'Doki.SQ', 'Kanto.M80', 'Nesk.W7M', 'Cryn.DZ', 'Jume.W7M',
    'Alem4o.BLEED', 'Volpz.FURIA', 'Spiff.SSG', 'Hyper.M80', 'Yoggah.NIP',
    'Kheyze.NIP', 'Jv92.W7M', 'HerdsZ.LOS', 'Lenda.NIP', 'Pino.G2',
  ];
  return names.map((id, i) => ({
    id,
    position: (page - 1) * names.length + i + 1,
    rankPoints: 5200 - (page - 1) * 400 - i * 18,
    kd: Math.round((2.1 - i * 0.04) * 100) / 100,
    matchesPlayed: 140 + ((i * 13) % 90),
  }));
}

export async function GET(request: Request) {
  if (!TRACKER_ENABLED) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  }

  const { searchParams } = new URL(request.url);
  const page = Math.min(MAX_PAGE, Math.max(1, Math.floor(Number(searchParams.get('page') ?? '1')) || 1));
  // "console" (alte Clients) → PlayStation; v2 kennt nur pc | psn | xbl.
  const rawPlatform = searchParams.get('platform') === 'console' ? 'psn' : searchParams.get('platform');
  const platform: LeaderboardPlatform = PLATFORMS.includes(rawPlatform as LeaderboardPlatform)
    ? (rawPlatform as LeaderboardPlatform)
    : 'pc';
  const rawRegion = (searchParams.get('region') ?? 'EUMENA').toUpperCase();
  const legendsRegion =
    searchParams.get('type') === 'legends'
      ? REGIONS.includes(rawRegion as LegendsRegion)
        ? (rawRegion as LegendsRegion)
        : 'EUMENA'
      : undefined;

  if (process.env.R6_DEMO === '1') {
    return NextResponse.json(demoLeaderboard(page), {
      headers: { 'Cache-Control': CACHE_HEADER },
    });
  }

  if (!hasR6DataKey()) {
    return NextResponse.json(
      { error: 'Leaderboard benötigt einen R6Data-API-Key.' },
      { status: 503 },
    );
  }

  try {
    const entries = await getLeaderboard(page, platform, legendsRegion);
    return NextResponse.json(entries, {
      headers: { 'Cache-Control': CACHE_HEADER },
    });
  } catch (err) {
    console.error('[r6-tracker] leaderboard failed:', err);
    return NextResponse.json(
      { error: 'Bestenliste konnte nicht geladen werden.' },
      { status: 502 },
    );
  }
}
