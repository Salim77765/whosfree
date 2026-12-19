import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import {
  getVibe,
  getSession,
  getVibeMessages,
  getBlockedSessionIds,
  insertVibeMessage,
  countRecentMessages,
} from "@/lib/db";
import {
  VIBE_TTL_MS,
  MAX_CHAT_LEN,
  MAX_MESSAGES_PER_HOUR,
  type PublicMessage,
} from "@/lib/vibes";

const SESSION_COOKIE = "wf_session";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const vibe = getVibe(id);
  if (!vibe || vibe.hidden || Date.now() - vibe.created_at > VIBE_TTL_MS) {
    return NextResponse.json({ error: "Vibe not found" }, { status: 404 });
  }

  const store = await cookies();
  const sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const blocked = sessionId ? getBlockedSessionIds(sessionId) : new Set<string>();

  const afterParam = req.nextUrl.searchParams.get("after");
  const after = afterParam ? Number(afterParam) : undefined;
  const rows = getVibeMessages(id, Number.isFinite(after) ? after : undefined);

  const messages: PublicMessage[] = rows
    .filter((m) => !m.session_id || !blocked.has(m.session_id))
    .map((m) => ({
      id: m.id,
      body: m.body,
      displayName: m.display_name,
      ageMin: Math.max(0, Math.round((Date.now() - m.created_at) / 60000)),
      mine: sessionId !== null && m.session_id === sessionId,
    }));

  // `after` queries come back ASC; initial load comes back DESC — normalize to ASC
  if (after === undefined) messages.reverse();

  return NextResponse.json({ messages });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const vibe = getVibe(id);
  if (!vibe || vibe.hidden || Date.now() - vibe.created_at > VIBE_TTL_MS) {
    return NextResponse.json({ error: "Vibe not found" }, { status: 404 });
  }

  const store = await cookies();
  if (store.get("wf_age")?.value !== "1") {
    return NextResponse.json({ error: "Age verification required" }, { status: 403 });
  }

  let body: { body?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const text = (body.body ?? "").trim();
  if (!text || text.length > MAX_CHAT_LEN) {
    return NextResponse.json(
      { error: `Message must be 1-${MAX_CHAT_LEN} characters` },
      { status: 400 }
    );
  }

  let sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const isNewSession = !sessionId;
  if (!sessionId) {
    sessionId = randomUUID();
  }

  const hourAgo = Date.now() - 60 * 60 * 1000;
  if (countRecentMessages(sessionId, hourAgo) >= MAX_MESSAGES_PER_HOUR) {
    return NextResponse.json({ error: "Slow down — too many messages" }, { status: 429 });
  }

  const displayName = getSession(sessionId)?.display_name ?? null;
  insertVibeMessage({
    id: randomUUID(),
    vibeId: id,
    sessionId,
    displayName,
    body: text,
  });

  const res = NextResponse.json({ ok: true });
  if (isNewSession) {
    res.cookies.set(SESSION_COOKIE, sessionId, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });
  }
  return res;
}
