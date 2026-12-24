"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { lastIndexAt } from "@/lib/brewing/replay";

type Picture = { url: string; time: number };
export type ReplayCamera = { id: string; name: string; pictures: Picture[]; times: number[] };

const PRELOAD_COUNT = 24;

/** The timelapse pictures of a batch, and of the batches it was split from. */
export function useReplayCameras(timelapses: { id: string; until: string | null }[] | undefined) {
  const [cameras, setCameras] = useState<ReplayCamera[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!timelapses?.length) return;
    let active = true;
    Promise.all(
      timelapses.map(async ({ id, until }) => {
        const response = await fetch(`/api/brewcam/timelapses/${encodeURIComponent(id)}`, { cache: "no-store" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        return (body.cameras as { id: string; name: string; pictures: { url: string; takenAt: string }[] }[]).map(
          (camera) => ({
            ...camera,
            pictures: camera.pictures
              .map((picture) => ({ url: picture.url, time: Date.parse(picture.takenAt) }))
              .filter((picture) => until === null || picture.time < Date.parse(until)),
          })
        );
      })
    )
      .then((lists) => {
        if (!active) return;
        const byId = new Map<string, ReplayCamera>();
        for (const camera of lists.flat()) {
          const pictures = [...(byId.get(camera.id)?.pictures ?? []), ...camera.pictures]
            .sort((left, right) => left.time - right.time);
          if (pictures.length) {
            byId.set(camera.id, { ...camera, pictures, times: pictures.map((picture) => picture.time) });
          }
        }
        setCameras([...byId.values()].sort((left, right) => right.pictures.length - left.pictures.length));
      })
      .catch((error) => {
        console.error("Could not load the timelapse for the replay", error);
        if (active) setFailed(true);
      });
    return () => { active = false; };
  }, [timelapses]);

  return { cameras, failed };
}

/** The newest picture at this time that has been loaded, so the replay does not flicker or wait. */
export function useReplayPicture(camera: ReplayCamera | undefined, time: number) {
  const loadedRef = useRef(new Map<string, boolean>());
  const [, setLoads] = useState(0);
  const index = useMemo(() => (camera ? lastIndexAt(camera.times, time) : -1), [camera, time]);

  useEffect(() => {
    if (!camera) return;
    const loaded = loadedRef.current;
    for (const { url } of camera.pictures.slice(Math.max(0, index), index + PRELOAD_COUNT)) {
      if (loaded.has(url)) continue;
      loaded.set(url, false);
      const image = new Image();
      image.onload = () => {
        loaded.set(url, true);
        setLoads((count) => count + 1);
      };
      image.src = url;
    }
  }, [camera, index]);

  if (!camera) return null;
  for (let shown = index; shown >= 0; shown -= 1) {
    if (loadedRef.current.get(camera.pictures[shown].url)) return camera.pictures[shown];
  }
  return null;
}
