"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import PageLoading from "@/app/components/PageLoading";
import PublicMentionText from "@/app/components/PublicMentionText";
import { PauseIcon, PlayIcon } from "@/app/components/TimelapsePlayer";
import { Qty, UnitAwareText, useUnits } from "@/app/components/Units";
import { fermentationDay } from "@/lib/brewcam/pictures";
import { conditioningEntryLabels } from "@/lib/brewing/conditioningLabels";
import {
  buildPacing,
  buildReplay,
  indexAt,
  lastIndexAt,
  phaseAt,
  type ReplayData,
  type ReplayMoment,
} from "@/lib/brewing/replay";
import { REPLAY_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { formatSecondaryAdditions } from "@/lib/recipes/secondaryAdditions";
import ReplayGraph from "./ReplayGraph";
import { useReplayCameras, useReplayPicture } from "./useReplayPictures";

type Replay = {
  name: string | null;
  data: ReplayData;
  canViewGraph: boolean;
  isOwner: boolean;
  timelapses: { id: string; until: string | null }[];
};

const SPEEDS = [0.5, 1, 2];
const FRAME_MS = 1000 / 30;

const DOT_COLORS: Partial<Record<ReplayMoment["kind"], string>> = {
  gravity: "rgb(75, 192, 192)",
  fermenting: "rgb(75, 192, 192)",
  photo: "rgb(192, 132, 252)",
  note: "rgb(148, 163, 184)",
  dry_hop: "rgb(74, 222, 128)",
  cold_crash: "rgb(96, 165, 250)",
  cold_crash_done: "rgb(96, 165, 250)",
  tasting: "rgb(251, 146, 60)",
};
const MILESTONE_COLOR = "rgb(250, 204, 21)";

function useMomentTitle() {
  const { t } = useTranslation();
  return (moment: ReplayMoment) => {
    switch (moment.kind) {
      case "brew_day": return t("Batch started");
      case "fermenting": return t("Fermentation has started");
      case "gravity": return t("Gravity {gravity}").replace("{gravity}", moment.sg.toFixed(3));
      case "note": return t("Note");
      case "photo": return t("Photo");
      case "tasting": return t("Tasting");
      case "dry_hop": return t("Dry hopped");
      case "cold_crash": return t("Cold crash started");
      case "cold_crash_done": return t("Cold crash done");
      case "secondary": return t("Moved to secondary");
      case "conditioning": return t("Conditioning started");
      case "conditioning_entry": return t(conditioningEntryLabels[moment.type] ?? "Conditioning action");
      case "split": return t("Batch was split");
      case "split_from": return t("Split from the original batch");
      case "packaged": return t("Packaged and finished");
    }
  };
}

function useTemperatureText() {
  const { system } = useUnits();
  return (temperatureC: number) =>
    system === "imperial" ? `${((temperatureC * 9) / 5 + 32).toFixed(1)} °F` : `${temperatureC.toFixed(1)} °C`;
}

/** What happened, under the title of the moment. */
function MomentDetails({ moment, data }: { moment: ReplayMoment; data: ReplayData }) {
  const { t } = useTranslation();
  const temperatureText = useTemperatureText();
  const { batch } = data;
  const additions = moment.kind === "secondary" ? formatSecondaryAdditions(moment.additions) : "";
  return (
    <>
      {moment.kind === "brew_day" && (
        <p>
          {batch.volume_l !== null && <Qty kind="volume" value={batch.volume_l} />}
          {batch.volume_l !== null && batch.og !== null && " · "}
          {batch.og !== null && `${t("Original gravity")} ${batch.og.toFixed(3)}`}
        </p>
      )}
      {moment.kind === "fermenting" && (
        <p>{t("Gravity has dropped to {gravity}.").replace("{gravity}", moment.sg.toFixed(3))}</p>
      )}
      {(moment.kind === "gravity" || moment.kind === "cold_crash") && moment.temperatureC !== null && (
        <p>{temperatureText(moment.temperatureC)}</p>
      )}
      {moment.kind === "dry_hop" && (
        <ul>
          {moment.hops.map((hop, index) => (
            <li key={index}>
              {hop.name}
              {hop.amount !== null && <> · <Qty kind="g" value={hop.amount} /></>}
            </li>
          ))}
        </ul>
      )}
      {additions && <p className="whitespace-pre-wrap"><UnitAwareText text={additions} /></p>}
      {moment.kind === "packaged" && batch.packaged_volume_l !== null && (
        <p><Qty kind="volume" value={batch.packaged_volume_l} /></p>
      )}
      {"text" in moment && moment.text && (
        <p className="whitespace-pre-wrap break-words"><PublicMentionText text={moment.text} unitAware /></p>
      )}
    </>
  );
}

function Player({ batchId, replay }: { batchId: string; replay: Replay }) {
  const { t, language } = useTranslation();
  const { system } = useUnits();
  const title = useMomentTitle();
  const temperatureText = useTemperatureText();
  const imperial = system === "imperial";
  const { data } = replay;
  const { batch } = data;
  const locale = language === "nb" ? "nb-NO" : "en-GB";

  const story = useMemo(() => buildReplay(data), [data]);
  const pacing = useMemo(() => buildPacing(story), [story]);
  const [seconds, setSeconds] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [cameraId, setCameraId] = useState("");
  const listRef = useRef<HTMLOListElement>(null);

  const { cameras, failed: picturesFailed } = useReplayCameras(replay.timelapses);
  const camera = cameras.find(({ id }) => id === cameraId) ?? cameras[0];

  const time = pacing.timeAt(seconds);
  const index = indexAt(pacing.starts, seconds);
  const moment = story.moments[index];
  // The slider can round the last value.
  const atEnd = seconds >= pacing.duration - 0.01;

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      if (now - last >= FRAME_MS) {
        // A tab in the background gets no frames, and the replay goes on from where it was.
        const passed = Math.min(now - last, 250) / 1000;
        last = now;
        setSeconds((current) => Math.min(pacing.duration, current + passed * speed));
      }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [pacing.duration, playing, speed]);

  useEffect(() => {
    if (playing && atEnd) setPlaying(false);
  }, [atEnd, playing]);

  // Only the list scrolls, never the page.
  useEffect(() => {
    const list = listRef.current;
    const item = list?.children[index] as HTMLElement | undefined;
    if (!list || !item) return;
    list.scrollTo({ top: item.offsetTop - list.clientHeight / 2 + item.clientHeight / 2, behavior: "smooth" });
  }, [index]);

  const gravity = useMemo(() => {
    const points = data.readings.map((reading) => ({ time: Date.parse(reading.at), value: reading.sg }));
    // Many batches have the original gravity without a reading for it.
    return batch.og !== null && (!points.length || points[0].time > story.start + 12 * 60 * 60 * 1000)
      ? [{ time: story.start, value: batch.og }, ...points]
      : points;
  }, [batch.og, data.readings, story.start]);
  const temperature = useMemo(() => {
    const fromReadings = data.readings.flatMap((reading) =>
      reading.temperatureC === null ? [] : [{ time: Date.parse(reading.at), value: reading.temperatureC }]);
    const separate = data.temperatures.map((row) => ({ time: Date.parse(row.at), value: row.temperatureC }));
    // Two devices would make the line jump between them, so the one with the most is shown.
    return separate.length > fromReadings.length ? separate : fromReadings;
  }, [data.readings, data.temperatures]);
  const graphTemperature = useMemo(
    () => (imperial ? temperature.map((point) => ({ ...point, value: (point.value * 9) / 5 + 32 })) : temperature),
    [imperial, temperature]
  );
  const gravityTimes = useMemo(() => gravity.map((point) => point.time), [gravity]);
  const temperatureTimes = useMemo(() => temperature.map((point) => point.time), [temperature]);
  const currentGravity = gravity[lastIndexAt(gravityTimes, time)]?.value ?? batch.og;
  const currentTemperature = temperature[lastIndexAt(temperatureTimes, time)]?.value;

  const picture = useReplayPicture(camera, time);
  const photos = story.moments.filter((item): item is ReplayMoment & { kind: "photo" } => item.kind === "photo");
  const lastPhoto = photos.filter((photo) => photo.time <= time && story.moments.indexOf(photo) <= index).pop();
  // A photo is shown while it is its moment, and after that until there is a newer picture.
  const photo = moment.kind === "photo" ? moment : picture && lastPhoto && picture.time > lastPhoto.time ? undefined : lastPhoto;
  const hasPictures = photos.length > 0 || cameras.length > 0;
  const hasGraph = gravity.length + temperature.length > 1;

  const date = (at: number, timed: boolean) =>
    new Date(at).toLocaleString(locale, { dateStyle: "medium", ...(timed ? { timeStyle: "short" as const } : {}) });
  // The same day count as in the timelapse, from the day the batch was started.
  const dayAt = (at: number) => fermentationDay(new Date(story.start).toISOString(), new Date(at).toISOString()) ?? 1;
  const day = t("Day {day}").replace("{day}", String(dayAt(time)));
  const phase = {
    primary: t("Primary fermentation"),
    secondary: t("Secondary fermentation"),
    conditioning: t("Conditioning"),
    finished: t("Finished"),
    split: t("Batch was split"),
  }[phaseAt(batch, time)];

  const abv = batch.abv ?? (batch.og !== null && batch.fg !== null ? (batch.og - batch.fg) * 131.25 : null);
  const finishedTime = story.moments.find((item) => item.kind === "packaged")?.time;
  const summary: [string, React.ReactNode][] = [];
  if (story.isFinished) {
    if (batch.og !== null) summary.push([t("Original gravity"), batch.og.toFixed(3)]);
    if (batch.fg !== null) summary.push([t("Final gravity"), batch.fg.toFixed(3)]);
    if (abv !== null) summary.push([t("ABV"), `${abv.toFixed(1)}%`]);
    if (finishedTime !== undefined) summary.push([t("Days until finished"), String(dayAt(finishedTime) - 1)]);
    if (batch.packaged_volume_l !== null) {
      summary.push([t("Packaged volume"), <Qty key="volume" kind="volume" value={batch.packaged_volume_l} />]);
    }
  }

  if (story.isFinished && batch.rating !== null) summary.push([t("Rating"), `${batch.rating}/5`]);

  const togglePlay = useCallback(() => {
    if (!playing && atEnd) setSeconds(0);
    setPlaying(!playing);
  }, [atEnd, playing]);

  return (
    <>
      <section aria-label={t("Replay")} className="rounded-xl border border-white/10 bg-white/5 p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <p className="text-3xl font-bold tabular-nums">{day}</p>
            <p className="text-sm tabular-nums text-white/70">{date(time, false)}</p>
          </div>
          <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold">{phase}</span>
        </div>

        <div className={`mt-4 grid gap-4 ${hasPictures && hasGraph ? "lg:grid-cols-2" : ""}`}>
          {hasPictures && (
            <div className="min-w-0">
              <div className={`flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl bg-black ${
                hasGraph && cameras.length < 2 ? "lg:aspect-auto lg:h-full" : ""
              }`}>
                {photo || picture ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={photo?.imageUrl ?? picture!.url}
                    alt={t("The batch on {date}").replace("{date}", () => date(photo?.time ?? picture!.time, true))}
                    className="h-full max-h-[70vh] w-full object-contain"
                  />
                ) : (
                  <p className="px-4 text-center text-sm text-white/50">{t("No pictures from this time yet")}</p>
                )}
              </div>
              {cameras.length > 1 && (
                <div role="group" aria-label={t("Camera")} className="mt-2 flex flex-wrap gap-2">
                  {cameras.map(({ id, name }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={id === camera?.id}
                      onClick={() => setCameraId(id)}
                      className={`max-w-full truncate rounded-lg border px-3 py-1.5 text-xs ${
                        id === camera?.id ? "border-white/50 bg-white/15" : "border-white/15 text-white/70 hover:bg-white/10"
                      }`}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {hasGraph && (
            <div className="min-w-0 rounded-xl border border-white/10 bg-black/30 p-3">
              {replay.canViewGraph ? (
                <ReplayGraph
                  gravity={gravity}
                  temperature={graphTemperature}
                  temperatureUnit={imperial ? "°F" : "°C"}
                  start={story.start}
                  end={story.end}
                  time={time}
                />
              ) : (
                <p className="p-3 text-sm text-white/70">
                  {t("With Premium, the gravity and temperature graph draws itself here as the replay plays.")}{" "}
                  <Link href="/premium" className="font-semibold underline underline-offset-4">{t("See Premium plan")}</Link>
                </p>
              )}
            </div>
          )}
        </div>
        {picturesFailed && (
          <p role="alert" className="mt-3 text-sm text-amber-200">{t("Could not load the timelapse")}</p>
        )}

        <div className="mt-4 flex items-start gap-3 rounded-xl border border-white/10 bg-black/30 p-4 sm:min-h-32">
          <span
            aria-hidden="true"
            className="mt-2 h-3 w-3 shrink-0 rounded-full"
            style={{ background: DOT_COLORS[moment.kind] ?? MILESTONE_COLOR }}
          />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">{title(moment)}</h2>
            <p className="text-xs text-white/60">{date(moment.time, moment.timed)}</p>
            <div className="mt-2 max-h-40 overflow-y-auto text-sm text-white/80">
              <MomentDetails moment={moment} data={data} />
            </div>
          </div>
          <dl className="shrink-0 space-y-1 text-right text-sm tabular-nums">
            {currentGravity !== null && currentGravity !== undefined && (
              <div>
                <dt className="text-xs text-white/60">{t("Gravity")}</dt>
                <dd className="font-semibold">{currentGravity.toFixed(3)}</dd>
              </div>
            )}
            {currentTemperature !== undefined && (
              <div>
                <dt className="text-xs text-white/60">{t("Temperature")}</dt>
                <dd className="font-semibold">{temperatureText(currentTemperature)}</dd>
              </div>
            )}
          </dl>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? t("Pause") : t("Play")}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/25 bg-green-700 transition hover:bg-green-600"
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <div className="order-first min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-0">
            <input
              type="range"
              min={0}
              max={pacing.duration}
              step="any"
              value={seconds}
              aria-label={t("Time in the batch")}
              aria-valuetext={`${day}, ${date(time, false)}`}
              onChange={(event) => {
                setPlaying(false);
                setSeconds(Number(event.target.value));
              }}
              onKeyDown={(event) => {
                // The arrow keys go from moment to moment.
                const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
                if (!step) return;
                event.preventDefault();
                setPlaying(false);
                setSeconds(pacing.starts[index + step] ?? (step > 0 ? pacing.duration : 0));
              }}
              className="block w-full accent-white"
            />
            <div aria-hidden="true" className="relative mx-2 mt-1 h-1.5">
              {story.moments.map((item, itemIndex) => (
                <span
                  key={item.id}
                  className="absolute top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full"
                  style={{
                    left: `${(pacing.starts[itemIndex] / pacing.duration) * 100}%`,
                    background: DOT_COLORS[item.kind] ?? MILESTONE_COLOR,
                  }}
                />
              ))}
            </div>
          </div>
          <div role="group" aria-label={t("Speed")} className="flex shrink-0 overflow-hidden rounded-lg border border-white/20 text-xs font-semibold">
            {SPEEDS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={value === speed}
                onClick={() => setSpeed(value)}
                className={`px-2 py-2 sm:px-2.5 ${value === speed ? "bg-white/25" : "text-white/70 hover:bg-white/10"}`}
              >
                {value.toLocaleString(locale)}×
              </button>
            ))}
          </div>
        </div>
      </section>

      {atEnd && (
        <section className="mt-6 rounded-xl border border-white/20 bg-white/10 p-5" aria-labelledby="replay-end">
          <h2 id="replay-end" className="text-center text-lg font-semibold">
            {story.isFinished
              ? t("From start to finish")
              : phaseAt(batch, time) === "split"
                ? t("The batch was split here. Each portion has its own replay.")
                : t("This is where the batch is today.")}
          </h2>
          {summary.length > 0 && (
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {summary.map(([label, value]) => (
                <div key={label} className="rounded-xl border border-white/10 bg-black/30 p-3 text-center">
                  <dt className="text-xs text-white/60">{label}</dt>
                  <dd className="mt-1 text-lg font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {story.isFinished && replay.isOwner && (
            <p className="mt-4 text-center text-sm">
              <Link href={`/brew-insights/${encodeURIComponent(batchId)}`} className="font-semibold underline underline-offset-4">
                {t("Review this batch’s results")}
              </Link>
            </p>
          )}
        </section>
      )}

      <section className="mt-6" aria-labelledby="replay-story">
        <h2 id="replay-story" className="text-lg font-semibold">{t("The story of the batch")}</h2>
        <p className="mt-1 text-sm text-white/60">{t("Select a moment to go to it.")}</p>
        <ol ref={listRef} className="relative mt-3 max-h-96 divide-y divide-white/10 overflow-y-auto rounded-xl border border-white/10 bg-white/5">
          {story.moments.map((item, itemIndex) => (
            <li key={item.id}>
              <button
                type="button"
                aria-current={itemIndex === index ? "step" : undefined}
                onClick={() => {
                  setPlaying(false);
                  setSeconds(pacing.starts[itemIndex]);
                }}
                className={`flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/10 ${
                  itemIndex === index ? "bg-white/15" : itemIndex > index ? "opacity-50" : ""
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: DOT_COLORS[item.kind] ?? MILESTONE_COLOR }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{title(item)}</span>
                  {"text" in item && item.text && (
                    <span className="block truncate text-sm text-white/60">{item.text}</span>
                  )}
                </span>
                <span className="shrink-0 text-right text-xs tabular-nums text-white/60">
                  {t("Day {day}").replace("{day}", String(dayAt(item.time)))}
                  <br />
                  {new Date(item.time).toLocaleDateString(locale, { day: "numeric", month: "short" })}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

export default function BatchReplayPage() {
  const { t } = useTranslation();
  const { batchId } = useParams<{ batchId: string }>();
  const [replay, setReplay] = useState<Replay | null>(null);
  const [error, setError] = useState("");
  const translateRef = useRef(t);

  useEffect(() => {
    translateRef.current = t;
  }, [t]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch(`/api/batches/${encodeURIComponent(batchId)}/replay`, { cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error);
        if (active) setReplay(body);
      } catch (loadError) {
        const message = loadError instanceof Error ? loadError.message : "";
        if (active) {
          setError(translateApiError(
            message in REPLAY_ERROR_KEYS ? message : "Could not load the replay",
            translateRef.current,
            REPLAY_ERROR_KEYS
          ));
        }
      }
    }
    void load();
    return () => { active = false; };
  }, [batchId]);

  return (
    <main className="min-h-screen px-4 pb-10 pt-12 text-white sm:px-6">
      <div className="relative mx-auto w-full max-w-4xl rounded-xl border border-white/10 bg-black/60 p-4 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 top-3 z-20"><BackButton /></div>
        <div className="absolute right-4 top-3 z-20"><MenuOverlay current="batchhistorikk" /></div>
        <PageHeading
          title={replay ? replay.name || t("Unnamed batch") : t("Batch replay")}
          subtitle={t("Watch the batch from the first day.")}
        />
        {error ? (
          <p role="alert" className="text-center text-sm text-amber-200">{error}</p>
        ) : replay ? (
          <Player batchId={batchId} replay={replay} />
        ) : (
          <PageLoading as="p" role="status" className="py-12 text-center text-white/60">{t("Loading the replay…")}</PageLoading>
        )}
      </div>
    </main>
  );
}
