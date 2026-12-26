"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { ebcToHex } from "@/app/components/BeerColorGlass";
import BackButton from "@/app/components/BackButton";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import FermentationBubbles from "@/app/components/FermentationBubbles";
import KegGraphic, { DEFAULT_BEER_COLOR } from "@/app/components/KegGraphic";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import PageLoading from "@/app/components/PageLoading";
import { TAPROOM_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { useProAccess } from "@/lib/auth/useProAccess";
import {
  fillPercent,
  GAS_SIZE_PRESETS_KG,
  isRunningLow,
  KEG_SIZE_PRESETS_L,
  MAX_TAPROOM_CONTAINERS,
  remainingFromScale,
  type ContainerKind,
  type GasType,
} from "@/lib/taproom/containers";
import { GLASS_SIZES_L } from "@/lib/taproom/pours";
import type { TaproomSettings } from "@/lib/taproom/server";
import KegHistory from "./KegHistory";
import TapListDialog from "./TapListDialog";
import TastingDialog from "./TastingDialog";

type Container = {
  id: string;
  kind: ContainerKind;
  name: string;
  status: string;
  capacity: number;
  remaining: number;
  tare_weight_kg: number | null;
  gas_type: GasType | null;
  batch_id: string | null;
  beer_name: string | null;
  abv: number | null;
  tap_number: number | null;
  filled_at: string | null;
  tapped_at: string | null;
  level_source: "manual" | "scale";
  level_updated_at: string | null;
};

type Batch = {
  id: string;
  name: string | null;
  abv: number | null;
  ebc: number | null;
  beer_style: string | null;
  keg_volume_l: number | null;
  packaged_volume_l: number | null;
  packaging_method: string | null;
  status: string | null;
  packaged_at: string | null;
};

type Scale = {
  id: string;
  name: string;
  container_id: string | null;
  weight_kg: number | null;
  // From a flow meter, which has no weight.
  remaining_l: number | null;
};

function scaleAmount({ weight_kg, remaining_l }: Scale) {
  return remaining_l === null ? `${Number(weight_kg).toFixed(1)} kg` : `${Number(remaining_l).toFixed(1)} L`;
}

type Draft = {
  name: string;
  status: string;
  capacity: string;
  remaining: string;
  tare_weight_kg: string;
  gas_type: GasType;
  batch_id: string;
  beer_name: string;
  abv: string;
  tap_number: string;
  filled_at: string;
  tapped_at: string;
  scale_id: string;
};

type Pour = {
  id: string;
  container_id: string;
  amount_l: number;
  by_guest: boolean;
  created_at: string;
};

type Notice = { text: string; pourId?: string; failed?: boolean };

/** filling is true while an empty keg is being filled again from the new keg form. */
type Editor = { id: string | null; kind: ContainerKind; filling?: boolean; draft: Draft };

const DISMISSED_KEY = "batchlogg-taproom-hidden-batches";
const NOTICE_MS = 8_000;
const SUGGESTION_DAYS = 30;
// A scale reports every few minutes, so a fresh weight already includes the last glass.
const FRESH_WEIGHT_MS = 15 * 60_000;
const BUTTON_LIFT =
  "shadow-md shadow-black/20 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-1 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100";
const SECONDARY_BUTTON = `rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON_LIFT}`;
const PRIMARY_BUTTON = `rounded-lg border border-green-500/50 bg-green-800/60 px-4 py-2 text-sm font-semibold hover:bg-green-700 disabled:cursor-wait disabled:opacity-60 ${BUTTON_LIFT}`;
const TILE = `relative flex h-44 w-32 flex-col items-center sm:w-36 overflow-hidden rounded-xl bg-white/5 p-3 text-center hover:bg-white/10 ${BUTTON_LIFT}`;
const INPUT =
  "w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-green-400/70 focus:outline-none";
const LABEL = "flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-white/60";

function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function formatAmount(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(value < 10 ? 2 : 1).replace(/0$/, "");
}

function toDraft(container: Container, scales: Scale[]): Draft {
  return {
    name: container.name,
    status: container.status,
    capacity: String(container.capacity),
    remaining: String(container.remaining),
    tare_weight_kg: container.tare_weight_kg == null ? "" : String(container.tare_weight_kg),
    gas_type: container.gas_type ?? "co2",
    batch_id: container.batch_id ?? "",
    beer_name: container.beer_name ?? "",
    abv: container.abv == null ? "" : String(container.abv),
    tap_number: container.tap_number == null ? "" : String(container.tap_number),
    filled_at: container.filled_at ?? "",
    tapped_at: container.tapped_at ?? "",
    scale_id: scales.find((scale) => scale.container_id === container.id)?.id ?? "",
  };
}

function wasKegged(batch: Batch) {
  return Number(batch.keg_volume_l) > 0 || batch.packaging_method === "Keg";
}

/** How much of a kegged batch fits in a keg of this size. */
function keggedAmount(batch: Batch, capacity: number) {
  const kegged = Number(batch.keg_volume_l) || (wasKegged(batch) ? Number(batch.packaged_volume_l) : 0);
  return kegged > 0 ? Math.min(kegged, capacity) : capacity;
}

function nextFreeTap(containers: Container[]) {
  const used = new Set(containers.map((container) => container.tap_number));
  for (let tap = 1; tap <= 99; tap += 1) if (!used.has(tap)) return String(tap);
  return "";
}

/** Marks a level that came from a keg scale rather than from the user. */
function ScaleMark({ label }: { label: string }) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 16 16"
      className="mb-0.5 ml-1 inline h-3.5 w-3.5 text-sky-300"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <title>{label}</title>
      <path d="M8 2v11M4 13h8M3 4h10M3 4l-2 5h4zM13 4l-2 5h4z" strokeLinejoin="round" />
    </svg>
  );
}

