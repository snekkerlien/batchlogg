"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import { brewDayBatchFormPath } from "@/lib/brewDays";
import { useTranslation } from "@/lib/i18n/useTranslation";
import type { BrewDayHandoff } from "./brewDayRoomShared";

type HandoffResult = {
  imported?: number;
  timelineWarning?: boolean;
  added?: string[];
  skipped?: string[];
  error?: string;
};

function TakenStock({ stock }: { stock: NonNullable<BrewDayHandoff["stock"]> }) {
  const { t } = useTranslation();
  if (!stock.taken.length && !stock.missing.length && !stock.unclear.length) return null;
  const list = (rows: typeof stock.taken) =>
    rows.map((row) => `${row.name} ${row.amount} ${row.unit}`).join(", ");
  return (
    <div className="mb-4 space-y-1.5 break-words border-b border-white/10 pb-4 text-sm leading-6">
      {stock.taken.length > 0 && (
        <>
          <p className="text-white/85">
            <span className="font-semibold text-green-200">{t("Taken from your inventory:")}</span> {list(stock.taken)}
          </p>
          <p className="text-xs text-white/55">{t("They are not taken again when you register the batch.")}</p>
        </>
      )}
      {stock.missing.length > 0 && (
        <p className="text-amber-100">
          <span className="font-semibold">{t("Missing from your inventory:")}</span> {list(stock.missing)}
        </p>
      )}
      {stock.unclear.length > 0 && (
        <p className="text-white/60">{t("Check yourself:")} {stock.unclear.join(", ")}</p>
      )}
    </div>
  );
}

