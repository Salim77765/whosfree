import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import {
  getVibe,
  insertReport,
  countReports,
  countRecentReports,
  hideVibe,
} from "@/lib/db";
import {
  isReportReason,
  MAX_REPORTS_PER_HOUR,
  REPORT_HIDE_THRESHOLD,
} from "@/lib/vibes";

const SESSION_COOKIE = "wf_session";

export async function POST(
  req: NextRequest,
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

  let body: { reason?: string } = {};
  try {
    body = await req.json();
  } catch {
    // reason is optional
  }
  const reason = body.reason && isReportReason(body.reason) ? body.reason : "other";

  let sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const isNewSession = !sessionId;
  if (!sessionId) {
    sessionId = randomUUID();
  }

  if (vibe.session_id && vibe.session_id === sessionId) {
    return NextResponse.json({ error: "Can't report your own vibe" }, { status: 400 });
  }

  const hourAgo = Date.now() - 60 * 60 * 1000;
  if (countRecentReports(sessionId, hourAgo) >= MAX_REPORTS_PER_HOUR) {
    return NextResponse.json({ error: "Too many reports" }, { status: 429 });
  }

  const added = insertReport(id, sessionId, reason);
  const reportCount = countReports(id);
  const hidden = reportCount >= REPORT_HIDE_THRESHOLD;
  if (hidden) hideVibe(id);

  const res = NextResponse.json({
    ok: true,
    alreadyReported: !added,
    reportCount,
    hidden,
  });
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
