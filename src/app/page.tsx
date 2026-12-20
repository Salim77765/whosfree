"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import VibeMap, { type RouteLine } from "@/components/VibeMap";
import AgeGate from "@/components/AgeGate";
import VibeThread from "@/components/VibeThread";
import {
  VIBE_CATEGORIES,
  CATEGORY_COLORS,
  REPORT_REASONS,
  distanceKm,
  timeAgo,
  type PublicVibe,
  type ReportReason,
  type VibeCategory,
} from "@/lib/vibes";

const POLL_MS = 20000;
const MAX_MESSAGE_LEN = 140;

type LocState = "pending" | "ok" | "denied";

function distanceLabel(km: number): string {
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} m`;
  return `${km.toFixed(1)} km`;
}

function durationLabel(seconds: number): string {
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h}h ${min % 60}m`;
}

interface Waver {
  lat: number;
  lng: number;
  ageMin: number;
}

export default function Home() {
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locState, setLocState] = useState<LocState>("pending");
  const [vibes, setVibes] = useState<PublicVibe[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [blockArmed, setBlockArmed] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  const [ageOk, setAgeOk] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [wavers, setWavers] = useState<Waver[]>([]);
  const [userRoute, setUserRoute] = useState<{ coordinates: [number, number][]; distanceM: number | null; durationS: number | null } | null>(null);
  const [waverRoutes, setWaverRoutes] = useState<RouteLine[]>([]);
  const [waverMeta, setWaverMeta] = useState<({ distanceM: number | null; durationS: number | null } | null)[]>([]);
  const [wavedRoutes, setWavedRoutes] = useState<RouteLine[]>([]);
  const waveCountsRef = useRef<Map<string, number>>(new Map());
  const vibesLoadedRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const locate = useCallback(() => {
    navigator.geolocation?.getCurrentPosition(
      (pos) => {
        setLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocState("ok");
      },
      () => setLocState("denied"),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }, []);

  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocState("denied");
      return;
    }
    setLocState("pending");
    locate();
  }, [locate]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (localStorage.getItem("wf_age_ok") === "1") setAgeOk(true);
      fetch("/api/me")
        .then((r) => r.json())
        .then((d) => setDisplayName(d.displayName ?? null))
        .catch(() => {});
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // only ask for location after age verification
  useEffect(() => {
    if (!ageOk) return;
    const t = setTimeout(() => {
      if (!navigator.geolocation) {
        setLocState("denied");
      } else {
        locate();
      }
    }, 0);
    return () => clearTimeout(t);
  }, [ageOk, locate]);

  const fetchVibes = useCallback(async () => {
    if (!loc) return;
    try {
      const res = await fetch(`/api/vibes?lat=${loc.lat}&lng=${loc.lng}&radius=50`);
      if (!res.ok) return;
      const data = await res.json();
      const fresh: PublicVibe[] = data.vibes;

      // notify when someone waves one of my vibes
      const prev = waveCountsRef.current;
      let newWaves = 0;
      for (const v of fresh) {
        const old = prev.get(v.id) ?? 0;
        if (vibesLoadedRef.current && v.mine && v.waves > old) {
          newWaves += v.waves - old;
        }
        prev.set(v.id, v.waves);
      }
      for (const id of [...prev.keys()]) {
        if (!fresh.some((v) => v.id === id)) prev.delete(id);
      }
      vibesLoadedRef.current = true;

      setVibes(fresh);
      if (newWaves > 0) {
        showToast(
          `${newWaves} new wave${newWaves === 1 ? "" : "s"} on your vibe${newWaves === 1 ? "" : "s"}`
        );
      }
    } catch {
      // keep stale vibes on network error
    }
  }, [loc, showToast]);

  useEffect(() => {
    const first = setTimeout(fetchVibes, 0);
    const t = setInterval(fetchVibes, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [fetchVibes]);

  const selected = vibes.find((v) => v.id === selectedId) ?? null;

  // load waver locations when a vibe is selected
  useEffect(() => {
    setWavers([]);
    setWaverRoutes([]);
    setWaverMeta([]);
    setUserRoute(null);
    if (!selectedId) return;
    let cancelled = false;
    fetch(`/api/vibes/${selectedId}/waves`)
      .then((r) => (r.ok ? r.json() : { wavers: [] }))
      .then((d) => {
        if (!cancelled) setWavers(d.wavers ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedId, selected?.waves]);

  const fetchDirections = useCallback(
    async (
      fromLat: number,
      fromLng: number,
      toLat: number,
      toLng: number
    ): Promise<{ coordinates: [number, number][]; distanceM: number | null; durationS: number | null } | null> => {
      const res = await fetch(
        `/api/directions?fromLat=${fromLat}&fromLng=${fromLng}&toLat=${toLat}&toLng=${toLng}`
      );
      if (!res.ok) return null;
      return res.json();
    },
    []
  );

  // auto-draw route from my location to the selected vibe
  useEffect(() => {
    setUserRoute(null);
    if (!selected || !loc) return;
    let cancelled = false;
    fetchDirections(loc.lat, loc.lng, selected.lat, selected.lng)
      .then((d) => {
        if (!cancelled && d?.coordinates) {
          setUserRoute({
            coordinates: d.coordinates,
            distanceM: d.distanceM,
            durationS: d.durationS,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, loc?.lat, loc?.lng, selected?.lat, selected?.lng, fetchDirections]);

  // auto-draw routes from each waver to the vibe (max 5)
  useEffect(() => {
    setWaverRoutes([]);
    setWaverMeta([]);
    if (!selected || wavers.length === 0) return;
    const color = CATEGORY_COLORS[selected.category];
    let cancelled = false;
    const top = wavers.slice(0, 5);
    Promise.allSettled(
      top.map((w) => fetchDirections(w.lat, w.lng, selected.lat, selected.lng))
    ).then((results) => {
      if (cancelled) return;
      const lines: RouteLine[] = [];
      const metas: ({ distanceM: number | null; durationS: number | null } | null)[] = [];
      results.forEach((r, i) => {
        const d = r.status === "fulfilled" ? r.value : null;
        // skip duplicate line when the waver is at the viewer's location —
        // the viewer's own purple route already covers it
        const w = top[i];
        const nearViewer =
          loc != null && distanceKm(w.lat, w.lng, loc.lat, loc.lng) < 0.15;
        if (d?.coordinates && !nearViewer) {
          lines.push({ coordinates: d.coordinates, color });
        }
        metas.push(
          d ? { distanceM: d.distanceM ?? null, durationS: d.durationS ?? null } : null
        );
      });
      setWaverRoutes(lines);
      setWaverMeta(metas);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, wavers, selected?.lat, selected?.lng, selected?.category, loc?.lat, loc?.lng, fetchDirections]);

  // persistent routes for every vibe I've waved (max 8), purple like my route
  const wavedKey = vibes
    .filter((v) => v.waved)
    .map((v) => v.id)
    .sort()
    .join(",");
  useEffect(() => {
    if (!loc) {
      setWavedRoutes([]);
      return;
    }
    const targets = vibes.filter((v) => v.waved && v.id !== selectedId).slice(0, 8);
    let cancelled = false;
    Promise.allSettled(
      targets.map((v) => fetchDirections(loc.lat, loc.lng, v.lat, v.lng))
    ).then((results) => {
      if (cancelled) return;
      const lines: RouteLine[] = [];
      for (const r of results) {
        const d = r.status === "fulfilled" ? r.value : null;
        if (d?.coordinates) {
          lines.push({ coordinates: d.coordinates, color: "#7c3aed" });
        }
      }
      setWavedRoutes(lines);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wavedKey, loc?.lat, loc?.lng, selectedId, fetchDirections]);

  // waver lines first, viewer's purple route last so it renders on top
  const allRoutes: RouteLine[] = [
    ...wavedRoutes,
    ...waverRoutes,
    ...(userRoute ? [{ coordinates: userRoute.coordinates, color: "#7c3aed" }] : []),
  ];

  const sendReport = async (vibe: PublicVibe, reason: ReportReason) => {
    try {
      const res = await fetch(`/api/vibes/${vibe.id}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error ?? "Couldn't report — try again");
        return;
      }
      showToast(
        data.hidden
          ? "Reported — this vibe is now hidden"
          : "Report sent — thanks for keeping it safe"
      );
      setReporting(null);
      if (data.hidden) fetchVibes();
    } catch {
      showToast("Couldn't report — try again");
    }
  };

  const blockUser = async (vibe: PublicVibe) => {
    if (!blockArmed) {
      setBlockArmed(true);
      setTimeout(() => setBlockArmed(false), 3000);
      return;
    }
    try {
      const res = await fetch(`/api/vibes/${vibe.id}/block`, { method: "POST" });
      if (res.ok) {
        showToast("Blocked — their vibes are hidden from you");
        setSelectedId(null);
        setBlockArmed(false);
        fetchVibes();
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.error ?? "Couldn't block — try again");
      }
    } catch {
      showToast("Couldn't block — try again");
    }
  };

  const removeVibe = async (vibe: PublicVibe) => {
    if (!deleteArmed) {
      setDeleteArmed(true);
      setTimeout(() => setDeleteArmed(false), 3000);
      return;
    }
    try {
      const res = await fetch(`/api/vibes/${vibe.id}`, { method: "DELETE" });
      if (res.ok) {
        setVibes((vs) => vs.filter((v) => v.id !== vibe.id));
        setSelectedId(null);
        setDeleteArmed(false);
        showToast("Vibe deleted");
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.error ?? "Couldn't delete — try again");
      }
    } catch {
      showToast("Couldn't delete — try again");
    }
  };

  const wave = async (vibe: PublicVibe) => {
    if (vibe.waved) return;
    try {
      const res = await fetch(`/api/vibes/${vibe.id}/wave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          loc ? { lat: loc.lat, lng: loc.lng } : {}
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setVibes((vs) =>
          vs.map((v) =>
            v.id === vibe.id
              ? { ...v, waves: data.waves ?? v.waves + 1, waved: true }
              : v
          )
        );
      } else {
        showToast(data.error ?? "Couldn't send wave — try again");
      }
    } catch {
      showToast("Couldn't send wave — try again");
    }
  };

  return (
    <div className="relative h-full w-full">
      <VibeMap
        vibes={vibes}
        userLocation={loc}
        selectedId={selectedId}
        routes={allRoutes}
        onSelect={(id) => {
          setSelectedId(id);
          setDeleteArmed(false);
          setBlockArmed(false);
          setReporting(null);
        }}
      />

      {/* header */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="glass pointer-events-auto rounded-2xl px-4 py-2.5">
          <h1 className="text-sm font-semibold tracking-tight">who&apos;s free</h1>
          <p className="text-[11px] text-white/50">
            {locState === "ok" ? `${vibes.length} vibe${vibes.length === 1 ? "" : "s"} nearby` : "finding you…"}
          </p>
        </div>
        <button
          onClick={requestLocation}
          className="glass pointer-events-auto rounded-full px-4 py-2.5 text-xs font-medium text-white/80 transition hover:bg-white/10"
        >
          Recenter
        </button>
      </header>

      {/* location denied */}
      {locState === "denied" && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50 p-6">
          <div className="glass w-full max-w-xs rounded-3xl p-6 text-center">
            <h2 className="text-base font-semibold">Location needed</h2>
            <p className="mt-2 text-sm text-white/60">
              This app shows vibes near you. Enable location access in your browser
              settings, then try again.
            </p>
            <button
              onClick={requestLocation}
              className="mt-5 w-full rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-white/90"
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {/* empty state */}
      {locState === "ok" && vibes.length === 0 && !selected && !composeOpen && (
        <div className="pointer-events-none absolute inset-x-0 bottom-24 z-10 flex justify-center">
          <div className="glass rounded-full px-4 py-2 text-xs text-white/60">
            No vibes nearby yet — be the first
          </div>
        </div>
      )}

      {/* selected vibe card */}
      {selected && (
        <div className="absolute inset-x-0 bottom-0 z-20 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="glass mx-auto w-full max-w-md rounded-3xl p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: CATEGORY_COLORS[selected.category] }}
                  />
                  <span className="text-[11px] font-medium uppercase tracking-wider text-white/50">
                    {VIBE_CATEGORIES.find((c) => c.id === selected.category)?.label}
                  </span>
                </div>
                <p className="mt-2 text-base font-medium leading-snug">{selected.message}</p>
                <p className="mt-2 text-xs text-white/50">
                  {selected.displayName ?? "anonymous"} · {distanceLabel(selected.distanceKm)} ·{" "}
                  {timeAgo(selected.ageMin)}
                </p>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                className="shrink-0 rounded-full p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white"
                aria-label="Close"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <div className="mt-4 flex items-center gap-3">
              {selected.mine && (
                <button
                  onClick={() => removeVibe(selected)}
                  className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                    deleteArmed
                      ? "bg-red-500/20 text-red-300"
                      : "bg-white/5 text-white/50 hover:bg-red-500/10 hover:text-red-300"
                  }`}
                >
                  {deleteArmed ? "Sure?" : "Delete"}
                </button>
              )}
              <button
                onClick={() => wave(selected)}
                disabled={selected.waved}
                className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                  selected.waved
                    ? "bg-emerald-400/20 text-emerald-300"
                    : "bg-white/10 hover:bg-white/20"
                }`}
              >
                {selected.waved ? "Waved" : `Wave${selected.waves > 0 ? ` · ${selected.waves}` : ""}`}
              </button>
              <button
                onClick={() => setComposeOpen(true)}
                className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-black transition hover:bg-white/90"
              >
                Post a vibe
              </button>
            </div>

            {/* waver routes — always visible on the map */}
            {wavers.length > 0 && (
              <div className="mt-4 border-t border-white/5 pt-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-white/40">
                  {wavers.length} wave{wavers.length === 1 ? "" : "s"} — routes shown
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {wavers.slice(0, 5).map((w, i) => {
                    const km = distanceKm(w.lat, w.lng, selected.lat, selected.lng);
                    const meta = waverMeta[i];
                    return (
                      <span
                        key={i}
                        className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white/70"
                      >
                        #{i + 1} · {distanceLabel(km)}
                        {meta?.durationS != null && ` · ${durationLabel(meta.durationS)}`}
                      </span>
                    );
                  })}
                  {wavers.length > 5 && (
                    <span className="rounded-full bg-white/5 px-3 py-1.5 text-xs text-white/40">
                      +{wavers.length - 5} more
                    </span>
                  )}
                </div>
              </div>
            )}

            {userRoute && userRoute.distanceM != null && (
              <p className="mt-2 text-[11px] text-white/40">
                Your route: {distanceLabel(userRoute.distanceM / 1000)}
                {userRoute.durationS != null && ` · ${durationLabel(userRoute.durationS)}`}
              </p>
            )}

            <VibeThread vibeId={selected.id} showToast={showToast} />

            {!selected.mine && (
              <div className="mt-3 border-t border-white/5 pt-3">
                {reporting === selected.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-white/40">Report for:</span>
                    {REPORT_REASONS.map((r) => (
                      <button
                        key={r.id}
                        onClick={() => sendReport(selected, r.id)}
                        className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-white/70 transition hover:bg-white/20"
                      >
                        {r.label}
                      </button>
                    ))}
                    <button
                      onClick={() => setReporting(null)}
                      className="text-[11px] text-white/40 hover:text-white/70"
                    >
                      cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex justify-end gap-4">
                    <button
                      onClick={() => setReporting(selected.id)}
                      className="text-[11px] text-white/40 transition hover:text-white/70"
                    >
                      Report
                    </button>
                    <button
                      onClick={() => blockUser(selected)}
                      className={`text-[11px] transition ${
                        blockArmed ? "font-medium text-red-300" : "text-white/40 hover:text-red-300"
                      }`}
                    >
                      {blockArmed ? "Block?" : "Block"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* compose button */}
      {!composeOpen && !selected && (
        <button
          onClick={() => setComposeOpen(true)}
          className="glass absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-full px-6 py-3 text-sm font-semibold shadow-lg transition hover:bg-white/15"
          style={{ bottom: "max(1.5rem, calc(env(safe-area-inset-bottom) + 1rem))" }}
        >
          + Drop a vibe
        </button>
      )}

      {/* compose sheet */}
      {composeOpen && (
        <ComposeSheet
          loc={loc}
          displayName={displayName}
          onClose={() => setComposeOpen(false)}
          onPosted={() => {
            setComposeOpen(false);
            showToast("Vibe posted — others nearby can see it");
            fetchVibes();
          }}
          onNameChange={setDisplayName}
          showToast={showToast}
        />
      )}

      {/* age gate */}
      {!ageOk && <AgeGate onVerified={() => setAgeOk(true)} />}

      {/* toast */}
      {toast && (
        <div className="glass absolute left-1/2 top-20 z-30 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium">
          {toast}
        </div>
      )}
    </div>
  );
}

function ComposeSheet({
  loc,
  displayName,
  onClose,
  onPosted,
  onNameChange,
  showToast,
}: {
  loc: { lat: number; lng: number } | null;
  displayName: string | null;
  onClose: () => void;
  onPosted: () => void;
  onNameChange: (n: string | null) => void;
  showToast: (m: string) => void;
}) {
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState<VibeCategory>("hang");
  const [name, setName] = useState(displayName ?? "");
  const [posting, setPosting] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const post = async () => {
    if (!loc || posting) return;
    setPosting(true);
    try {
      const res = await fetch("/api/vibes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: message.trim(),
          category,
          lat: loc.lat,
          lng: loc.lng,
          name: name.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error ?? "Couldn't post — try again");
        return;
      }
      if (name.trim()) onNameChange(name.trim());
      onPosted();
    } catch {
      showToast("Network error — try again");
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="absolute inset-0 z-20 flex items-end justify-center bg-black/50">
      <div className="glass w-full max-w-md rounded-t-3xl border-b-0 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
        <textarea
          ref={inputRef}
          value={message}
          onChange={(e) => setMessage(e.target.value.slice(0, MAX_MESSAGE_LEN))}
          placeholder="What are you up to? e.g. grabbing coffee, anyone want in?"
          rows={2}
          className="w-full resize-none bg-transparent text-base font-medium outline-none placeholder:text-white/30"
        />
        <p className="mt-1 text-right text-[11px] text-white/30">
          {message.length}/{MAX_MESSAGE_LEN}
        </p>

        <div className="mt-2 flex flex-wrap gap-2">
          {VIBE_CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                category === c.id ? "bg-white text-black" : "bg-white/10 text-white/70 hover:bg-white/15"
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: CATEGORY_COLORS[c.id] }}
              />
              {c.label}
            </button>
          ))}
        </div>

        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Display name (optional)"
          maxLength={30}
          className="mt-3 w-full rounded-xl bg-white/5 px-3 py-2 text-sm outline-none placeholder:text-white/30 focus:bg-white/10"
        />

        <div className="mt-4 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 rounded-full bg-white/10 py-2.5 text-sm font-medium transition hover:bg-white/15"
          >
            Cancel
          </button>
          <button
            onClick={post}
            disabled={!message.trim() || posting || !loc}
            className="flex-1 rounded-full bg-white py-2.5 text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-40"
          >
            {posting ? "Posting…" : "Post vibe"}
          </button>
        </div>
      </div>
    </div>
  );
}