export default function BrewDayBatchPanel({
  eventId,
  recipeId,
  recipeType,
  volume,
  handoff,
  onChanged,
  onError,
  onNotice,
}: {
  eventId: string;
  recipeId: string | null;
  recipeType: unknown;
  volume: unknown;
  handoff: BrewDayHandoff;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const freeVessels = useMemo(() => handoff.vessels.filter((vessel) => !vessel.occupied), [handoff.vessels]);
  const [vesselId, setVesselId] = useState("");
  const [busy, setBusy] = useState<"start" | "import" | "share_vessel" | null>(null);
  const [confirmImport, setConfirmImport] = useState(false);

  useEffect(() => {
    if (freeVessels.some((vessel) => vessel.id === vesselId)) return;
    const reserved = freeVessels.find((vessel) => vessel.id === handoff.plan?.vesselId);
    setVesselId((reserved ?? freeVessels[0])?.id ?? "");
  }, [freeVessels, handoff.plan?.vesselId, vesselId]);

  const startPath = recipeId && vesselId ? brewDayBatchFormPath(vesselId, recipeType, recipeId, eventId, { volume, planId: handoff.plan?.id }) : null;
  const batch = handoff.batch;
  const sharedCount = handoff.crew.filter((member) => member.shared).length;
  const allShared = handoff.crew.length > 0 && sharedCount === handoff.crew.length;

  async function runAction(action: "import" | "share_vessel") {
    setBusy(action);
    onError("");
    onNotice("");
    try {
      const response = await fetch(`/api/brew-days/${encodeURIComponent(eventId)}/handoff`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const result: HandoffResult = await response.json();
      if (!response.ok) {
        throw new Error(result.error || (action === "import"
          ? "Could not import the Brew Day to the batch"
          : "Could not share the vessel with the crew"));
      }
      await onChanged();
      if (action === "import") {
        const message = result.imported
          ? t("{count} Brew Day updates were added to the batch notes.").replace("{count}", String(result.imported))
          : t("The batch is already up to date with this Brew Day.");
        onNotice(result.timelineWarning ? `${message} ${t("Some updates could not be added to the batch timeline.")}` : message);
      } else {
        const parts: string[] = [];
        if (result.added?.length) parts.push(t("Shared the vessel with {names}.").replace("{names}", result.added.join(", ")));
        if (result.skipped?.length) {
          parts.push(t("{names} could not be added because of a block between you.").replace("{names}", () => result.skipped!.join(", ")));
        }
        onNotice(parts.join(" ") || t("Everyone in the crew already has access to the vessel."));
      }
      return true;
    } catch (actionError) {
      console.error(`Could not run Brew Day ${action}`, actionError);
      onError(actionError instanceof Error ? t(actionError.message) : t("Something went wrong."));
      return false;
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-xl border border-white/10 bg-black/60 p-4 backdrop-blur-md sm:p-5">
      <ConfirmDialog
        open={confirmImport}
        title={t("Import to batch?")}
        message={t("Notes, measurements, tasting notes and photos from this Brew Day are copied to the batch notes. Updates that were already imported are skipped.")}
        confirmLabel={t("Import")}
        cancelLabel={t("Cancel")}
        pendingLabel={t("Importing…")}
        onConfirm={() => runAction("import")}
        onCancel={() => setConfirmImport(false)}
      />
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-widest text-green-300">
        🛢️ {t("Batch & vessel")}
      </h2>

      {handoff.migrationRequired && (
        <p role="status" className="mb-3 rounded-lg border border-amber-300/20 bg-amber-950/30 p-3 text-xs text-amber-100">
          {t("Apply the Brew Day batch handoff database migration first.")}
        </p>
      )}

      {!batch && handoff.stock?.status === "taken" && <TakenStock stock={handoff.stock} />}

      {!batch ? (
        <div className="space-y-3">
          <p className="text-sm text-white/70">{t("Pick a free vessel and the batch form opens filled in from this recipe.")}</p>
          {freeVessels.length ? (
            <>
              <label htmlFor="brew-day-vessel" className="block text-sm font-semibold text-green-200">
                {t("Vessel")}
              </label>
              <select
                id="brew-day-vessel"
                value={vesselId}
                onChange={(inputEvent) => setVesselId(inputEvent.target.value)}
                className="min-h-11 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2 text-sm"
              >
                {freeVessels.map((vessel) => (
                  <option key={vessel.id} value={vessel.id}>
                    {t("Vessel {n}").replace("{n}", String(vessel.number))}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <p className="rounded-lg border border-white/10 bg-white/5 p-3 text-xs text-white/65">
              {t("All your vessels are busy. Finish a batch or link an existing batch below.")}
            </p>
          )}
          {!recipeId || (vesselId && !startPath) ? (
            <p className="text-xs text-white/55">{t("This recipe can't start a batch automatically. Link an existing batch instead.")}</p>
          ) : null}
          <button
            type="button"
            disabled={!startPath || busy !== null}
            onClick={() => {
              if (!startPath) return;
              setBusy("start");
              router.push(startPath);
            }}
            className="min-h-11 w-full rounded-lg border border-green-400/40 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === "start" ? t("Opening…") : `🍺 ${t("Start batch from recipe")}`}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-white/10 bg-white/5 p-3">
            <p className="text-xs uppercase tracking-widest text-white/50">{t("Linked batch")}</p>
            <p className="mt-1 font-semibold text-white">{batch.name || t("Untitled batch")}</p>
            {batch.vesselId && batch.vesselNumber !== null && (
              <Link href={`/kar/${encodeURIComponent(batch.vesselId)}`} className="mt-1 inline-block text-sm text-green-300 underline-offset-2 hover:underline">
                {t("Open Vessel {n}").replace("{n}", String(batch.vesselNumber))} →
              </Link>
            )}
          </div>

          <div>
            <button
              type="button"
              disabled={busy !== null || handoff.migrationRequired}
              onClick={() => setConfirmImport(true)}
              className="min-h-11 w-full rounded-lg border border-green-400/40 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              📥 {t("Import to batch")}
              {handoff.pendingImports > 0 && (
                <span className="ml-2 rounded-full bg-black/40 px-2 py-0.5 text-xs">{handoff.pendingImports}</span>
              )}
            </button>
            <p className="mt-2 text-xs text-white/55">
              {handoff.importedAt
                ? handoff.pendingImports > 0
                  ? t("{count} new updates since the last import.").replace("{count}", String(handoff.pendingImports))
                  : t("Everything from this Brew Day is in the batch.")
                : t("Copies notes, measurements, tasting notes and photos to the batch.")}
            </p>
          </div>

          {batch.active && batch.vesselId && (
            <div className="border-t border-white/10 pt-4">
              <button
                type="button"
                disabled={busy !== null || !handoff.canShareVessel || !handoff.crew.length || allShared}
                onClick={() => void runAction("share_vessel")}
                className="min-h-11 w-full rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy === "share_vessel" ? t("Sharing…") : `🤝 ${t("Share vessel with crew")}`}
              </button>
              {!handoff.canShareVessel ? (
                <p className="mt-2 text-xs text-amber-100">{t("Vessel collaboration is a Premium feature.")}</p>
              ) : !handoff.crew.length ? (
                <p className="mt-2 text-xs text-white/55">{t("Nobody has joined the crew yet.")}</p>
              ) : (
                <ul className="mt-3 space-y-1 text-sm">
                  {handoff.crew.map((member) => (
                    <li key={member.user_id} className="flex items-center justify-between gap-2">
                      <span className="truncate text-white/80">{member.username}</span>
                      <span className={member.shared ? "text-xs text-green-300" : "text-xs text-white/45"}>
                        {member.shared ? `✓ ${t("Has access")}` : t("Not shared")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-white/55">
                {t("Crew members lose access automatically when the batch is finished or cancelled.")}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
