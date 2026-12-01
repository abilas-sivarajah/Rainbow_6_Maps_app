import { NextResponse } from 'next/server';

import { TRACKER_ENABLED } from '@/lib/features';
import { getGameStatus, hasR6DataKey, type GameStatus } from '@/lib/r6data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Spielerzahlen/Serverstatus/Twitch sind Momentaufnahmen — 10 Minuten Cache
// reichen und schonen das R6Data-Kontingent (3 API-Aufrufe pro Auffrischung).
const CACHE_HEADER = 's-maxage=600, stale-while-revalidate=1200';

const DEMO_SERVICES = ['Game Services: Online', 'Online Features: Online'];

const DEMO_STATUS: GameStatus = {
  playersOnline: 127739,
  monthlyActive: 15300000,
  steamConcurrent: 72000,
  totalRegistered: 100000000,
  platforms: { pc: 6817500, playstation: 5302500, xbox: 3030000 },
  lastUpdated: '2026-07-13T12:00:00.000Z',
  services: [
    { name: 'PC', status: 'Online', details: DEMO_SERVICES },
    { name: 'PlayStation', status: 'Online', details: DEMO_SERVICES },
    { name: 'Xbox', status: 'Online', details: DEMO_SERVICES },
  ],
  twitch: { viewers: 4868, peakViewers: 33505, liveChannels: 2100, followers: 19300000, categoryRank: 16 },
};

export async function GET() {
  if (!TRACKER_ENABLED) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  }

  if (process.env.R6_DEMO === '1') {
    return NextResponse.json(DEMO_STATUS, {
      headers: { 'Cache-Control': CACHE_HEADER },
    });
  }

  if (!hasR6DataKey()) {
    return NextResponse.json(
      { error: 'Status benötigt einen R6Data-API-Key.' },
      { status: 503 },
    );
  }

  try {
    const status = await getGameStatus();
    return NextResponse.json(status, {
      headers: { 'Cache-Control': CACHE_HEADER },
    });
  } catch (err) {
    console.error('[r6-tracker] gamestatus failed:', err);
    return NextResponse.json(
      { error: 'Status konnte nicht geladen werden.' },
      { status: 502 },
    );
  }
}
