import { NextResponse } from "next/server";
import { getVibeWaveLocations, getVibe } from "@/lib/db";

// Lists waver locations (rounded to ~110m) so viewers can request routes.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const vibe = getVibe(id);
  if (!vibe) {
    return NextResponse.json({ error: "Vibe not found" }, { status: 404 });
  }

  const wavers = getVibeWaveLocations(id)
    .map((w) => ({
      lat: Math.round(w.lat * 1000) / 1000,
      lng: Math.round(w.lng * 1000) / 1000,
      ageMin: Math.max(0, Math.round((Date.now() - w.created_at) / 60000)),
    }));

  return NextResponse.json({ wavers });
}