function GasGraphic({ percent, low, label }: { percent: number; low: boolean; label: string }) {
  const clipId = useId();
  const top = 22 + (60 * (100 - percent)) / 100;
  return (
    <svg role="img" aria-label={label} viewBox="0 0 48 88" className="h-20 w-11 shrink-0">
      <defs>
        <clipPath id={clipId}>
          <path d="M10 30 Q10 18 24 18 Q38 18 38 30 V80 Q38 84 34 84 H14 Q10 84 10 80 Z" />
        </clipPath>
      </defs>
      <rect x="20" y="4" width="8" height="10" rx="2" className="fill-zinc-400" />
      <rect x="14" y="2" width="20" height="4" rx="2" className="fill-zinc-500" />
      <path d="M10 30 Q10 18 24 18 Q38 18 38 30 V80 Q38 84 34 84 H14 Q10 84 10 80 Z" className="fill-zinc-800/80" />
      <g clipPath={`url(#${clipId})`}>
        <rect x="10" y={top} width="28" height={84 - top} className={low ? "fill-amber-400/80" : "fill-sky-400/75"} />
      </g>
      <path d="M10 30 Q10 18 24 18 Q38 18 38 30 V80 Q38 84 34 84 H14 Q10 84 10 80 Z" fill="none" className="stroke-zinc-300/70" strokeWidth="2" />
      <rect x="14" y="26" width="3" height="52" rx="1.5" fill="#FFFFFF" opacity="0.08" />
    </svg>
  );
}

