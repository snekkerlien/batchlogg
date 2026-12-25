"use client";

import PageLoading from "@/app/components/PageLoading";
import QRCode from "qrcode";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import PageHeading from "@/app/components/PageHeading";
import DatePickerInput from "@/app/components/DatePickerInput";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import BackButton from "@/app/batch-history/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Keg = {
  id: string;
  name: string;
  brew_name: string;
  abv: number | null;
  brew_date: string | null;
  notes: string;
  created_at: string;
};

async function fetchKeg(id: string) {
  const response = await fetch(`/api/kegs?id=${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Keg not found");
  }

  const json = await response.json();
  return { keg: json.keg as Keg | null, canManage: json.canManage === true };
}

export default function KegPublicPage() {
  const { t } = useTranslation();
  const params = useParams();
  const rawId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const [keg, setKeg] = useState<Keg | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [brewName, setBrewName] = useState("");
  const [abv, setAbv] = useState("");
  const [brewDate, setBrewDate] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [isLoggedIn, setIsLoggedIn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const [qrError, setQrError] = useState("");

  useEffect(() => {
    let active = true;

    supabaseBrowser.auth
      .getSession()
      .then(({ data, error }) => {
        if (error) throw error;
        if (active) setIsLoggedIn(Boolean(data.session));
      })
      .catch((error) => {
        console.error("Could not determine login status", error);
      });

    const { data: listener } = supabaseBrowser.auth.onAuthStateChange(
      (_event, session) => {
        if (active) setIsLoggedIn(Boolean(session));
      }
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!rawId) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setLoadError("");
      setKeg(null);
      try {
        const { keg: item, canManage: allowed } = await fetchKeg(rawId);
        if (!active) return;
        setCanManage(allowed);
        setKeg(item ?? null);
        setBrewName(item?.brew_name ?? "");
        setAbv(item?.abv === null || item?.abv === undefined ? "" : String(item.abv));
        setBrewDate(item?.brew_date ?? "");
        setNotes(item?.notes ?? "");
      } catch (error) {
        console.error("Could not load keg", error);
        if (active) setLoadError(t("Could not load keg. Please try again."));
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [rawId, t]);

  async function saveKeg() {
    if (!keg || !rawId) return;

    setSaving(true);
    setSaveError("");
    try {
      const response = await fetch("/api/kegs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          id: rawId,
          name: keg.name,
          brew_name: brewName.trim(),
          abv: abv.trim() === "" ? null : Number(abv),
          brew_date: brewDate || null,
          notes: notes.trim(),
        }),
      });

      if (!response.ok) {
        throw new Error("Could not save keg data");
      }

      setKeg({
        ...keg,
        name: keg.name,
        brew_name: brewName.trim(),
        abv: abv.trim() === "" ? null : Number(abv),
        brew_date: brewDate || null,
        notes: notes.trim(),
      });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1800);
    } catch (error) {
      console.error("Could not save keg data", error);
      setSaveError(t("Could not save keg details. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  async function generateQr() {
    if (!rawId) return;
    setQrError("");
    try {
      const qrUrl = new URL(`/kegs/${rawId}`, window.location.origin).toString();
      const png = await QRCode.toDataURL(qrUrl, {
        width: 600,
        margin: 2,
        color: {
          dark: "#000000",
          light: "#ffffff",
        },
      });
      setQrSrc(png);
    } catch (error) {
      console.error("Could not generate keg QR code", error);
      setQrError(t("Could not generate the QR code. Please try again."));
    }
  }

  async function emptyKeg() {
  if (!keg || !rawId) return;

  setSaving(true);
  setSaveError("");

  try {
    const response = await fetch("/api/kegs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update",
        id: rawId,
        name: keg.name, // keep internal name
        brew_name: "",
        abv: null,
        brew_date: null,
        notes: "",
      }),
    });

    if (!response.ok) {
      throw new Error("Could not empty keg");
    }

    setKeg({
      ...keg,
      brew_name: "",
      abv: null,
      brew_date: null,
      notes: "",
    });

    setBrewName("");
    setAbv("");
    setBrewDate("");
    setNotes("");

    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  } catch (error) {
    console.error("Could not empty keg", error);
    setSaveError(t("Could not empty keg. Please try again."));
  } finally {
    setSaving(false);
  }
}


  function formatAge(dateString: string | null) {
  if (!dateString) return "";

  const start = new Date(dateString);
  const now = new Date();

  const diffMs = now.getTime() - start.getTime();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);

  if (diffDays < 30) {
    const d = Math.floor(diffDays);
    return t(d === 1 ? "({count} day)" : "({count} days)").replace("{count}", String(d));
  }

  const diffMonths = diffDays / 30.437; // average month length
  if (diffMonths < 12) {
    const m = Math.floor(diffMonths);
    return t(m === 1 ? "({count} month)" : "({count} months)").replace("{count}", String(m));
  }

  const diffYears = diffMonths / 12;
  const y = Math.floor(diffYears);
  return t(y === 1 ? "({count} year)" : "({count} years)").replace("{count}", String(y));
}


  if (loading) {
    return (
      <PageLoading as="main" className="min-h-screen flex items-center justify-center text-white">
        <div className="bg-black/60 backdrop-blur-md px-6 py-4 rounded-xl border border-white/10">
          {t("Loading keg…")}
        </div>
      </PageLoading>
    );
  }

  if (!rawId || !keg) {
    if (loadError) {
      return (
        <main className="min-h-screen px-6 py-12 text-white">
          <div className="bg-black/60 backdrop-blur-md p-6 pt-16 sm:p-8 sm:pt-16 rounded-xl border border-white/10 max-w-3xl mx-auto relative">
            <KegPageTopBar isLoggedIn={isLoggedIn} />
            <div role="alert">
              <PageHeading title={t("Keg")} subtitle={loadError} />
            </div>
          </div>
        </main>
      );
    }

    return (
      <main className="min-h-screen px-6 py-12 text-white">
        <div className="bg-black/60 backdrop-blur-md p-6 pt-16 sm:p-8 sm:pt-16 rounded-xl border border-white/10 max-w-3xl mx-auto relative">
          <KegPageTopBar isLoggedIn={isLoggedIn} />
          <PageHeading
            title={t("Keg not found")}
            subtitle={t("This keg is not registered in the database yet.")}
          />
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-6 py-12 text-white">
      <div className="bg-black/60 backdrop-blur-md p-6 pt-16 sm:p-8 sm:pt-16 rounded-xl border border-white/10 max-w-3xl mx-auto relative">
        <KegPageTopBar isLoggedIn={isLoggedIn} />
        <PageHeading
          title={keg.name}
          subtitle={keg.brew_name || t("No brew registered yet")}
        />

      <div className="mt-6 space-y-5">
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-zinc-300">{t("Brew name")}</span>
          <input
            value={brewName}
            readOnly={!canManage}
            onChange={(event) => setBrewName(event.target.value)}
            className="w-full rounded-lg border border-white/20 bg-black/30 px-3 py-3 outline-none focus:border-green-400"
            placeholder={canManage ? t("Example: Hazy IPA") : undefined}
          />
        </label>

        <div>
  <span className="mb-2 block text-sm font-medium text-zinc-300">{t("Keg number")}</span>
  <div className="w-full rounded-lg border border-white/20 bg-black/20 px-3 py-3 text-zinc-300">
    {keg.name}
  </div>
</div>


          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-zinc-300">{t("ABV (%)")}</span>
              <input
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={abv}
                readOnly={!canManage}
                onChange={(event) => setAbv(event.target.value)}
                className="w-full rounded-lg border border-white/20 bg-black/30 px-3 py-3 outline-none focus:border-green-400"
                placeholder={canManage ? t("Example: 5.2") : undefined}
              />
            </label>

            <label className="block">
  <span className="mb-2 block text-sm font-medium text-zinc-300">
    {t("Date")} {brewDate && <span className="opacity-70 ml-2">{formatAge(brewDate)}</span>}
  </span>

  {canManage ? (
    <DatePickerInput
      type="date"
      value={brewDate}
      onValueChange={setBrewDate}
      className="w-full rounded-lg border border-white/20 bg-black/30 px-3 py-3 text-white outline-none focus:border-green-400"
    />
  ) : (
    <span className="block min-h-[3.125rem] w-full rounded-lg border border-white/20 bg-black/30 px-3 py-3">
      {brewDate.split("-").reverse().join("/")}
    </span>
  )}
</label>

          </div>

          <label className="block">
            <span className="mb-2 block text-sm font-medium text-zinc-300">{t("Notes")}</span>
            <textarea
              value={notes}
              readOnly={!canManage}
              onChange={(event) => setNotes(event.target.value)}
              rows={6}
              className="w-full rounded-lg border border-white/20 bg-black/30 px-3 py-3 outline-none focus:border-green-400"
              placeholder={canManage ? t("Add brewing notes, carbonation, tasting notes, or anything else that matters.") : undefined}
            />
          </label>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {canManage && (<>
          <button
            type="button"
            onClick={saveKeg}
            disabled={saving}
            className="px-6 py-3 bg-green-700 hover:bg-green-800 rounded-lg font-semibold"
          >
            {saving ? t("Saving…") : t("Save keg details")}
          </button>

          <button
            type="button"
            onClick={emptyKeg}
            className="px-6 py-3 bg-red-700 hover:bg-red-800 rounded-lg font-semibold"
          >
            {t("Empty keg")}
          </button>
          </>)}

          <button
            type="button"
            onClick={generateQr}
            className="px-6 py-3 border border-white/20 bg-white/10 hover:bg-white/20 rounded-lg font-semibold"
          >
            {t("QR code")}
          </button>

          {saved && (
            <span className="rounded-full border border-emerald-400/60 bg-emerald-500/10 px-3 py-1 text-sm font-medium text-emerald-200">
              {t("Saved")}
            </span>
          )}
        </div>
        {saveError && (
          <p role="alert" className="mt-4 text-red-300">
            {saveError}
          </p>
        )}
        {qrError && (
          <p role="alert" className="mt-4 text-center text-red-300">
            {qrError}
          </p>
        )}
      </div>

      {qrSrc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setQrSrc(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="keg-qr-title"
            className="w-full max-w-lg rounded-xl border border-white/10 bg-black/80 p-6 text-center backdrop-blur-md"
          >
            <h2 id="keg-qr-title" className="mb-4 text-2xl font-bold">
              {t("Keg QR code")}
            </h2>
            <div className="rounded-2xl bg-white p-4">
              <img
                src={qrSrc}
                alt={t("QR code for {name}").replace("{name}", keg.name)}
                className="mx-auto h-auto w-full max-w-xs"
              />
            </div>
            <div className="mt-5 flex justify-center gap-3">
              <a
                href={qrSrc}
                download={`keg-${keg.id}.png`}
                className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold hover:bg-white/20"
              >
                {t("Save PNG")}
              </a>
              <button
                type="button"
                onClick={() => setQrSrc(null)}
                className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold hover:bg-white/20"
              >
                {t("Close")}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

function KegPageTopBar({ isLoggedIn }: { isLoggedIn: boolean | null }) {
  const { t } = useTranslation();
  if (isLoggedIn === true) {
    return (
      <>
        <div className="absolute top-2 left-4 z-40 sm:top-4">
          <BackButton />
        </div>
        <div className="absolute top-2 right-4 z-40 sm:top-4">
          <MenuOverlay current="kegs" />
        </div>
      </>
    );
  }

  if (isLoggedIn === false) {
    return (
      <div className="absolute top-2 left-4 right-4 flex justify-between gap-3 sm:top-4">
        <Link
          href="/kegs"
          className="px-4 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold"
        >
          {t("Back to kegs")}
        </Link>
        <Link
          href="/"
          className="px-4 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold"
        >
          {t("Go to main site")}
        </Link>
      </div>
    );
  }

  return null;
}
