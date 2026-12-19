import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import {
  getActiveVibes,
  insertVibe,
  upsertSession,
  getSession,
  countRecentVibes,
  getWaveCounts,
  getWavedVibeIds,
  purgeExpiredVibes,
  getBlockedSessionIds,
} from "@/lib/db";
import {
  VIBE_TTL_MS,
  MAX_MESSAGE_LEN,
  MAX_VIBES_PER_HOUR,
  isCategory,
  toPublicVibe,
} from "@/lib/vibes";

const SESSION_COOKIE = "wf_session";
const DEFAULT_RADIUS_KM = 25;
const MAX_RADIUS_KM = 100;

async function getSessionId(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

export async function GET(req: NextRequest) {
  const lat = Number(req.nextUrl.searchParams.get("lat"));
  const lng = Number(req.nextUrl.searchParams.get("lng"));
  const radius = Math.min(
    Number(req.nextUrl.searchParams.get("radius")) || DEFAULT_RADIUS_KM,
    MAX_RADIUS_KM
  );

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: "lat and lng are required" }, { status: 400 });
  }

  const sessionId = await getSessionId();
  const cutoff = Date.now() - VIBE_TTL_MS;
  purgeExpiredVibes(cutoff);
  const rows = getActiveVibes(cutoff);
  const waveCounts = getWaveCounts(cutoff);
  const wavedIds = sessionId ? getWavedVibeIds(sessionId, cutoff) : new Set<string>();
  const blockedSessions = sessionId ? getBlockedSessionIds(sessionId) : new Set<string>();

  const vibes = rows
    .filter((row) => !row.session_id || !blockedSessions.has(row.session_id))
    .map((row) =>
      toPublicVibe(
        row,
        lat,
        lng,
        sessionId,
        waveCounts.get(row.id) ?? 0,
        wavedIds.has(row.id)
      )
    )
    .filter((v) => v.distanceKm <= radius)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  return NextResponse.json({ vibes });
}

export async function POST(req: NextRequest) {
  let body: { message?: string; category?: string; lat?: number; lng?: number; name?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const message = (body.message ?? "").trim();
  const category = body.category ?? "other";
  const lat = Number(body.lat);
  const lng = Number(body.lng);

  if (!message || message.length > MAX_MESSAGE_LEN) {
    return NextResponse.json(
      { error: `Message must be 1-${MAX_MESSAGE_LEN} characters` },
      { status: 400 }
    );
  }
  if (!isCategory(category)) {
    return NextResponse.json({ error: "Invalid category" }, { status: 400 });
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return NextResponse.json({ error: "Invalid location" }, { status: 400 });
  }

  const store = await cookies();
  if (store.get("wf_age")?.value !== "1") {
    return NextResponse.json({ error: "Age verification required" }, { status: 403 });
  }
  let sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  if (!sessionId) {
    sessionId = randomUUID();
  }

  const hourAgo = Date.now() - 60 * 60 * 1000;
  if (countRecentVibes(sessionId, hourAgo) >= MAX_VIBES_PER_HOUR) {
    return NextResponse.json(
      { error: `Slow down — max ${MAX_VIBES_PER_HOUR} vibes per hour` },
      { status: 429 }
    );
  }

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 30) : null;
  upsertSession(sessionId, name || null);

  const session = getSession(sessionId);
  const displayName = name || session?.display_name || null;

  insertVibe({
    id: randomUUID(),
    message,
    category,
    lat,
    lng,
    displayName,
    sessionId,
  });

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  return res;
}
