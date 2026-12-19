import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import { getVibe, addBlock } from "@/lib/db";

const SESSION_COOKIE = "wf_session";

export async function POST(
  _req: Request,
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

  if (!vibe.session_id) {
    return NextResponse.json({ error: "Can't block this vibe" }, { status: 400 });
  }
  if (vibe.session_id === sessionId) {
    return NextResponse.json({ error: "Can't block yourself" }, { status: 400 });
  }

  addBlock(sessionId, vibe.session_id);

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