export default function TaproomClient() {
  const { t, language, locale } = useTranslation();
  const hasProAccess = useProAccess();
  const [containers, setContainers] = useState<Container[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [labelUrls, setLabelUrls] = useState<Record<string, string>>({});
  const [scales, setScales] = useState<Scale[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [editorError, setEditorError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [settings, setSettings] = useState<TaproomSettings | null>(null);
  const [recentPours, setRecentPours] = useState<Pour[]>([]);
  const [emptiedBatchIds, setEmptiedBatchIds] = useState<string[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [pouringId, setPouringId] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [tapListOpen, setTapListOpen] = useState(false);
  const [tasting, setTasting] = useState<{ batchId: string; beer: string } | null>(null);
  const closeTasting = useCallback(() => setTasting(null), []);
  const [grossWeight, setGrossWeight] = useState("");
  const requestedBatch = useRef<string | null>(null);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const response = await fetch("/api/taproom", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not load the taproom");
      setContainers(body.containers ?? []);
      setBatches(body.batches ?? []);
      setLabelUrls(body.labelUrls ?? {});
      setScales(body.scales ?? []);
      setSettings(body.settings ?? null);
      setRecentPours(body.recentPours ?? []);
      setEmptiedBatchIds(body.emptiedBatchIds ?? []);
    } catch (error) {
      setLoadError(
        translateApiError(
          error instanceof Error ? error.message : "Could not load the taproom",
          t,
          TAPROOM_ERROR_KEYS
        )
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (editor || saving) return;
    let refreshing = false;
    async function refresh() {
      if (document.visibilityState !== "visible" || refreshing) return;
      refreshing = true;
      try {
        await load();
      } finally {
        refreshing = false;
      }
    }
    const interval = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [editor, saving, load]);

  useEffect(() => {
    if (!editor || confirmDelete) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) setEditor(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editor, confirmDelete, saving]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(DISMISSED_KEY) ?? "[]");
      if (Array.isArray(saved)) setDismissed(saved.filter((id) => typeof id === "string"));
    } catch (error) {
      console.error("Could not load hidden suggestions", error);
    }
    // A finished batch links here with ?batch= to go straight into a keg.
    const url = new URL(window.location.href);
    const batchId = url.searchParams.get("batch");
    if (batchId) {
      requestedBatch.current = batchId;
      url.searchParams.delete("batch");
      window.history.replaceState(window.history.state, "", url);
    }
  }, []);

  const batchById = useMemo(() => new Map(batches.map((batch) => [batch.id, batch])), [batches]);
  const kegs = containers.filter((container) => container.kind === "keg");
  const gas = containers.filter((container) => container.kind === "gas");
  const onTap = kegs
    .filter((keg) => keg.status === "on_tap")
    .sort((a, b) => (a.tap_number ?? 100) - (b.tap_number ?? 100) || a.name.localeCompare(b.name));
  const readyToTap = kegs.filter((keg) => keg.status === "filled");
  const emptyKegs = kegs.filter((keg) => keg.status === "empty");
  const gasOrder: Record<string, number> = { in_use: 0, spare: 1, empty: 2 };
  const sortedGas = [...gas].sort((a, b) => gasOrder[a.status] - gasOrder[b.status]);
  const atCapacity = containers.length >= MAX_TAPROOM_CONTAINERS;

  const beerLeft = kegs
    .filter((keg) => keg.status !== "empty")
    .reduce((sum, keg) => sum + Number(keg.remaining), 0);
  const gasInUse = gas.filter((cylinder) => cylinder.status === "in_use");
  const lowestGas = gasInUse.length
    ? Math.min(...gasInUse.map((cylinder) => fillPercent(cylinder.remaining, cylinder.capacity)))
    : null;
  const suggestions = batches.filter(
    (batch) =>
      wasKegged(batch) &&
      batch.packaged_at !== null &&
      Date.now() - Date.parse(batch.packaged_at) < SUGGESTION_DAYS * 24 * 60 * 60_000 &&
      !kegs.some((keg) => keg.batch_id === batch.id) &&
      !emptiedBatchIds.includes(batch.id) &&
      !dismissed.includes(batch.id)
  );
  const lowCount = containers.filter((container) => isRunningLow(container)).length;

  function beerName(keg: Container) {
    const batch = keg.batch_id ? batchById.get(keg.batch_id) : undefined;
    return keg.beer_name?.trim() || batch?.name?.trim() || keg.name;
  }

  function kegStatusLabel(status: string) {
    if (status === "on_tap") return t("On tap");
    if (status === "filled") return t("Ready to tap");
    return t("Empty");
  }

  function gasStatusLabel(status: string) {
    if (status === "in_use") return t("Connected");
    if (status === "spare") return t("Spare");
    return t("Empty");
  }

  function gasTypeLabel(type: GasType | null) {
    if (type === "nitrogen") return t("Nitrogen");
    if (type === "beer_gas") return t("Beer gas");
    return t("CO2");
  }

  function newContainerName(kind: ContainerKind) {
    const count = containers.filter((container) => container.kind === kind).length + 1;
    return `${kind === "keg" ? t("Keg") : t("Gas cylinder")} ${count}`;
  }

  useEffect(() => {
    if (loading || !requestedBatch.current) return;
    const batch = batchById.get(requestedBatch.current);
    requestedBatch.current = null;
    if (batch && !emptiedBatchIds.includes(batch.id)) openFill(batch);
    // Runs once, when the kegs and batches have been loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, batchById, emptiedBatchIds]);

  function openCreate(kind: ContainerKind, status: string, batch?: Batch) {
    // Filling reuses an empty keg when there is one. The form lets the user choose another.
    const emptyKeg = kind === "keg" ? emptyKegs[0] : undefined;
    if (!emptyKeg && atCapacity) {
      setNotice({ text: t("Your taproom can hold up to 40 kegs and gas cylinders"), failed: true });
      return;
    }
    const capacity = kind === "keg" ? String(emptyKeg?.capacity ?? 19) : "2.6";
    setEditorError("");
    setGrossWeight("");
    setEditor({
      id: emptyKeg?.id ?? null,
      kind,
      filling: kind === "keg",
      draft: {
        name: emptyKeg?.name ?? newContainerName(kind),
        status,
        capacity,
        remaining: batch ? String(keggedAmount(batch, Number(capacity))) : capacity,
        tare_weight_kg: emptyKeg?.tare_weight_kg == null ? "" : String(emptyKeg.tare_weight_kg),
        gas_type: "co2",
        batch_id: batch?.id ?? "",
        beer_name: batch?.name?.trim() ?? "",
        abv: batch?.abv == null ? "" : String(Math.round(Number(batch.abv) * 10) / 10),
        tap_number: kind === "keg" && status === "on_tap" ? nextFreeTap(containers) : "",
        filled_at: batch?.packaged_at?.slice(0, 10) || today(),
        tapped_at: kind === "keg" && status === "on_tap" ? today() : "",
        scale_id: scales.find((scale) => emptyKeg && scale.container_id === emptyKeg.id)?.id ?? "",
      },
    });
  }

  function openEdit(container: Container) {
    setEditorError("");
    setGrossWeight("");
    setEditor({ id: container.id, kind: container.kind, draft: toDraft(container, scales) });
  }

  function updateDraft(changes: Partial<Draft>) {
    setEditor((current) => (current ? { ...current, draft: { ...current.draft, ...changes } } : current));
  }

  function changeStatus(status: string) {
    if (!editor) return;
    const changes: Partial<Draft> = { status };
    if (editor.kind === "keg" && status === "on_tap") {
      if (!editor.draft.tapped_at) changes.tapped_at = today();
      if (!editor.draft.tap_number) {
        changes.tap_number = nextFreeTap(containers.filter((container) => container.id !== editor.id));
      }
    }
    if (editor.kind === "keg" && status !== "on_tap") changes.tap_number = "";
    updateDraft(changes);
  }

  function chooseBatch(batchId: string) {
    if (!editor) return;
    const batch = batchById.get(batchId);
    if (!batch) {
      updateDraft({ batch_id: "" });
      return;
    }
    const capacity = Number(editor.draft.capacity) || 0;
    const kegged = keggedAmount(batch, capacity);
    updateDraft({
      batch_id: batch.id,
      beer_name: batch.name?.trim() ?? "",
      abv: batch.abv == null ? "" : String(Math.round(Number(batch.abv) * 10) / 10),
      ...(Number(editor.draft.remaining) === 0 || !editor.id || editor.filling ? { remaining: String(kegged) } : {}),
      ...(editor.draft.status === "empty" ? { status: "filled" } : {}),
      ...(editor.draft.filled_at ? {} : { filled_at: batch.packaged_at?.slice(0, 10) || today() }),
    });
  }

  function setCapacity(value: string) {
    if (!editor) return;
    const capacity = Number(value);
    const remaining = Number(editor.draft.remaining);
    updateDraft({
      capacity: value,
      ...(Number.isFinite(capacity) && capacity > 0 && remaining > capacity ? { remaining: String(capacity) } : {}),
    });
  }

  /** Where the beer goes: a new keg, or an empty one that is ready to be filled again. */
  function chooseKeg(kegId: string) {
    if (!editor) return;
    const keg = containers.find((container) => container.id === kegId);
    const capacity = keg ? String(keg.capacity) : "19";
    const batch = batchById.get(editor.draft.batch_id);
    setGrossWeight("");
    setEditor({
      ...editor,
      id: keg?.id ?? null,
      filling: true,
      draft: {
        ...editor.draft,
        name: keg?.name ?? newContainerName("keg"),
        capacity,
        remaining: batch ? String(keggedAmount(batch, Number(capacity))) : capacity,
        tare_weight_kg: keg?.tare_weight_kg == null ? "" : String(keg.tare_weight_kg),
        scale_id: scales.find((scale) => keg && scale.container_id === keg.id)?.id ?? "",
      },
    });
  }

  /** Works out what is left from a weight the user has read off an ordinary scale. */
  function weigh(gross: string, tare: string) {
    if (!editor) return;
    setGrossWeight(gross);
    const amount =
      gross.trim() && tare.trim() && Number(gross) >= Number(tare)
        ? remainingFromScale(
            { kind: editor.kind, capacity: Number(editor.draft.capacity) || 0, tare_weight_kg: Number(tare) },
            Number(gross)
          )
        : null;
    updateDraft({ tare_weight_kg: tare, ...(amount === null ? {} : { remaining: String(amount) }) });
  }

  /** Opens the form with a batch that was just kegged, or the keg that already holds it. */
  function openFill(batch: Batch) {
    const existing = containers.find((container) => container.batch_id === batch.id);
    if (existing) {
      openEdit(existing);
      return;
    }
    openCreate("keg", "filled", batch);
  }

  function dismissSuggestion(batchId: string) {
    const next = [...dismissed, batchId].slice(-50);
    setDismissed(next);
    try {
      window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    } catch (error) {
      console.error("Could not remember a hidden suggestion", error);
    }
  }

  async function pourGlass(keg: Container) {
    if (pouringId || !settings) return;
    setPouringId(keg.id);
    try {
      const response = await fetch(`/api/taproom/${keg.id}/pour`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: settings.glassSize }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not save the pour");
      setLevel(keg.id, body.remaining);
      setNotice({
        text: t("Poured {amount} L of {beer}")
          .replace("{amount}", formatAmount(settings.glassSize))
          .replace("{beer}", () => beerName(keg)),
        pourId: body.pourId,
      });
      void load();
    } catch (error) {
      showNoticeError(error, "Could not save the pour");
    } finally {
      setPouringId("");
    }
  }

  async function undoPour(pourId: string) {
    setNotice(null);
    try {
      const response = await fetch(`/api/taproom/pours/${pourId}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not undo the pour");
      setLevel(body.containerId, body.remaining);
      setRecentPours((current) => current.filter((pour) => pour.id !== pourId));
      void load();
    } catch (error) {
      showNoticeError(error, "Could not undo the pour");
    }
  }

  function setLevel(id: string, remaining: number) {
    setContainers((current) =>
      current.map((container) => (container.id === id ? { ...container, remaining } : container))
    );
  }

  function showNoticeError(error: unknown, fallback: string) {
    setNotice({
      text: translateApiError(error instanceof Error ? error.message : fallback, t, TAPROOM_ERROR_KEYS),
      failed: true,
    });
  }

  async function saveSettings(changes: Record<string, unknown>) {
    try {
      const response = await fetch("/api/taproom/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not save the taproom");
      setSettings(body.settings);
      return "";
    } catch (error) {
      return translateApiError(
        error instanceof Error ? error.message : "Could not save the taproom", t, TAPROOM_ERROR_KEYS
      );
    }
  }

  async function submit(event?: FormEvent, override?: Partial<Draft>) {
    event?.preventDefault();
    if (!editor || saving) return;
    setSaving(true);
    setEditorError("");
    const draft = { ...editor.draft, ...override };
    if (editor.kind === "keg" && draft.status === "empty") {
      // The beer is saved in the keg history, so an empty keg is ready for the next one.
      Object.assign(draft, {
        remaining: "0", batch_id: "", beer_name: "", abv: "", tap_number: "", filled_at: "", tapped_at: "",
      });
    }
    const { scale_id: scaleId, ...fields } = draft;
    const currentScale = scales.find((scale) => editor.id && scale.container_id === editor.id)?.id ?? "";
    const scaleChanged = scaleId !== currentScale;
    const payload = {
      ...fields,
      ...(editor.kind === "keg" ? { gas_type: null } : {}),
      ...(scaleChanged ? { scale_id: scaleId || null } : {}),
    };
    try {
      const response = await fetch(editor.id ? `/api/taproom/${editor.id}` : "/api/taproom", {
        method: editor.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editor.id ? payload : { ...payload, kind: editor.kind }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.container) throw new Error(body.error || "Could not save the taproom");
      setContainers((current) =>
        editor.id
          ? current.map((container) => (container.id === editor.id ? body.container : container))
          : [...current, body.container]
      );
      if (body.warning) {
        // The container exists now, so another try must not create it again.
        setEditor({ ...editor, id: body.container.id, draft });
        throw new Error(body.warning);
      }
      setEditor(null);
      if (editor.kind === "keg" && draft.status === "empty") void load();
      if (scaleChanged || (body.container.batch_id && !(body.container.batch_id in labelUrls))) void load();
    } catch (error) {
      setEditorError(
        translateApiError(
          error instanceof Error ? error.message : "Could not save the taproom",
          t,
          TAPROOM_ERROR_KEYS
        )
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteContainer() {
    if (!editor?.id) return false;
    try {
      const response = await fetch(`/api/taproom/${editor.id}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not delete the keg or cylinder");
      setContainers((current) => current.filter((container) => container.id !== editor.id));
      setConfirmDelete(false);
      setEditor(null);
      return true;
    } catch (error) {
      setConfirmDelete(false);
      setEditorError(
        translateApiError(
          error instanceof Error ? error.message : "Could not delete the keg or cylinder",
          t,
          TAPROOM_ERROR_KEYS
        )
      );
      return false;
    }
  }

  if (loading) {
    return (
      <PageLoading as="div" className="flex min-h-[60vh] items-center justify-center text-white">
        <div className="rounded-xl border border-white/10 bg-black/60 px-6 py-4 backdrop-blur-md">
          {t("Loading taproom…")}
        </div>
      </PageLoading>
    );
  }

  const measuresLitres = scales.some(({ id, remaining_l }) => id === draft?.scale_id && remaining_l !== null);

  function renderKeg(keg: Container) {
    const weighed =
      keg.level_source === "scale" &&
      keg.level_updated_at !== null &&
      Date.now() - Date.parse(keg.level_updated_at) < FRESH_WEIGHT_MS;
    return (
      <motion.div
        key={keg.id}
        layout="position"
        transition={{ layout: { duration: 0.22, ease: "easeOut" } }}
        className="flex flex-col gap-2"
      >
        {renderKegTile(keg)}
        {keg.status === "on_tap" && settings && !weighed && (
          <button
            type="button"
            disabled={Boolean(pouringId) || Number(keg.remaining) <= 0}
            onClick={() => void pourGlass(keg)}
            aria-label={t("Pour {amount} L of {beer}")
              .replace("{amount}", formatAmount(settings.glassSize))
              .replace("{beer}", () => beerName(keg))}
            className={`w-full rounded-lg border border-green-500/50 bg-green-800/60 px-3 py-2 text-sm font-semibold hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON_LIFT}`}
          >
            {t("Pour")} {formatAmount(settings.glassSize)} L
          </button>
        )}
        {keg.batch_id && keg.status !== "empty" && (
          <button
            type="button"
            onClick={() => setTasting({ batchId: keg.batch_id!, beer: beerName(keg) })}
            aria-label={t("Add tasting note for {beer}").replace("{beer}", () => beerName(keg))}
            className={`w-full rounded-lg border border-white/20 bg-white/10 px-2 py-2 text-xs font-semibold hover:bg-white/20 ${BUTTON_LIFT}`}
          >
            {t("Add tasting note")}
          </button>
        )}
      </motion.div>
    );
  }

  function renderKegTile(keg: Container) {
    const batch = keg.batch_id ? batchById.get(keg.batch_id) : undefined;
    const percent = fillPercent(keg.remaining, keg.capacity);
    const low = isRunningLow(keg);
    const color = batch?.ebc ? ebcToHex(Number(batch.ebc)) : DEFAULT_BEER_COLOR;
    const abv = keg.abv ?? batch?.abv;
    const details = [abv != null ? `${Number(abv).toFixed(1)}% ABV` : null, batch?.beer_style]
      .filter(Boolean)
      .join(" · ");
    const labelUrl = keg.batch_id ? labelUrls[keg.batch_id] : undefined;
    return (
      <button
        type="button"
        onClick={() => openEdit(keg)}
        className={`${TILE} ${low ? "ring-2 ring-amber-400/70" : ""}`}
      >
        {keg.status === "on_tap" && percent > 0 && <FermentationBubbles count={4} />}
        {keg.status === "on_tap" && keg.tap_number != null && (
          <span className="absolute left-2 top-2 z-20 rounded-md bg-green-500/25 px-1.5 py-0.5 text-[11px] font-bold text-green-200">
            {t("Tap")} {keg.tap_number}
          </span>
        )}
        {labelUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={labelUrl}
            alt=""
            className="absolute right-2 top-2 z-20 h-7 w-7 rounded-full border border-white/30 object-cover"
          />
        )}
        <span className="relative z-10 mt-3 flex items-end gap-2">
          <KegGraphic percent={percent} color={color} label={`${percent}%`} />
          <span className={`mb-1 text-sm font-bold ${low ? "text-amber-300" : "text-white/80"}`}>
            {percent}%
            {keg.level_source === "scale" && <ScaleMark label={t("Level measured automatically")} />}
          </span>
        </span>
        <span className="relative z-10 mt-2 line-clamp-1 w-full text-sm font-bold leading-tight text-green-300">
          {beerName(keg)}
        </span>
        <span
          className={`relative z-10 mt-0.5 line-clamp-1 w-full text-[11px] ${low ? "font-semibold text-amber-300" : "text-zinc-400"}`}
        >
          {low ? t("Running low") : details || kegStatusLabel(keg.status)}
        </span>
        <span className="relative z-10 mt-auto text-xs font-semibold text-white/70">
          {formatAmount(Number(keg.remaining))} / {formatAmount(Number(keg.capacity))} L
        </span>
      </button>
    );
  }

  function renderGas(cylinder: Container) {
    const percent = fillPercent(cylinder.remaining, cylinder.capacity);
    const low = isRunningLow(cylinder);
    return (
      <motion.button
        key={cylinder.id}
        layout="position"
        transition={{ layout: { duration: 0.22, ease: "easeOut" } }}
        type="button"
        onClick={() => openEdit(cylinder)}
        className={`${TILE} ${low ? "ring-2 ring-amber-400/70" : ""} ${cylinder.status === "empty" ? "opacity-60" : ""}`}
      >
        <span className="absolute left-2 top-2 z-20 rounded-md bg-sky-500/20 px-1.5 py-0.5 text-[11px] font-bold text-sky-200">
          {gasTypeLabel(cylinder.gas_type)}
        </span>
        <span className="relative z-10 mt-3 flex items-end gap-2">
          <GasGraphic percent={percent} low={low} label={`${percent}%`} />
          <span className={`mb-1 text-sm font-bold ${low ? "text-amber-300" : "text-white/80"}`}>
            {percent}%
            {cylinder.level_source === "scale" && <ScaleMark label={t("Level measured automatically")} />}
          </span>
        </span>
        <span className="relative z-10 mt-2 line-clamp-1 w-full text-sm font-bold leading-tight text-green-300">
          {cylinder.name}
        </span>
        <span className={`relative z-10 mt-0.5 text-[11px] ${low ? "font-semibold text-amber-300" : "text-zinc-400"}`}>
          {low ? t("Running low") : gasStatusLabel(cylinder.status)}
        </span>
        <span className="relative z-10 mt-auto text-xs font-semibold text-white/70">
          {formatAmount(Number(cylinder.remaining))} / {formatAmount(Number(cylinder.capacity))} kg
        </span>
      </motion.button>
    );
  }

  function renderAddTile(kind: ContainerKind, status: string, label: string) {
    return (
      <motion.button
        layout
        transition={{ layout: { duration: 0.22, ease: "easeOut" } }}
        type="button"
        onClick={() => openCreate(kind, status)}
        disabled={atCapacity && (kind === "gas" || emptyKegs.length === 0)}
        aria-label={label}
        title={atCapacity ? t("Your taproom can hold up to 40 kegs and gas cylinders") : label}
        className={`flex h-44 w-32 flex-col items-center justify-center gap-2 sm:w-36 rounded-xl bg-white/5 p-3 text-white hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 ${BUTTON_LIFT}`}
      >
        <span aria-hidden="true" className="text-3xl font-bold">+</span>
        <span className="text-xs font-semibold text-white/60">{label}</span>
      </motion.button>
    );
  }

  const draft = editor?.draft;
  const draftCapacity = Number(draft?.capacity) || 0;
  const draftRemaining = Number(draft?.remaining) || 0;
  const draftPercent = fillPercent(draftRemaining, draftCapacity);
  const editedContainer = editor?.id ? containers.find((container) => container.id === editor.id) : undefined;
  const draftBatch = draft?.batch_id ? batchById.get(draft.batch_id) : undefined;
  const unit = editor?.kind === "gas" ? "kg" : "L";
  const weightTooLow =
    Boolean(grossWeight && draft?.tare_weight_kg) && Number(grossWeight) < Number(draft?.tare_weight_kg);

  return (
    <div className="relative mx-auto max-w-5xl rounded-xl border border-white/10 bg-black/60 p-6 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">
      <div className="absolute left-4 top-2 z-40 sm:top-4">
        <BackButton />
      </div>
      <div className="absolute right-4 top-2 z-50 sm:top-4">
        <MenuOverlay current="taproom" />
      </div>

      <PageHeading title={t("Taproom")} subtitle={t("Every keg and gas cylinder at a glance")} />

      <dl className="-mt-3 mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl bg-white/5 px-4 py-3 text-center shadow-md shadow-black/20">
          <dt className="text-xs font-semibold uppercase tracking-wide text-white/50">{t("On tap")}</dt>
          <dd className="mt-1 text-2xl font-bold text-green-300">{onTap.length}</dd>
        </div>
        <div className="rounded-xl bg-white/5 px-4 py-3 text-center shadow-md shadow-black/20">
          <dt className="text-xs font-semibold uppercase tracking-wide text-white/50">{t("Beer left")}</dt>
          <dd className="mt-1 text-2xl font-bold text-green-300">{formatAmount(Math.round(beerLeft * 10) / 10)} L</dd>
        </div>
        <div className="rounded-xl bg-white/5 px-4 py-3 text-center shadow-md shadow-black/20">
          <dt className="text-xs font-semibold uppercase tracking-wide text-white/50">{t("Gas connected")}</dt>
          <dd className={`mt-1 text-2xl font-bold ${lowestGas != null && lowestGas < 20 ? "text-amber-300" : "text-sky-300"}`}>
            {lowestGas == null ? "–" : `${lowestGas}%`}
          </dd>
        </div>
        <div className="rounded-xl bg-white/5 px-4 py-3 text-center shadow-md shadow-black/20">
          <dt className="text-xs font-semibold uppercase tracking-wide text-white/50">{t("Running low")}</dt>
          <dd className={`mt-1 text-2xl font-bold ${lowCount ? "text-amber-300" : "text-white/70"}`}>{lowCount}</dd>
        </div>
      </dl>

      <nav aria-label={t("Taproom shortcuts")} className="mb-10 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={() => openCreate("keg", onTap.length ? "filled" : "on_tap")}
          disabled={atCapacity && emptyKegs.length === 0}
          className={PRIMARY_BUTTON}
        >
          {t("Fill a keg")}
        </button>
        {settings && (
          <button type="button" onClick={() => setTapListOpen(true)} className={SECONDARY_BUTTON}>
            {t("Tap list")}
          </button>
        )}
        <a href="/batch-history" className={SECONDARY_BUTTON}>
          {t("Review batches")}
        </a>
      </nav>

      {loadError && (
        <div role="alert" className="mb-6 rounded-lg border border-red-500/50 bg-red-700/30 p-4 text-center">
          <p>{loadError}</p>
          <button type="button" onClick={() => void load()} className={`mt-3 ${SECONDARY_BUTTON}`}>
            {t("Try again")}
          </button>
        </div>
      )}

      {suggestions.length > 0 && (
        <section aria-label={t("Kegged batches")} className="mx-auto mb-10 max-w-2xl space-y-2">
          {suggestions.map((batch) => (
            <div
              key={batch.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-green-400/25 bg-green-500/10 px-4 py-3"
            >
              <p className="text-sm">
                {t("{beer} is kegged. Add it to your Taproom?").replace("{beer}", () => batch.name?.trim() || t("Unnamed batch"))}
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => openFill(batch)} className={PRIMARY_BUTTON}>{t("Add")}</button>
                <button type="button" onClick={() => dismissSuggestion(batch.id)} className={SECONDARY_BUTTON}>{t("Not now")}</button>
              </div>
            </div>
          ))}
        </section>
      )}

      <section aria-labelledby="taproom-on-tap">
        <h2 id="taproom-on-tap" className="mb-6 text-center text-2xl font-semibold text-green-300">
          {t("On tap")}
        </h2>
        {onTap.length === 0 && (
          <p className="-mt-3 mb-5 text-center text-sm text-white/50">
            {t("Nothing on tap yet. Add a keg to pour your first beer.")}
          </p>
        )}
        <div className="flex flex-wrap justify-center gap-4 sm:gap-6">
          {onTap.map(renderKeg)}
          {renderAddTile("keg", "on_tap", t("Tap a keg"))}
        </div>
        {settings && onTap.length > 0 && (
          <div className="mx-auto mt-6 flex max-w-xl flex-col items-center gap-3 text-sm text-white/70">
            <label className="flex items-center gap-2">
              {t("My glass")}
              <select
                value={settings.glassSize}
                onChange={(event) =>
                  void saveSettings({ glass_size_l: Number(event.target.value) }).then((error) => {
                    if (error) setNotice({ text: error, failed: true });
                  })
                }
                className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-white"
              >
                {[...new Set([...GLASS_SIZES_L, settings.glassSize])].sort((a, b) => a - b).map((size) => (
                  <option key={size} value={size}>{size} L</option>
                ))}
              </select>
            </label>
            {recentPours.length > 0 && (
              <details className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                <summary className="cursor-pointer font-semibold text-white/85">{t("Latest glasses")}</summary>
                <ul className="mt-2 divide-y divide-white/10">
                  {recentPours.map((pour) => {
                    const keg = kegs.find((container) => container.id === pour.container_id);
                    return (
                      <li key={pour.id} className="flex items-center justify-between gap-3 py-2">
                        <span className="min-w-0">
                          {[
                            new Date(pour.created_at).toLocaleTimeString(language === "nb" ? "nb-NO" : "en-GB", {
                              hour: "2-digit", minute: "2-digit",
                            }),
                            keg ? beerName(keg) : null,
                            `${formatAmount(Number(pour.amount_l))} L`,
                            pour.by_guest ? t("Guest") : null,
                          ].filter(Boolean).join(" · ")}
                        </span>
                        <button
                          type="button"
                          onClick={() => void undoPour(pour.id)}
                          className="shrink-0 font-semibold text-green-300 underline underline-offset-4"
                        >
                          {t("Undo")}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </details>
            )}
          </div>
        )}
      </section>

      {readyToTap.length > 0 && (
        <section aria-labelledby="taproom-ready" className="mt-10 border-t border-white/10 pt-8">
          <h2 id="taproom-ready" className="mb-6 text-center text-2xl font-semibold text-green-300">
            {t("Ready to tap")}
          </h2>
          <div className="flex flex-wrap justify-center gap-4 sm:gap-6">{readyToTap.map(renderKeg)}</div>
        </section>
      )}

      <section aria-labelledby="taproom-gas" className="mt-10 border-t border-white/10 pt-8">
        <h2 id="taproom-gas" className="mb-6 text-center text-2xl font-semibold text-green-300">
          {t("Gas")}
        </h2>
        <div className="flex flex-wrap justify-center gap-4 sm:gap-6">
          {sortedGas.map(renderGas)}
          {renderAddTile("gas", "in_use", t("Add gas cylinder"))}
        </div>
      </section>

      {emptyKegs.length > 0 && (
        <section aria-labelledby="taproom-empty" className="mt-10 border-t border-white/10 pt-8">
          <h2 id="taproom-empty" className="mb-6 text-center text-2xl font-semibold text-green-300">
            {t("Empty kegs")}
          </h2>
          <div className="flex flex-wrap justify-center gap-4 opacity-70 sm:gap-6">{emptyKegs.map(renderKeg)}</div>
        </section>
      )}

      {settings && <KegHistory refreshKey={kegs.map((keg) => `${keg.id}:${keg.status}:${keg.batch_id}`).join()} />}

      {hasProAccess && <section className="mx-auto mt-10 max-w-2xl rounded-xl border border-sky-400/20 bg-sky-950/20 px-5 py-4 text-center text-sm text-sky-100/80">
        <p className="font-semibold text-sky-200">{t("Measure kegs automatically")}</p>
        <p className="mt-1">
          {t("Put a KegMaster KegScale under a keg or gas cylinder and add its empty weight here. Then choose the scale on the same form, and the level updates every few minutes while Batchlogg Connect is running.")}{" "}
          {t("A Kegtron Gen 1 flow meter is chosen the same way, and does not need the empty weight.")}
        </p>
      </section>}

      <p className="mt-6 text-center text-sm opacity-60">
        {containers.length} / {MAX_TAPROOM_CONTAINERS} {t("kegs and gas cylinders")}
      </p>

      {editor && draft && createPortal(
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) setEditor(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="taproom-editor-title"
            onSubmit={submit}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-white/10 bg-zinc-950/95 p-5 text-white shadow-2xl sm:rounded-2xl sm:p-6"
          >
            <div className="flex items-start gap-4">
              {editor.kind === "keg" ? (
                <KegGraphic
                  percent={draftPercent}
                  color={draftBatch?.ebc ? ebcToHex(Number(draftBatch.ebc)) : DEFAULT_BEER_COLOR}
                  label={`${draftPercent}%`}
                />
              ) : (
                <GasGraphic percent={draftPercent} low={draftPercent < 20 && draft.status === "in_use"} label={`${draftPercent}%`} />
              )}
              <div className="min-w-0 flex-1">
                <h2 id="taproom-editor-title" className="text-xl font-bold text-green-300">
                  {editor.filling
                    ? t("Fill a keg")
                    : editor.id
                    ? editor.kind === "keg" ? t("Edit keg") : t("Edit gas cylinder")
                    : editor.kind === "keg" ? t("New keg") : t("New gas cylinder")}
                </h2>
                {!editor.filling && editedContainer?.level_updated_at && (
                  <p className="mt-1 text-xs text-white/50">
                    {editedContainer.level_source === "scale" ? t("Level measured automatically") : t("Level updated by hand")}
                    {" · "}
                    {new Date(editedContainer.level_updated_at).toLocaleString(locale)}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {editor.filling && emptyKegs.length > 0 && (
                <label className={`${LABEL} sm:col-span-2`}>
                  {t("Which keg?")}
                  <select value={editor.id ?? ""} onChange={(event) => chooseKeg(event.target.value)} className={INPUT}>
                    {emptyKegs.map((keg) => (
                      <option key={keg.id} value={keg.id}>
                        {`${keg.name} · ${formatAmount(Number(keg.capacity))} L`}
                      </option>
                    ))}
                    {!atCapacity && <option value="">{t("A new keg")}</option>}
                  </select>
                </label>
              )}
              <label className={`${LABEL} sm:col-span-2`}>
                {editor.kind === "keg" ? t("Keg name") : t("Name")}
                <input
                  autoFocus
                  required
                  maxLength={60}
                  value={draft.name}
                  onChange={(event) => updateDraft({ name: event.target.value })}
                  className={INPUT}
                />
              </label>

              {editor.kind === "keg" ? (
                <>
                  <label className={LABEL}>
                    {t("Status")}
                    <select value={draft.status} onChange={(event) => changeStatus(event.target.value)} className={INPUT}>
                      <option value="on_tap">{t("On tap")}</option>
                      <option value="filled">{t("Ready to tap")}</option>
                      <option value="empty">{t("Empty")}</option>
                    </select>
                  </label>
                  <label className={LABEL}>
                    {t("Tap number")}
                    <input
                      type="number"
                      min={1}
                      max={99}
                      step={1}
                      inputMode="numeric"
                      disabled={draft.status !== "on_tap"}
                      value={draft.tap_number}
                      onChange={(event) => updateDraft({ tap_number: event.target.value })}
                      className={`${INPUT} disabled:opacity-40`}
                    />
                  </label>
                  <label className={`${LABEL} sm:col-span-2`}>
                    {t("Batch")}
                    <select value={draft.batch_id} onChange={(event) => chooseBatch(event.target.value)} className={INPUT}>
                      <option value="">{t("No linked batch")}</option>
                      {batches.map((batch) => (
                        <option key={batch.id} value={batch.id}>
                          {batch.name?.trim() || t("Unnamed batch")}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={LABEL}>
                    {t("Beer name")}
                    <input
                      maxLength={120}
                      value={draft.beer_name}
                      onChange={(event) => updateDraft({ beer_name: event.target.value })}
                      className={INPUT}
                    />
                  </label>
                  <label className={LABEL}>
                    ABV (%)
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.1}
                      inputMode="decimal"
                      value={draft.abv}
                      onChange={(event) => updateDraft({ abv: event.target.value })}
                      className={INPUT}
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className={LABEL}>
                    {t("Gas")}
                    <select
                      value={draft.gas_type}
                      onChange={(event) => updateDraft({ gas_type: event.target.value as GasType })}
                      className={INPUT}
                    >
                      <option value="co2">{t("CO2")}</option>
                      <option value="nitrogen">{t("Nitrogen")}</option>
                      <option value="beer_gas">{t("Beer gas")}</option>
                    </select>
                  </label>
                  <label className={LABEL}>
                    {t("Status")}
                    <select value={draft.status} onChange={(event) => changeStatus(event.target.value)} className={INPUT}>
                      <option value="in_use">{t("Connected")}</option>
                      <option value="spare">{t("Spare")}</option>
                      <option value="empty">{t("Empty")}</option>
                    </select>
                  </label>
                </>
              )}

              <fieldset className="sm:col-span-2">
                <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/60">
                  {editor.kind === "keg" ? t("Keg size") : t("Cylinder size")}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {(editor.kind === "keg" ? KEG_SIZE_PRESETS_L : GAS_SIZE_PRESETS_KG).map((size) => (
                    <button
                      key={size}
                      type="button"
                      aria-pressed={draftCapacity === size}
                      onClick={() => setCapacity(String(size))}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        draftCapacity === size
                          ? "border-green-400/70 bg-green-800/60"
                          : "border-white/15 bg-white/5 hover:bg-white/10"
                      }`}
                    >
                      {size} {unit}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={0.01}
                    max={100}
                    step={0.01}
                    inputMode="decimal"
                    aria-label={editor.kind === "keg" ? t("Keg size") : t("Cylinder size")}
                    value={draft.capacity}
                    onChange={(event) => setCapacity(event.target.value)}
                    className={`${INPUT} w-24`}
                  />
                </div>
              </fieldset>

              <div className="sm:col-span-2">
                <label htmlFor="taproom-remaining" className="text-xs font-semibold uppercase tracking-wide text-white/60">
                  {t("Amount left")}
                </label>
                <div className="mt-2 flex items-center gap-3">
                  <input
                    id="taproom-remaining"
                    type="range"
                    min={0}
                    max={draftCapacity || 0}
                    step={0.01}
                    value={Math.min(draftRemaining, draftCapacity)}
                    onChange={(event) => updateDraft({ remaining: event.target.value })}
                    className="flex-1 accent-green-500"
                  />
                  <input
                    type="number"
                    min={0}
                    max={draftCapacity || undefined}
                    step={0.01}
                    inputMode="decimal"
                    aria-label={t("Amount left")}
                    value={draft.remaining}
                    onChange={(event) => updateDraft({ remaining: event.target.value })}
                    className={`${INPUT} w-24`}
                  />
                  <span className="w-12 text-sm font-semibold text-white/70">{draftPercent}%</span>
                </div>
              </div>

              <label className={LABEL}>
                {editor.kind === "keg" ? t("Filled on") : t("Refilled on")}
                <input
                  type="date"
                  value={draft.filled_at}
                  onChange={(event) => updateDraft({ filled_at: event.target.value })}
                  className={INPUT}
                />
              </label>
              {editor.kind === "keg" ? (
                <label className={LABEL}>
                  {t("Tapped on")}
                  <input
                    type="date"
                    value={draft.tapped_at}
                    onChange={(event) => updateDraft({ tapped_at: event.target.value })}
                    className={INPUT}
                  />
                </label>
              ) : (
                <div />
              )}

              {draft.status !== "empty" && (
                <fieldset className="rounded-xl border border-white/10 bg-white/5 p-4 sm:col-span-2">
                  <legend className="px-1.5 text-xs font-semibold uppercase tracking-wide text-white/60">
                    {t("Weigh it")}
                  </legend>
                  <p className="text-sm text-white/70">
                    {t("Put it on a bathroom or luggage scale, and Batchlogg works out how much is left.")}
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label className={LABEL}>
                      {t("Weight now (kg)")}
                      <input
                        type="number"
                        min={0}
                        max={300}
                        step={0.01}
                        inputMode="decimal"
                        value={grossWeight}
                        onChange={(event) => weigh(event.target.value, draft.tare_weight_kg)}
                        className={INPUT}
                      />
                    </label>
                    <label className={LABEL}>
                      {t("Empty weight (kg)")}
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.01}
                        inputMode="decimal"
                        value={draft.tare_weight_kg}
                        onChange={(event) => weigh(grossWeight, event.target.value)}
                        className={INPUT}
                      />
                    </label>
                  </div>
                  <p role="status" className={`mt-2 text-xs ${weightTooLow ? "text-amber-200" : "text-white/60"}`}>
                    {weightTooLow
                      ? t("That is less than the empty weight.")
                      : grossWeight && draft.tare_weight_kg
                        ? t("{amount} left").replace("{amount}", `${formatAmount(draftRemaining)} ${unit}`)
                        : t("The empty weight is stamped on most kegs and cylinders. You only need to enter it once.")}
                  </p>
                </fieldset>
              )}

              {hasProAccess && <label className={`${LABEL} sm:col-span-2`}>
                {t(editor.kind === "keg" ? "Keg scale or flow meter" : "Keg scale")}
                <select
                  value={draft.scale_id}
                  disabled={scales.length === 0}
                  onChange={(event) => updateDraft({ scale_id: event.target.value })}
                  className={`${INPUT} disabled:opacity-40`}
                >
                  <option value="">{t("No scale")}</option>
                  {scales.filter((scale) => editor.kind === "keg" || scale.remaining_l === null).map((scale) => {
                    const other = containers.find(
                      ({ id }) => id === scale.container_id && id !== editor.id
                    );
                    return (
                      <option key={scale.id} value={scale.id}>
                        {`${scale.name} · ${scaleAmount(scale)}${other ? ` (${other.name})` : ""}`}
                      </option>
                    );
                  })}
                </select>
                {draft.scale_id && !draft.tare_weight_kg && !measuresLitres && (
                  <span className="text-[11px] font-normal normal-case tracking-normal text-amber-200">
                    {t("Add the empty weight so Batchlogg can work out how much is left.")}
                  </span>
                )}
                <span className="text-[11px] font-normal normal-case tracking-normal text-white/60">
                  {t("Scales sync from Batchlogg Connect. Don't see yours? Check that it's connected there.")}
                </span>
              </label>}
            </div>

            {editorError && (
              <p role="alert" className="mt-4 rounded-lg border border-red-500/40 bg-red-900/30 px-3 py-2 text-sm text-red-200">
                {editorError}
              </p>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
                {saving ? t("Saving…") : t("Save")}
              </button>
              {editor.id && !editor.filling && editor.kind === "keg" && draft.status !== "empty" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void submit(undefined, { status: "empty" })}
                  className={SECONDARY_BUTTON}
                >
                  {t("Keg is kicked")}
                </button>
              )}
              {editor.id && editor.kind === "gas" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void submit(undefined, {
                      remaining: draft.capacity,
                      filled_at: today(),
                      status: draft.status === "empty" ? "spare" : draft.status,
                    })
                  }
                  className={SECONDARY_BUTTON}
                >
                  {t("Refilled")}
                </button>
              )}
              <button type="button" disabled={saving} onClick={() => setEditor(null)} className={SECONDARY_BUTTON}>
                {t("Cancel")}
              </button>
              {editor.id && !editor.filling && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmDelete(true)}
                  className="ml-auto text-sm text-zinc-400 underline underline-offset-2 transition hover:text-red-300"
                >
                  {t("Delete")}
                </button>
              )}
            </div>
          </form>
        </div>,
        document.body
      )}

      {tapListOpen && settings && (
        <TapListDialog settings={settings} onSave={saveSettings} onClose={() => setTapListOpen(false)} />
      )}

      {tasting && <TastingDialog batchId={tasting.batchId} beer={tasting.beer} onClose={closeTasting} />}

      {createPortal(
        <div role="status" className="pointer-events-none fixed inset-x-4 bottom-6 z-[70] flex justify-center text-white">
          {notice && (
            <div
              className={`pointer-events-auto flex items-center gap-4 rounded-xl border px-5 py-3 text-sm shadow-2xl ${
                notice.failed ? "border-amber-300/40 bg-amber-950" : "border-green-400/40 bg-zinc-900"
              }`}
            >
              <span>{notice.text}</span>
              {notice.pourId && (
                <button
                  type="button"
                  onClick={() => void undoPour(notice.pourId!)}
                  className="shrink-0 font-semibold text-green-300 underline underline-offset-4"
                >
                  {t("Undo")}
                </button>
              )}
            </div>
          )}
        </div>,
        document.body
      )}

      <ConfirmDialog
        open={confirmDelete}
        title={editor?.kind === "gas" ? t("Delete gas cylinder?") : t("Delete keg?")}
        message={t("It will be removed from your taproom. Your batches are not affected.")}
        confirmLabel={t("Delete")}
        onConfirm={deleteContainer}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
