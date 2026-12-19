export const VIBE_CATEGORIES = [
  { id: "coffee", label: "Coffee" },
  { id: "food", label: "Food" },
  { id: "hang", label: "Hang out" },
  { id: "work", label: "Working" },
  { id: "night", label: "Night out" },
  { id: "outdoors", label: "Outdoors" },
  { id: "other", label: "Other" },
] as const;

export type VibeCategory = (typeof VIBE_CATEGORIES)[number]["id"];

export const CATEGORY_COLORS: Record<VibeCategory, string> = {
  coffee: "#f59e0b",
  food: "#f97316",
  hang: "#38bdf8",
  work: "#a78bfa",
  night: "#e879f9",
  outdoors: "#4ade80",
  other: "#9ca3af",
};

export const VIBE_TTL_MS = 6 * 60 * 60 * 1000; // vibes live for 6 hours
export const MAX_MESSAGE_LEN = 140;
export const MAX_VIBES_PER_HOUR = 12;
export const MAX_MESSAGES_PER_HOUR = 60;
export const MAX_CHAT_LEN = 280;
export const MAX_REPORTS_PER_HOUR = 30;
export const REPORT_HIDE_THRESHOLD = 3;

export const REPORT_REASONS = [
  { id: "spam", label: "Spam" },
  { id: "harassment", label: "Harassment" },
  { id: "inappropriate", label: "Inappropriate" },
  { id: "other", label: "Other" },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["id"];

export function isReportReason(v: string): v is ReportReason {
  return REPORT_REASONS.some((r) => r.id === v);
}

export function timeAgo(ageMin: number): string {
  if (ageMin < 1) return "just now";
  if (ageMin < 60) return `${ageMin}m ago`;
  const h = Math.floor(ageMin / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function isCategory(v: string): v is VibeCategory {
  return VIBE_CATEGORIES.some((c) => c.id === v);
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export interface PublicVibe {
  id: string;
  message: string;
  category: VibeCategory;
  lat: number;
  lng: number;
  displayName: string | null;
  waves: number;
  waved: boolean;
  ageMin: number;
  distanceKm: number;
  mine: boolean;
}

export interface PublicMessage {
  id: string;
  body: string;
  displayName: string | null;
  ageMin: number;
  mine: boolean;
}

// Round coords to ~110m precision so exact locations aren't exposed
export function toPublicVibe(
  row: {
    id: string;
    message: string;
    category: string;
    lat: number;
    lng: number;
    display_name: string | null;
    waves: number;
    created_at: number;
    session_id: string | null;
  },
  viewerLat: number,
  viewerLng: number,
  viewerSession: string | null,
  waveCount: number,
  waved: boolean
): PublicVibe {
  return {
    id: row.id,
    message: row.message,
    category: isCategory(row.category) ? row.category : "other",
    lat: Math.round(row.lat * 1000) / 1000,
    lng: Math.round(row.lng * 1000) / 1000,
    displayName: row.display_name,
    waves: waveCount,
    waved,
    ageMin: Math.max(0, Math.round((Date.now() - row.created_at) / 60000)),
    distanceKm: Math.round(distanceKm(viewerLat, viewerLng, row.lat, row.lng) * 10) / 10,
    mine: viewerSession !== null && row.session_id === viewerSession,
  };
}
