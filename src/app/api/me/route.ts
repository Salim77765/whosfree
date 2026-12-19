import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import { getSession, upsertSession } from "@/lib/db";

const SESSION_COOKIE = "wf_session";

export async function GET() {
  const store = await cookies();
  const id = store.get(SESSION_COOKIE)?.value ?? null;
  const session = id ? getSession(id) : undefined;
  return NextResponse.json({ sessionId: id, displayName: session?.display_name ?? null });
}

export async function POST(req: NextRequest) {
  let body: { name?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const store = await cookies();
  const sessionId = store.get(SESSION_COOKIE)?.value ?? randomUUID();
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 30) : "";
  upsertSession(sessionId, name || null);

  const res = NextResponse.json({ ok: true, displayName: name || null });
  res.cookies.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  return res;
}
