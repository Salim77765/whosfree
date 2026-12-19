import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getVibe, deleteVibe } from "@/lib/db";

const SESSION_COOKIE = "wf_session";

export async function DELETE(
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
  const sessionId = store.get(SESSION_COOKIE)?.value;
  if (!sessionId || vibe.session_id !== sessionId) {
    return NextResponse.json({ error: "Not your vibe" }, { status: 403 });
  }

  deleteVibe(id);
  return NextResponse.json({ ok: true });
}
