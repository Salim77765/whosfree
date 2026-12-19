import { NextRequest, NextResponse } from "next/server";

const ORS_URL = "https://api.heigit.org/openrouteservice/v2/directions";
const FREEROUTE_URL = "https://api.maps.freeroute.org/v1/directions";
const PROFILES = new Set(["driving-car", "foot-walking", "cycling-regular"]);

interface RouteResult {
  coordinates: [number, number][]; // [lng, lat]
  distanceM: number | null;
  durationS: number | null;
  provider: "ors" | "freeroute";
}

function haversineM(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

async function routeORS(
  profile: string,
  from: [number, number],
  to: [number, number],
  apiKey: string
): Promise<RouteResult | null> {
  const res = await fetch(`${ORS_URL}/${profile}/geojson`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ coordinates: [from, to] }),
  });
  if (!res.ok) return null;

  const data = await res.json();
  const feature = data?.features?.[0];
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length === 0) return null;

  // ORS geojson exposes totals in properties.summary, per-leg detail in segments
  const summary = feature?.properties?.summary ?? {};
  const segments = feature?.properties?.segments;
  let distanceM: number | null = summary.distance ?? null;
  let durationS: number | null = summary.duration ?? null;
  if ((distanceM == null || durationS == null) && Array.isArray(segments) && segments.length > 0) {
    if (distanceM == null) {
      distanceM = segments.reduce((s: number, seg: { distance?: number }) => s + (seg.distance ?? 0), 0);
    }
    if (durationS == null) {
      durationS = segments.reduce((s: number, seg: { duration?: number }) => s + (seg.duration ?? 0), 0);
    }
  }
  if (distanceM == null) {
    distanceM = coords.reduce(
      (s: number, c: [number, number], i: number) => (i === 0 ? 0 : s + haversineM(coords[i - 1], c)),
      0
    );
  }

  return { coordinates: coords, distanceM, durationS, provider: "ors" as const };
}

async function routeFreeRoute(
  profile: string,
  from: [number, number],
  to: [number, number],
  apiKey: string
): Promise<RouteResult | null> {
  const res = await fetch(`${FREEROUTE_URL}/${profile}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    body: JSON.stringify({ coordinates: [from, to] }),
  });
  if (!res.ok) return null;

  const data = await res.json();
  const feature = data?.features?.[0];
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length === 0) return null;

  const summary = feature?.properties?.summary ?? {};
  return {
    coordinates: coords,
    distanceM: summary.distance ?? null,
    durationS: summary.duration ?? null,
    provider: "freeroute" as const,
  };
}

// Proxy to routing providers so API keys stay server-side.
// Tries OpenRouteService first, falls back to FreeRoute.
// Returns { coordinates: [[lng,lat],...], distanceM, durationS, provider }
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const fromLat = Number(p.get("fromLat"));
  const fromLng = Number(p.get("fromLng"));
  const toLat = Number(p.get("toLat"));
  const toLng = Number(p.get("toLng"));
  const profileParam = p.get("profile") ?? "driving-car";
  const profile = PROFILES.has(profileParam) ? profileParam : "driving-car";

  const valid =
    [fromLat, fromLng, toLat, toLng].every((n) => Number.isFinite(n) && Math.abs(n) <= 180) &&
    Math.abs(fromLat) <= 90 &&
    Math.abs(toLat) <= 90;
  if (!valid) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }

  const orsKey = process.env.ORS_API_KEY;
  const freeRouteKey = process.env.FREEROUTE_API_KEY;
  if (!orsKey && !freeRouteKey) {
    return NextResponse.json({ error: "Routing not configured" }, { status: 503 });
  }

  const from: [number, number] = [fromLng, fromLat];
  const to: [number, number] = [toLng, toLat];

  if (orsKey) {
    try {
      const result = await routeORS(profile, from, to, orsKey);
      if (result) {
        return NextResponse.json({ ...result, profile });
      }
    } catch {
      // fall through to FreeRoute
    }
  }

  if (freeRouteKey) {
    try {
      const result = await routeFreeRoute(profile, from, to, freeRouteKey);
      if (result) {
        return NextResponse.json({ ...result, profile });
      }
    } catch {
      // no provider succeeded
    }
  }

  return NextResponse.json({ error: "No route found" }, { status: 404 });
}
