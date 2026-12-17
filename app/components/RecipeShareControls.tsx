"use client";

import { useEffect, useState } from "react";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function RecipeShareControls({
  recipeId,
  isPublic = false,
}: {
  recipeId: string;
  isPublic?: boolean;
}) {
  const { t } = useTranslation();
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadShareLink() {
      try {
        const response = await fetch(`/api/recipes/${encodeURIComponent(recipeId)}/share-link`, {
          cache: "no-store",
          credentials: "include",
        });
        const result: { sharePath?: string | null; error?: string } = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load share link");
        if (active) {
          setShareUrl(result.sharePath ? new URL(result.sharePath, window.location.origin).toString() : null);
        }
      } catch (loadError) {
        console.error("Could not load recipe share link", loadError);
        if (active) setError(loadError instanceof Error ? loadError.message : t("Could not load share link"));
      } finally {
        if (active) setLoading(false);
      }
    }

    loadShareLink();
    return () => {
      active = false;
    };
  }, [recipeId, t]);

  async function updateShareLink(method: "POST" | "DELETE") {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch(`/api/recipes/${encodeURIComponent(recipeId)}/share-link`, {
        method,
        credentials: "include",
      });
      const result: { sharePath?: string | null; error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || `Could not ${method === "POST" ? "create" : "revoke"} share link`);
      setShareUrl(result.sharePath ? new URL(result.sharePath, window.location.origin).toString() : null);
      setStatus(t(method === "POST" ? "Share link created." : "Share link revoked."));
      setConfirmRevoke(false);
      return true;
    } catch (updateError) {
      console.error("Could not update recipe share link", updateError);
      setError(updateError instanceof Error ? updateError.message : t("Could not update share link"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function copyShareLink() {
    if (!shareUrl) return;
    setError("");
    setStatus("");
    try {
      await navigator.clipboard.writeText(shareUrl);
      setStatus(t("Link copied."));
    } catch (copyError) {
      console.error("Could not copy recipe share link", copyError);
      setError(t("Could not copy the share link."));
    }
  }

  return (
    <section className="mb-6 rounded-xl border border-green-300/15 bg-green-300/[0.04] p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-green-200">
        {t(isPublic ? "Recipe sharing" : "Private recipe sharing")}
      </h2>
      <p className="mt-1 text-sm text-white/65">
        {t(isPublic
          ? "This recipe is public. A secret share link is not needed."
          : "Anyone with the secret link can view this recipe. You can revoke the link at any time.")}
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-red-200">{t(error)}</p>}
      {status && <p role="status" className="mt-3 text-sm text-green-200">{t(status)}</p>}
      {loading ? (
        <p className="mt-4 text-sm text-white/55">{t("Loading share link…")}</p>
      ) : shareUrl ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            aria-label={t("Secret recipe share link")}
            readOnly
            value={shareUrl}
            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white/80"
          />
          <button
            type="button"
            onClick={() => void copyShareLink()}
            disabled={busy}
            className="rounded-lg border border-green-300/25 bg-green-700/70 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
          >
            {t("Copy link")}
          </button>
          <button
            type="button"
            onClick={() => setConfirmRevoke(true)}
            disabled={busy}
            className="rounded-lg border border-red-300/20 bg-red-950/30 px-4 py-2 text-sm font-semibold text-red-100 hover:bg-red-950/50 disabled:opacity-50"
          >
            {t("Revoke link")}
          </button>
        </div>
      ) : isPublic ? (
        <p className="mt-4 text-sm text-white/55">{t("No secret share link is active.")}</p>
      ) : (
        <button
          type="button"
          onClick={() => void updateShareLink("POST")}
          disabled={busy}
          className="mt-4 rounded-lg border border-green-300/25 bg-green-700/70 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
        >
          {t("Create secret share link")}
        </button>
      )}
      <ConfirmDialog
        open={confirmRevoke}
        title={t("Revoke recipe share link?")}
        message={t("Anyone using this link will lose access to the recipe. You can create a new link later.")}
        confirmLabel={t("Revoke link")}
        onConfirm={() => updateShareLink("DELETE")}
        onCancel={() => setConfirmRevoke(false)}
      />
    </section>
  );
}
