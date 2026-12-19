import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import { getVibe, addWave, countWaves } from "@/lib/db";

const SESSION_COOKIE = "wf_session";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const vibe = getVibe(id);
  if (!vibe) {
    return NextResponse.json({ error: "Vibe not found" }, { status: 404 });
  }

  const store = await cookies();
  if (store.get("wf_age")?.value !== "1") {
    return NextResponse.json({ error: "Age verification required" }, { status: 403 });
  }
  let sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const isNewSession = !sessionId;
  if (!sessionId) {
    sessionId = randomUUID();
  }

  // optional waver location — used to draw routes to the vibe
  let lat: number | undefined;
  let lng: number | undefined;
  try {
    const body = (await req.json()) as { lat?: number; lng?: number };
    const la = Number(body.lat);
    const ln = Number(body.lng);
    if (Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180) {
      lat = la;
      lng = ln;
    }
  } catch {
    // no body — wave without location
  }

  const added = addWave(id, sessionId, lat, lng);
  const waves = countWaves(id);

  const res = NextResponse.json({ ok: true, waves, alreadyWaved: !added });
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
