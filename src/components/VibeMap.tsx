"use client";

import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { PublicVibe } from "@/lib/vibes";
import { CATEGORY_COLORS } from "@/lib/vibes";

const MAP_STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const WORKER_URL = "/maplibre-gl-worker.mjs";

maplibregl.setWorkerUrl(WORKER_URL);

interface Props {
  vibes: PublicVibe[];
  userLocation: { lat: number; lng: number } | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

export default function VibeMap({ vibes, userLocation, selectedId, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef(new Map<string, maplibregl.Marker>());
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const onSelectRef = useRef(onSelect);
  const selectedIdRef = useRef(selectedId);
  useEffect(() => {
    onSelectRef.current = onSelect;
    selectedIdRef.current = selectedId;
  });

  // init map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: [0, 20],
      zoom: 2,
      attributionControl: { compact: true },
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

    map.on("click", () => onSelectRef.current(null));
    map.on("load", () => {
      mapRef.current = map;
    });

    const markers = markersRef.current;

    return () => {
      markers.forEach((m) => m.remove());
      markers.clear();
      userMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // center on user when location first arrives
  useEffect(() => {
    if (!userLocation || !mapRef.current) return;
    mapRef.current.flyTo({
      center: [userLocation.lng, userLocation.lat],
      zoom: 13,
      duration: 1200,
    });
  }, [userLocation]);

  // sync vibe markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const seen = new Set<string>();

    for (const vibe of vibes) {
      seen.add(vibe.id);
      const color = CATEGORY_COLORS[vibe.category];
      const el = document.createElement("div");
      el.className = "vibe-pin" + (vibe.id === selectedIdRef.current ? " selected" : "");
      el.style.background = color;
      el.style.color = color;
      const pulse = document.createElement("span");
      pulse.className = "pin-pulse";
      el.appendChild(pulse);
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        onSelectRef.current(vibe.id);
      });

      const existing = markersRef.current.get(vibe.id);
      if (existing) {
        existing.setLngLat([vibe.lng, vibe.lat]);
        existing.getElement().className = el.className;
        existing.getElement().style.background = color;
      } else {
        const marker = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([vibe.lng, vibe.lat])
          .addTo(map);
        markersRef.current.set(vibe.id, marker);
      }
    }

    for (const [id, marker] of markersRef.current) {
      if (!seen.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    }
  }, [vibes]);

  // update selected styling without rebuilding markers
  useEffect(() => {
    for (const [id, marker] of markersRef.current) {
      marker.getElement().classList.toggle("selected", id === selectedId);
    }
  }, [selectedId, vibes]);

  // you-are-here marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation) return;

    if (userMarkerRef.current) {
      userMarkerRef.current.setLngLat([userLocation.lng, userLocation.lat]);
      return;
    }

    const el = document.createElement("div");
    el.className = "you-pin";
    userMarkerRef.current = new maplibregl.Marker({ element: el, anchor: "center" })
      .setLngLat([userLocation.lng, userLocation.lat])
      .addTo(map);
  }, [userLocation]);

  return <div ref={containerRef} className="h-full w-full" />;
}
