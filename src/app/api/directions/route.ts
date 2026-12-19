import { NextRequest, NextResponse } from "next/server";

const FREEROUTE_URL = "https://api.maps.freeroute.org";
const PROFILES = new Set(["driving-car", "foot-walking", "cycling-regular"]);

// Proxy to FreeRoute directions so the API key stays server-side.
// Returns a simplified route: { coordinates: [[lng,lat],...], distanceM, durationS }
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const fromLat = Number(p.get("fromLat"));
  const fromLng = Number(p.get("fromLng"));
  const toLat = Number(p.get("toLat"));
  const toLng = Number(p.get("toLng"));
  const profileParam = p.get("profile") ?? "driving-car";
  const profile = PROFILES.has(profileParam) ? profileParam : "driving-car";

  const valid = [fromLat, fromLng, toLat, toLng].every(
    (n) => Number.isFinite(n) && Math.abs(n) <= 180
  );
  if (!valid || Math.abs(fromLat) > 90 || Math.abs(toLat) > 90) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }

  const apiKey = process.env.FREEROUTE_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "Routing not configured" }, { status: 503 });
  }

  try {
    const res = await fetch(`${FREEROUTE_URL}/v1/directions/${profile}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
      },
      body: JSON.stringify({
        coordinates: [
          [fromLng, fromLat],
          [toLng, toLat],
        ],
      }),
    });

    if (!res.ok) {
      const status = res.status === 429 ? 429 : 502;
      return NextResponse.json({ error: "Routing unavailable" }, { status });
    }

    const data = await res.json();
    const feature = data?.features?.[0];
    const coords = feature?.geometry?.coordinates;
    const summary = feature?.properties?.summary ?? {};
    if (!Array.isArray(coords) || coords.length === 0) {
      return NextResponse.json({ error: "No route found" }, { status: 404 });
    }

    return NextResponse.json({
      coordinates: coords,
      distanceM: summary.distance ?? null,
      durationS: summary.duration ?? null,
      profile,
    });
  } catch {
    return NextResponse.json({ error: "Routing unavailable" }, { status: 502 });
  }
}
