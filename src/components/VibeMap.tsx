"use client";

import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { PublicVibe } from "@/lib/vibes";
import { CATEGORY_COLORS } from "@/lib/vibes";

const MAP_STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const WORKER_URL = "/maplibre-gl-worker.mjs";

maplibregl.setWorkerUrl(WORKER_URL);

export interface RouteLine {
  coordinates: [number, number][]; // [lng, lat]
  color: string;
}

interface Props {
  vibes: PublicVibe[];
  userLocation: { lat: number; lng: number } | null;
  selectedId: string | null;
  routes?: RouteLine[] | null;
  onSelect: (id: string | null) => void;
}

export default function VibeMap({ vibes, userLocation, selectedId, routes, onSelect }: Props) {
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

  // draw/clear route lines
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const apply = () => {
      const m = mapRef.current;
      if (!m || !m.isStyleLoaded()) return;
      const features: GeoJSON.Feature<GeoJSON.LineString>[] = (routes ?? [])
        .filter((r) => r.coordinates.length > 1)
        .map((r) => ({
          type: "Feature",
          properties: { color: r.color },
          geometry: { type: "LineString", coordinates: r.coordinates },
        }));
      const data: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
        type: "FeatureCollection",
        features,
      };
      const existing = m.getSource("routes") as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(data);
        return;
      }
      if (features.length === 0) return;
      m.addSource("routes", { type: "geojson", data });
      m.addLayer({
        id: "routes-casing",
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#0b0d10",
          "line-width": 7,
          "line-opacity": 0.6,
        },
      });
      m.addLayer({
        id: "routes-line",
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": 4,
          "line-opacity": 0.9,
        },
      });
    };

    if (map.isStyleLoaded()) {
      apply();
    } else {
      map.once("load", apply);
      map.once("styledata", apply);
    }
  }, [routes]);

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
