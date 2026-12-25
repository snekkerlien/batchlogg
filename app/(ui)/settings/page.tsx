"use client";

import PageLoading from "@/app/components/PageLoading";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import BackButton from "@/app/components/BackButton";
import Link from "next/link";
import { createPortal } from "react-dom";
import JSZip from "jszip";
import MenuOverlay from "../../components/MenuOverlay";
import PageHeading from "../../components/PageHeading";
import { UnitToggle } from "../../components/Units";
import LanguagePreferenceSelect from "../../components/LanguagePreferenceSelect";
import FeedbackForm from "./FeedbackForm";
import ConnectSettings from "./ConnectSettings";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import {
  deleteAccount,
  saveThemeAccentColor,
} from "../my-account/actions";
import {
  saveBrewingPreferences,
} from "@/app/actions/userPreferences";
import {
  type SiteLanguage,
} from "@/lib/i18n/language";
import { getMessage } from "@/lib/i18n/messages";
import { useLanguage } from "@/app/components/LanguageProvider";
import {
  SIGNUP_AUTH_CODE_KEYS,
  translateAccountBackupMessage,
  translateAccountProfileError,
  translateAuthCode,
} from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import {
  applyAccentColor,
  DEFAULT_ACCENT_COLOR,
  isAccentColor,
} from "@/lib/theme/accentColor";
import { getErrorMessage, saveDownload } from "@/lib/desktopDownloads";
import {
  getReducedMotionPreference,
  setReducedMotionPreference,
} from "@/lib/accessibility/reducedMotion";
import { PAGE_GUIDES_PREFERENCE_EVENT } from "@/lib/accessibility/usePageGuidesEnabled";

type RestorePreview = {
  formatVersion: number;
  exportedAt: string | null;
  username: string | null;
  included: string[];
  fileSize: number;
};

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const backupContentLabels: Record<string, string> = {
  profile: "Profile and preferences",
  batches: "Batches, measurements, and notes",
  vessels: "Vessels",
  recipes: "Recipes",
  inventory: "Inventory",
  equipment_profiles: "Equipment profiles",
  water_chemistry_profiles: "Water chemistry profiles",
  batch_notes: "Batch notes and note images",
  sg_readings: "Gravity readings",
  batch_temperatures: "Temperature history",
  batch_reminders: "Brew reminders",
  vessel_contributors: "Vessel contributor records (sharing access is not recreated)",
  shopping_list: "Shopping list",
  forum_bookmarks: "Saved discussions",
  private_messages: "Private messages",
  feedback: "Feedback",
  batch_aging: "Bottle-aging records",
  batch_aging_tastings: "Bottle-aging tastings",
  taproom_containers: "Taproom kegs and gas cylinders",
  taproom_keg_history: "Taproom keg history",
  profile_avatar: "Profile picture",
  batch_note_images: "Batch note images",
};

export default function SettingsPage() {
  const router = useRouter();
  const { language, setLanguage, saveError: languageSaveError } = useLanguage();
  const [savingLanguage, setSavingLanguage] = useState(false);
  const { t, locale } = useTranslation();
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const preferencesSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingPreferencesSavesRef = useRef(0);
  const [user, setUser] = useState<any>(null);
  const [accountTier, setAccountTier] = useState<"free" | "premium" | "pro">("free");
  const [hasPremiumAccess, setHasPremiumAccess] = useState(false);
  const [hasProAccess, setHasProAccess] = useState(false);
  const [username, setUsername] = useState("account");
  const [savedUsername, setSavedUsername] = useState("account");
  const [savingUsername, setSavingUsername] = useState(false);
  const [usernameError, setUsernameError] = useState("");
  const [usernameMessage, setUsernameMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [themeAccentColor, setThemeAccentColor] = useState(DEFAULT_ACCENT_COLOR);
  const [savingThemeAccentColor, setSavingThemeAccentColor] = useState(false);
  const [themeAccentMessage, setThemeAccentMessage] = useState("");
  const [useInventory, setUseInventory] = useState(false);
  const [publicProfile, setPublicProfile] = useState(true);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacyMessage, setPrivacyMessage] = useState("");
  const [remindersEnabled, setRemindersEnabled] = useState(true);
  const [gamesEnabled, setGamesEnabled] = useState(false);
  const [guidesEnabled, setGuidesEnabled] = useState(true);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [preferencesMessage, setPreferencesMessage] = useState("");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [motionPreferenceMessage, setMotionPreferenceMessage] = useState("");
  const [showEmailChange, setShowEmailChange] = useState(false);
  const [showPasswordChange, setShowPasswordChange] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [savingEmail, setSavingEmail] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [showDownloadSpinner, setShowDownloadSpinner] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const [downloadProgress, setDownloadProgress] = useState("");
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);
  const [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);
  const [reviewingBackup, setReviewingBackup] = useState(false);
  const [restoreReviewError, setRestoreReviewError] = useState("");
  const [restoreProgress, setRestoreProgress] = useState("");
  const [restoreMessage, setRestoreMessage] = useState("");

  useEffect(() => {
    let active = true;

    async function loadSettings() {
      const {
        data: { session },
      } = await supabaseBrowser.auth.getSession();

      if (!active) return;
      if (!session) {
        router.replace("/auth/login");
        return;
      }
      setUser(session.user);
      setNewEmail(session.user.email || "");

      const response = await fetch("/api/profile", {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`Could not load settings (${response.status})`);
      }

      const profile = await response.json();
      if (!active) return;
      setUsername(profile.username || "account");
      setSavedUsername(profile.username || "account");
      setAccountTier(
        profile.account_tier === "premium" || profile.account_tier === "pro"
          ? profile.account_tier
          : "free"
      );
      setHasPremiumAccess(profile.has_premium_access === true);
      setHasProAccess(profile.has_pro_access === true);
      setThemeAccentColor(
        isAccentColor(profile.theme_accent_color)
          ? profile.theme_accent_color
          : DEFAULT_ACCENT_COLOR
      );
      setUseInventory(profile.use_inventory_for_batches === true);
      setPublicProfile(profile.is_public !== false);
      setRemindersEnabled(profile.batch_reminders_enabled !== false);
      setGamesEnabled(profile.games_enabled === true);
      setGuidesEnabled(profile.guides_enabled !== false);
      setReducedMotion(getReducedMotionPreference());
      setLoading(false);
    }

    loadSettings().catch((error) => {
      console.error("Failed to load settings", error);
      if (active) {
        setLoadError(t("Could not load settings. Please reload and try again."));
        setLoading(false);
      }
    });

    return () => {
      active = false;
    };
  }, [router, t]);
  async function saveAccentColor() {
    setSavingThemeAccentColor(true);
    setThemeAccentMessage("");
    try {
      await saveThemeAccentColor(themeAccentColor);
      applyAccentColor(themeAccentColor);
      window.dispatchEvent(new Event("batchlogg-preferences-saved"));
      setThemeAccentMessage(t("Accent color saved."));
    } catch (error) {
      console.error("Failed to save accent color", error);
      setThemeAccentMessage(t("Could not save the accent color. Please try again."));
    } finally {
      setSavingThemeAccentColor(false);
    }
  }

  async function changePreferredLanguage(nextLanguage: SiteLanguage) {
    if (savingLanguage) return;
    setSavingLanguage(true);
    setPreferencesMessage(t("Saving…"));
    try {
      await setLanguage(nextLanguage);
      window.dispatchEvent(new Event("batchlogg-preferences-saved"));
      setPreferencesMessage(getMessage(nextLanguage, "Preferences saved."));
    } catch (error) {
      console.error("Could not save language preference", error);
      setPreferencesMessage(t("Could not save language preference. Please try again."));
    } finally {
      setSavingLanguage(false);
    }
  }

  function saveBrewingPreference(
    preference: Partial<{
      use_inventory_for_batches: boolean;
      batch_reminders_enabled: boolean;
      games_enabled: boolean;
      guides_enabled: boolean;
      is_public: boolean;
    }>
  ) {
    pendingPreferencesSavesRef.current += 1;
    setSavingPreferences(true);
    setPreferencesMessage(t("Saving…"));

    preferencesSaveQueueRef.current = preferencesSaveQueueRef.current.then(
      async () => {
        try {
          await saveBrewingPreferences(preference);
          window.dispatchEvent(new Event("batchlogg-preferences-saved"));
          if (typeof preference.guides_enabled === "boolean") {
            window.dispatchEvent(
              new CustomEvent(PAGE_GUIDES_PREFERENCE_EVENT, {
                detail: preference.guides_enabled,
              })
            );
          }
          setPreferencesMessage(t("Preferences saved."));
        } catch (error) {
          console.error("Could not save brewing preferences", error);
          if (typeof preference.guides_enabled === "boolean") {
            setGuidesEnabled((current) =>
              current === preference.guides_enabled
                ? !preference.guides_enabled
                : current
            );
          }
          setPreferencesMessage(t("Could not save preferences. Please try again."));
        } finally {
          pendingPreferencesSavesRef.current -= 1;
          if (pendingPreferencesSavesRef.current === 0) {
            setSavingPreferences(false);
          }
        }
      }
    );
  }

  async function changeUsername(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUsernameError("");
    setUsernameMessage("");
    setSavingUsername(true);

    try {
      const response = await fetch("/api/profile/username", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || t("Could not update username."));
      }

      setUsername(result.username);
      setSavedUsername(result.username);
      setUsernameMessage(t("Username updated."));
    } catch (error) {
      console.error("Could not update username", error);
      setUsernameError(
        error instanceof Error ? error.message : t("Could not update username.")
      );
    } finally {
      setSavingUsername(false);
    }
  }

  async function changeProfileVisibility(value: boolean) {
    setSavingPrivacy(true);
    setPrivacyMessage("");
    try {
      const result = await saveBrewingPreferences({ is_public: value });
      if (result?.saved !== true) throw new Error(t("Profile visibility save was not confirmed"));
      setPublicProfile(value);
      setPrivacyMessage(t("Profile visibility saved."));
    } catch (error) {
      console.error("Could not save profile visibility", error);
      setPrivacyMessage(t("Could not save profile visibility. Your previous setting is unchanged. Please try again."));
    } finally {
      setSavingPrivacy(false);
    }
  }

  async function changeEmail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEmailError("");
    setEmailMessage("");

    const requestedEmail = newEmail.trim();
    if (!requestedEmail) {
      setEmailError(t("Enter an email address."));
      return;
    }
    if (requestedEmail.toLowerCase() === user?.email?.toLowerCase()) {
      setEmailError(t("Enter an email address different from your current one."));
      return;
    }

    setSavingEmail(true);
    try {
      const { error } = await supabaseBrowser.auth.updateUser({
        email: requestedEmail,
      });
      if (error) throw error;
      setShowEmailChange(false);
      setEmailMessage(
        t("Confirmation instructions have been sent. Your email changes after you confirm.")
      );
    } catch (error) {
      console.error("Failed to request email change", error);
      const authErrorCode =
        error &&
        typeof error === "object" &&
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : undefined;
      const translatedAuthError = translateAuthCode(
        authErrorCode,
        t,
        SIGNUP_AUTH_CODE_KEYS
      );
      const fallbackError =
        error instanceof Error &&
        !(error instanceof TypeError) &&
        !(error instanceof SyntaxError)
          ? error.message
          : t("Could not update your email address. Please try again.");
      setEmailError(translatedAuthError ?? fallbackError);
    } finally {
      setSavingEmail(false);
    }
  }

  async function changePassword() {
    setPasswordError("");
    setPasswordMessage("");
    if (!oldPassword || !newPassword || !confirmPassword) {
      setPasswordError(t("All fields must be filled out"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t("New password does not match confirmation"));
      return;
    }

    const { error: loginError } = await supabaseBrowser.auth.signInWithPassword({
      email: user.email,
      password: oldPassword,
    });
    if (loginError) {
      setPasswordError(t("Old password is incorrect"));
      return;
    }

    const { error: updateError } = await supabaseBrowser.auth.updateUser({
      password: newPassword,
    });
    if (updateError) {
      setPasswordError(t("Could not change password"));
      return;
    }

    setOldPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowPasswordChange(false);
    setPasswordMessage(t("Password changed."));
  }

  async function handleDeleteAccount() {
    if (deletingAccount) return;
    setDeleteError("");
    if (!deletePassword) {
      setDeleteError(t("You must enter your password"));
      return;
    }

    setDeletingAccount(true);
    try {
      let loginError: Error | null;
      try {
        const result = await supabaseBrowser.auth.signInWithPassword({
          email: user.email,
          password: deletePassword,
        });
        loginError = result.error;
      } catch (error) {
        console.error("Could not verify password for account deletion", error);
        setDeleteError(t("Could not verify your password. Please try again."));
        return;
      }
      if (loginError) {
        setDeleteError(t("Incorrect password"));
        return;
      }

      try {
        await deleteAccount();
      } catch (error) {
        console.error("Could not delete account", error);
        setDeleteError(t("Could not complete account deletion. Please contact support."));
        return;
      }

      await supabaseBrowser.auth.signOut();
      router.replace("/auth/login");
    } finally {
      setDeletingAccount(false);
    }
  }
  async function handleDownload() {
    setShowDownloadSpinner(true);
    setDownloadError("");
    setDownloadProgress(t("Preparing your ZIP export…"));
    try {
      const response = await fetch("/api/account/export", {
        credentials: "include",
        cache: "no-store",
      });
      if (!response.ok) {
        const result: { error?: string } = await response.json();
        throw new Error(result.error || `${t("Backup failed")} (${response.status})`);
      }
      setDownloadProgress(t("Downloading your ZIP file…"));
      const filename =
        response.headers
          .get("Content-Disposition")
          ?.match(/filename="([^"]+)"/)?.[1] ?? `${username}-batchlog-backup.zip`;
      await saveDownload(await response.blob(), filename);
      setDownloadProgress(t("Your account export is ready."));
    } catch (error) {
      console.error("Failed to export account data", error);
      setDownloadProgress("");
      setDownloadError(getErrorMessage(error, t("Could not create your backup. Please try again.")));
    } finally {
      setShowDownloadSpinner(false);
    }
  }

  async function handleRestoreFileChange(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setRestoreMessage("");
    setRestoreReviewError("");
    setRestorePreview(null);
    if (file.size > 50 * 1024 * 1024) {
      setPendingRestoreFile(null);
      setRestoreReviewError(t("Backup ZIP must be 50 MB or smaller."));
      return;
    }
    setPendingRestoreFile(file);
    setReviewingBackup(true);
    try {
      const zip = await JSZip.loadAsync(file);
      const metadataFile = zip.file("metadata.json");
      const profileFile = zip.file("profile.json");
      if (!metadataFile || !profileFile) {
        throw new Error(t("This ZIP is missing the Batchlogg backup manifest or profile."));
      }
      const metadataValue: unknown = JSON.parse(await metadataFile.async("string"));
      if (!isJsonRecord(metadataValue)) {
        throw new Error(t("The backup manifest is not valid."));
      }
      const version = metadataValue.format_version;
      if (
        typeof version !== "number" ||
        !Number.isInteger(version) ||
        version < 1 ||
        version > 7
      ) {
        throw new Error(t("This backup format is not supported. Choose a Batchlogg ZIP backup."));
      }
      const included = Array.isArray(metadataValue.included)
        ? metadataValue.included.filter(
            (item): item is string => typeof item === "string"
          )
        : Object.keys(zip.files)
            .filter((name) => name.endsWith(".json") && name !== "metadata.json")
            .map((name) => name.replace(/\.json$/, ""));
      setRestorePreview({
        formatVersion: version,
        exportedAt:
          typeof metadataValue.exported_at === "string"
            ? metadataValue.exported_at
            : null,
        username:
          typeof metadataValue.username === "string"
            ? metadataValue.username
            : null,
        included,
        fileSize: file.size,
      });
    } catch (error) {
      console.error("Could not review account backup", error);
      setRestoreReviewError(
        error instanceof Error
          ? error.message
          : t("Could not read this backup. Choose a valid Batchlogg ZIP.")
      );
    } finally {
      setReviewingBackup(false);
    }
  }

  async function confirmRestoreBackup() {
    if (!pendingRestoreFile || !restorePreview || reviewingBackup) return;
    setRestoringBackup(true);
    setRestoreMessage("");
    setRestoreProgress(t("Uploading the selected ZIP…"));
    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabaseBrowser.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session) throw new Error(t("Sign in again before restoring a backup."));

      const storagePath = `${session.user.id}/${crypto.randomUUID()}.zip`;
      const { error: uploadError } = await supabaseBrowser.storage
        .from("account-backups")
        .upload(storagePath, pendingRestoreFile, {
          contentType: "application/zip",
          upsert: false,
        });
      if (uploadError) throw new Error(`${t("Could not upload backup:")} ${uploadError.message}`);

      setRestoreProgress(t("Checking the archive and restoring your data…"));
      const response = await fetch("/api/account/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storagePath }),
        credentials: "include",
      });
      const result: { message?: string; error?: string } = await response.json();
      if (!response.ok) {
        throw new Error(result.error ?? `${t("Restore failed")} (${response.status})`);
      }
      setRestoreMessage(result.message ?? t("Backup restored."));
      setRestoreProgress(t("Restore complete."));
      setPendingRestoreFile(null);
      setRestorePreview(null);
      window.dispatchEvent(new Event("batchlogg-profile-restored"));
    } catch (error) {
      console.error("Failed to restore account backup", error);
      setRestoreProgress("");
      setRestoreMessage(
        error instanceof Error
          ? error.message
          : t("Could not restore the backup. Please try again.")
      );
    } finally {
      setRestoringBackup(false);
    }
  }

  if (loading) {
    return (
      <PageLoading as="main" className="min-h-screen flex items-center justify-center text-white">
        <div className="bg-black/60 backdrop-blur-md px-6 py-4 rounded-xl border border-white/10">
          {t("Loading settings…")}
        </div>
      </PageLoading>
    );
  }

  return (
    <main className="min-h-screen flex flex-col items-center px-6 py-12 text-white">
      <div className="bg-black/60 backdrop-blur-md p-8 rounded-xl w-full max-w-3xl border border-white/10 relative pt-16 sm:pt-16">
        <div className="absolute top-2 sm:top-4 right-4 z-40">
          <MenuOverlay current="settings" />
        </div>
        <div className="absolute top-2 sm:top-4 left-4 z-40">
          <BackButton />
        </div>

        <PageHeading
          title={t("Settings")}
          subtitle={t("Manage your preferences, security, and account data.")}
        />
        <section className="mb-8 flex flex-wrap justify-center gap-3 border-b border-white/10 pb-6">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("batchlogg-open-welcome-tour"))}
            className="rounded-lg border border-white/20 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white/80 transition hover:bg-white/10 hover:text-white"
          >
            {t("Revisit the Batchlogg tour")}
          </button>
          {hasPremiumAccess && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("batchlogg-open-premium-welcome"))}
              className="rounded-lg border border-green-300/20 bg-green-300/5 px-4 py-2.5 text-sm font-semibold text-green-200 transition hover:bg-green-300/10"
            >
              {t("Revisit the Premium tour")}
            </button>
          )}
        </section>
        {loadError && (
          <p role="alert" className="text-center text-sm text-red-400 mb-6">
            {t(loadError)}
          </p>
        )}

        <section id="language-preference" className="mb-8 scroll-mt-6 border-t border-white/10 py-5">
          <h2 className="text-lg font-semibold text-center mb-1 text-green-300">
            {t("Language")}
          </h2>
          <p className="text-sm text-zinc-400 text-center mb-4">
            {getMessage(language, "language.description")}
          </p>
          <div className="mx-auto max-w-sm">
            <LanguagePreferenceSelect
              id="settings-language"
              value={language}
              disabled={savingLanguage}
              onChange={(language) => void changePreferredLanguage(language)}
            />
          </div>
          {languageSaveError && (
            <p role="alert" className="mt-3 text-center text-sm text-amber-200">
              {t(languageSaveError)}
            </p>
          )}
        </section>

        <section id="appearance-units" className="mb-8 scroll-mt-6 border-t border-white/10 py-5">
          <h2 className="text-lg font-semibold text-center mb-1 text-green-300">
            {t("Units")}
          </h2>
          <p className="text-sm text-zinc-400 text-center mb-4">
            {t("Choose how volumes and weights are shown across the site.")}
          </p>
          <UnitToggle />
        </section>

        <section className="mb-8 border-y border-white/10 py-5">
          <h2 className="text-lg font-semibold text-center mb-1 text-green-300">
            {t("Site accent color")}
          </h2>
          <p className="text-sm text-zinc-400 text-center mb-4">
            {t("Customize the site highlights.")}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <label className="flex items-center gap-2 text-sm text-zinc-300">
              <span>{t("Color")}</span>
              <input
                type="color"
                value={themeAccentColor}
                onChange={(event) => setThemeAccentColor(event.target.value)}
                aria-label={t("Choose site accent color")}
                className="h-9 w-12 cursor-pointer rounded border border-white/20 bg-transparent p-1"
              />
            </label>
            <button
              type="button"
              onClick={saveAccentColor}
              disabled={savingThemeAccentColor}
              className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20 disabled:cursor-wait disabled:opacity-60"
            >
              {savingThemeAccentColor ? t("Saving…") : t("Save color")}
            </button>
          </div>
          {themeAccentMessage && (
            <p role="status" className="mt-3 text-center text-sm text-zinc-300">
              {themeAccentMessage}
            </p>
          )}
        </section>
        <section className="mb-8 border-b border-white/10 pb-6">
          <h2 className="text-lg font-semibold text-center mb-1 text-green-300">
            {t("Accessibility")}
          </h2>
          <p className="text-sm text-zinc-400 text-center mb-5">
            {t("Reduce motion hides carbonation bubbles and minimizes animation, including page transitions. Your device preference is used by default.")}
          </p>
          <div className="mx-auto max-w-xl">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={reducedMotion}
                onChange={(event) => {
                  const nextValue = event.target.checked;
                  setMotionPreferenceMessage("");
                  try {
                    setReducedMotionPreference(nextValue);
                    setReducedMotion(nextValue);
                  } catch (error) {
                    console.error("Could not save reduced-motion preference", error);
                    setMotionPreferenceMessage(
                      t("Could not save this preference. Check your browser storage settings and try again.")
                    );
                  }
                }}
                className="mt-1 h-4 w-4 accent-green-500"
              />
              <span>
                <span className="block font-medium">{t("Reduce motion")}</span>
                <span className="text-sm text-white/60">
                  {t("Minimize animations and hide carbonation bubbles throughout the site.")}
                </span>
              </span>
            </label>
            <label className="mt-4 flex items-start gap-3">
              <input
                type="checkbox"
                checked={guidesEnabled}
                disabled={loading}
                onChange={(event) => {
                  const value = event.target.checked;
                  setGuidesEnabled(value);
                  saveBrewingPreference({ guides_enabled: value });
                }}
                className="mt-1 h-4 w-4 accent-green-500"
              />
              <span>
                <span className="block font-medium">{t("Show page guides")}</span>
                <span className="text-sm text-white/60">
                  {t("Show the Dashboard, Batch, Inventory, My recipes, and tool guides.")}
                </span>
              </span>
            </label>
            {motionPreferenceMessage && (
              <p role="alert" className="mt-3 text-sm text-red-300">
                {motionPreferenceMessage}
              </p>
            )}
          </div>
        </section>
        <section id="notifications" className="mb-8 scroll-mt-6 border-b border-white/10 pb-6">
          <h2 className="text-lg font-semibold text-center mb-1 text-green-300">
            {t("Notifications & brewing preferences")}
          </h2>
          <p className="text-sm text-zinc-400 text-center mb-5">
            {t("Choose which optional tools and reminders you want to use.")}
          </p>
          <div className="mx-auto max-w-xl space-y-4">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={useInventory}
                onChange={(event) => {
                  const value = event.target.checked;
                  setUseInventory(value);
                  saveBrewingPreference({ use_inventory_for_batches: value });
                }}
                className="mt-1 h-4 w-4 accent-green-500"
              />
              <span>
                <span className="block font-medium">{t("Use inventory when creating batches")}</span>
                <span className="text-sm text-white/60">
                  {t("Opt in to ingredient tracking and stock deductions as the batch integration is added.")}
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={remindersEnabled}
                onChange={(event) => {
                  const value = event.target.checked;
                  setRemindersEnabled(value);
                  saveBrewingPreference({ batch_reminders_enabled: value });
                }}
                className="mt-1 h-4 w-4 accent-green-500"
              />
              <span>
                <span className="block font-medium">{t("Enable brew reminders")}</span>
                <span className="text-sm text-white/60">
                  {t("Allow scheduled reminders and gravity-check reminders.")}
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={gamesEnabled}
                onChange={(event) => {
                  const value = event.target.checked;
                  setGamesEnabled(value);
                  saveBrewingPreference({ games_enabled: value });
                }}
                className="mt-1 h-4 w-4 accent-green-500"
              />
              <span>
                <span className="block font-medium">{t("Enable Brewing Academy")}</span>
                <span className="text-sm text-white/60">
                  {t("Show the brewing learning challenges under Community in the navigation menu.")}
                </span>
              </span>
            </label>
          </div>
          <div className="mt-5 flex flex-col items-center gap-2">
            {preferencesMessage && (
              <p role="status" className="text-center text-sm text-zinc-300">
                {savingPreferences ? t("Saving…") : preferencesMessage}
              </p>
            )}
          </div>
        </section>

        <section id="sharing-privacy" aria-labelledby="sharing-privacy-title" className="mb-8 scroll-mt-6 border-b border-white/10 pb-6">
          <h2 id="sharing-privacy-title" className="mb-5 text-center text-lg font-semibold text-green-300">
            {t("Privacy and sharing")}
          </h2>
          <div className="mx-auto max-w-xl space-y-4">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={publicProfile}
                disabled={savingPrivacy}
                onChange={event => void changeProfileVisibility(event.target.checked)}
                className="mt-1 h-4 w-4 accent-green-500"
              />
              <span>
                <span className="block font-medium">{t("Make my profile visible to the community")}</span>
                <span className="text-sm text-white/60">
                  {publicProfile ? t("Public profile: signed-in members can see your showcase, shared vessels, public recipes, and public activity statistics.") : t("Private profile: other members see only your basic identity and any friend-request option. Friends can see your identity, but not your vessels or recipes through your profile.")}
                </span>
              </span>
            </label>
            {privacyMessage && <p role="status" className="text-sm text-white/70">{privacyMessage}</p>}
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="font-semibold">{t("Recipes")}</dt>
                <dd className="text-white/65">{t("A recipe and your profile must both be public for it to appear in Public recipes. Anyone, including signed-out visitors, can read those recipes. Change each recipe in")} <Link href="/my-recipes" className="text-green-200 underline">{t("My recipes")}</Link>.</dd>
              </div>
              <div>
                <dt className="font-semibold">{t("Vessels and batches")}</dt>
                <dd className="text-white/65">{t("Each vessel has its own visibility switch. Shared vessels can expose their current batch, ingredients, measurements, and log entries. Open a vessel from your")} <Link href="/dashboard" className="text-green-200 underline">{t("dashboard")}</Link> {t("to change its visibility. Changing profile visibility does not change vessel or recipe switches.")}</dd>
              </div>
              <div>
                <dt className="font-semibold">{t("Forum and recipe outcomes")}</dt>
                <dd className="text-white/65">{t("Forum posts, replies, and their attachments remain public when your profile is private. Finished-batch outcomes and tasting notes use separate sharing controls when finishing a batch. Making something private does not recall copies others have already saved.")}</dd>
              </div>
              <div>
                <dt className="font-semibold">{t("Account details")}</dt>
                <dd className="text-white/65">{t("Your email and account settings are not shown on your member profile. Your username, avatar, membership, and account tier can still identify you when your profile is private.")}</dd>
              </div>
            </dl>
            <Link href={`/members/${encodeURIComponent(savedUsername)}?preview=public`} className="inline-flex min-h-11 items-center rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20">
              {t("Preview my community profile")}
            </Link>
            <p className="text-xs text-white/50">{t("Uses saved settings and shows the view of a signed-in member who is not your friend, without owner or admin access.")}</p>
          </div>
        </section>

        <section id="profile" className="mb-8 scroll-mt-6 border-b border-white/10 pb-6">
          <h2 className="text-lg font-semibold text-center mb-1 text-green-300">
            {t("Profile")}
          </h2>
          <p className="mb-4 text-center text-sm text-white/60">
            {t("Update your username here; change your profile picture and showcase on")}{" "}
            <Link href="/my-account" className="text-green-200 underline">
              {t("My Account")}
            </Link>.
          </p>
          <form
            onSubmit={changeUsername}
            className="mx-auto max-w-md space-y-3"
          >
            <input
              id="settings-username"
              type="text"
              aria-label={t("Username")}
              autoComplete="username"
              maxLength={64}
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="w-full rounded border border-zinc-700 bg-zinc-800 px-3 py-2"
            />
            {usernameError && (
              <p role="alert" className="text-sm text-red-400">
                {translateAccountProfileError(usernameError, t)}
              </p>
            )}
            {usernameMessage && (
              <p role="status" className="text-sm text-green-300">
                {usernameMessage}
              </p>
            )}
            <div className="flex justify-center">
              <button
                type="submit"
                disabled={savingUsername}
                className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20 disabled:cursor-wait disabled:opacity-60"
              >
                {savingUsername ? t("Saving…") : t("Update username")}
              </button>
            </div>
          </form>
        </section>

        <section id="billing" className="mb-8 scroll-mt-6 border-b border-white/10 pb-6">
          <h2 className="mb-2 text-center text-lg font-semibold text-green-300">
            {t("Billing")}
          </h2>
          <p className="mb-4 text-center text-sm text-white/60">
            {hasProAccess
              ? t("You have Pro, which includes everything in Premium and Batchlogg Connect.")
              : accountTier === "premium"
                ? t("Manage your Premium plan and subscription.")
                : t("Compare plans and manage your Batchlogg subscription.")}
          </p>
          <div className="text-center">
            <Link
              href="/premium"
              className="inline-flex rounded-lg border border-green-500/40 bg-green-800/60 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700"
            >
              {accountTier === "premium" ? t("Manage subscription") : t("View plans and billing")}
            </Link>
          </div>
        </section>

        {hasProAccess && <ConnectSettings />}

        <section id="account-recovery" className="mb-8 scroll-mt-6 border-b border-white/10 pb-10">
          <h2 className="text-lg font-semibold text-center mb-4 text-green-300">
            {t("Account recovery & security")}
          </h2>
          <p className="mb-5 text-center text-sm text-white/60">
            {t("Keep your sign-in email current or change your password. If you are locked out,")}{" "}
            <Link href="/auth/forgot" className="text-green-200 underline">
              {t("reset your password")}
            </Link>.
          </p>
          {!showEmailChange ? (
            <div className="mx-auto mb-6 max-w-md text-center">
              <button
                type="button"
                onClick={() => {
                  setNewEmail(user?.email || "");
                  setEmailError("");
                  setEmailMessage("");
                  setShowEmailChange(true);
                }}
                className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"
              >
                {t("Change email address")}
              </button>
              {emailMessage && (
                <p role="status" className="mt-3 text-sm text-green-300">
                  {emailMessage}
                </p>
              )}
            </div>
          ) : (
            <form
              onSubmit={changeEmail}
              className="mx-auto mb-6 max-w-md space-y-3"
            >
              <label className="block text-sm text-zinc-300" htmlFor="settings-email">
                {t("New email address")}
              </label>
              <input
                id="settings-email"
                type="email"
                autoComplete="email"
                required
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-800 px-3 py-2"
              />
              {emailError && (
                <p role="alert" className="text-sm text-red-400">
                  {emailError}
                </p>
              )}
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setNewEmail(user?.email || "");
                    setEmailError("");
                    setShowEmailChange(false);
                  }}
                  disabled={savingEmail}
                  className="rounded border border-white/20 bg-white/10 px-3 py-2 hover:bg-white/20 disabled:opacity-60"
                >
                  {t("Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={savingEmail}
                  className="rounded border border-white/20 bg-white/10 px-3 py-2 font-semibold hover:bg-white/20 disabled:cursor-wait disabled:opacity-60"
                >
                  {savingEmail ? t("Sending confirmation…") : t("Save email")}
                </button>
              </div>
            </form>
          )}
          {!showPasswordChange ? (
            <div className="text-center">
              <button
                type="button"
                onClick={() => setShowPasswordChange(true)}
                className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm"
              >
                {t("Change password")}
              </button>
              {passwordMessage && (
                <p role="status" className="mt-3 text-sm text-zinc-300">
                  {passwordMessage}
                </p>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-md space-y-3">
              <input
                type="password"
                placeholder={t("Old password")}
                value={oldPassword}
                onChange={(event) => setOldPassword(event.target.value)}
                className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
              />
              <input
                type="password"
                placeholder={t("New password")}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
              />
              <input
                type="password"
                placeholder={t("Confirm new password")}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
              />
              {passwordError && (
                <p role="alert" className="text-sm text-red-400">
                  {passwordError}
                </p>
              )}
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowPasswordChange(false)}
                  className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded"
                >
                  {t("Cancel")}
                </button>
                <button
                  type="button"
                  onClick={changePassword}
                  className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded"
                >
                  {t("Save password")}
                </button>
              </div>
            </div>
          )}
        </section>
        <section className="mb-8 border-b border-white/10 pb-6">
          <h2 className="text-lg font-semibold text-center mb-4 text-green-300">
            {t("Feedback")}
          </h2>
          <FeedbackForm />
        </section>

        <section id="data" className="mb-8 scroll-mt-6 border-b border-white/10 pb-6">
          <h2 className="text-lg font-semibold text-center mb-4 text-green-300">
            {t("Your data")}
          </h2>
          <div className="flex flex-col items-center gap-4">
            <div className="max-w-xl space-y-3 text-sm text-zinc-300">
              <p>
                {t("Export creates a ZIP archive containing JSON data files and any personal profile, batch-note, or personal-note images. New exports use Batchlogg backup format version 7; restore accepts versions 1–7. ZIP files must be 50 MB or smaller.")}
              </p>
              <p>
                {t("Included: profile preferences, vessels and batches, recipes, inventory, equipment and water profiles, notes, readings, reminders, shopping lists, saved discussions, private messages, feedback, bottle-aging data, and personal images.")}
              </p>
              <p>
                {t("Not included in new exports: passwords or sign-in credentials, forum posts and replies, and friendships or community uploads. Vessel contributor records may be present, but sharing access is not recreated after restore.")}
              </p>
              <p>
                {t("Restore adds records that are missing. If a record ID already exists, the existing record is kept unchanged. Archived profile settings are applied to your account; an archived username is skipped if another account is already using it. Restoring may therefore change your current profile preferences.")}
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownload}
              disabled={showDownloadSpinner}
              className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm disabled:opacity-60"
            >
              {showDownloadSpinner
                ? downloadProgress || t("Preparing backup…")
                : t("Download my data")}
            </button>
            {showDownloadSpinner && (
              <progress
                aria-label={downloadProgress || t("Preparing account export")}
                className="h-2 w-full max-w-xs accent-green-500"
              />
            )}
            {downloadProgress && (
              <p role="status" className="text-center text-sm text-green-200">
                {downloadProgress}
              </p>
            )}
            <input
              ref={restoreInputRef}
              type="file"
              accept=".zip,application/zip"
              onChange={handleRestoreFileChange}
              className="hidden"
              aria-label={t("Choose Batchlog backup ZIP")}
            />
            <button
              type="button"
              onClick={() => restoreInputRef.current?.click()}
              disabled={restoringBackup || reviewingBackup}
              className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm disabled:cursor-wait disabled:opacity-60"
            >
              {reviewingBackup
                ? t("Reviewing backup…")
                : restoringBackup
                  ? restoreProgress || t("Restoring backup…")
                  : t("Choose a backup to restore")}
            </button>
            {reviewingBackup && (
              <p role="status" className="text-center text-sm text-white/70">
                {t("Reading the archive for your review…")}
              </p>
            )}
            {pendingRestoreFile && (
              <div className="w-full max-w-xl rounded-xl border border-green-400/25 bg-green-950/20 p-4">
                <h3 className="text-base font-semibold text-green-200">
                  {t("Review this backup before restoring")}
                </h3>
                {restoreReviewError ? (
                  <p role="alert" className="mt-3 text-sm text-amber-200">
                    {translateAccountBackupMessage(restoreReviewError, t)}
                  </p>
                ) : reviewingBackup || !restorePreview ? (
                  <p role="status" className="mt-3 text-sm text-white/65">
                    {t("Reading ZIP contents…")}
                  </p>
                ) : (
                  <>
                    <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-white/55">{t("Selected file")}</dt>
                        <dd className="break-all">{pendingRestoreFile.name}</dd>
                      </div>
                      <div>
                        <dt className="text-white/55">{t("Archive size")}</dt>
                        <dd>
                          {(restorePreview.fileSize / (1024 * 1024)).toFixed(1)} MB
                        </dd>
                      </div>
                      <div>
                        <dt className="text-white/55">{t("Backup format")}</dt>
                        <dd>{t("Batchlogg ZIP, version")} {restorePreview.formatVersion}</dd>
                      </div>
                      <div>
                        <dt className="text-white/55">{t("Exported account")}</dt>
                        <dd>{restorePreview.username || t("Not specified")}</dd>
                      </div>
                      {restorePreview.exportedAt && (
                        <div>
                          <dt className="text-white/55">{t("Exported")}</dt>
                          <dd>
                            {Number.isNaN(Date.parse(restorePreview.exportedAt))
                              ? restorePreview.exportedAt
                              : new Date(restorePreview.exportedAt).toLocaleString(locale)}
                          </dd>
                        </div>
                      )}
                    </dl>
                    <h4 className="mt-4 font-semibold">{t("Contents in this archive")}</h4>
                    <ul className="mt-1 list-inside list-disc space-y-1 text-sm text-white/75">
                      {restorePreview.included
                        .filter((item) => item in backupContentLabels)
                        .map((item) => (
                        <li key={item}>
                          {t(backupContentLabels[item])}
                        </li>
                        ))}
                    </ul>
                    <div className="mt-4 rounded-lg border border-amber-300/20 bg-amber-950/25 p-3 text-sm text-amber-100">
                      <p>
                        {t("Restore adds records whose IDs are missing; records with IDs already in your account stay unchanged. Profile preferences are restored over your current preferences, except a username already used by someone else is skipped. Passwords, sign-in credentials, forum posts/replies, friendships, community uploads, and vessel-sharing access are not restored.")}
                      </p>
                      <p className="mt-2">
                        {t("If an error occurs during restore, some earlier records may already have been restored.")}
                      </p>
                    </div>
                  </>
                )}
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingRestoreFile(null);
                      setRestorePreview(null);
                      setRestoreReviewError("");
                    }}
                    disabled={restoringBackup || reviewingBackup}
                    className="rounded-lg border border-white/20 bg-white/5 px-4 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-50"
                  >
                    {t("Cancel")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void confirmRestoreBackup()}
                    disabled={!restorePreview || reviewingBackup || restoringBackup}
                    className="rounded-lg border border-green-500/40 bg-green-800/70 px-4 py-2 text-sm font-semibold hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {restoringBackup ? t("Restoring…") : t("Restore this backup")}
                  </button>
                </div>
              </div>
            )}
            {restoringBackup && (
              <div className="w-full max-w-xl" role="status" aria-live="polite">
                <p className="mb-2 text-center text-sm text-green-200">
                  {restoreProgress}
                </p>
                <progress
                  aria-label={restoreProgress || t("Restoring account data")}
                  className="h-2 w-full accent-green-500"
                />
              </div>
            )}
            {downloadError && (
              <p role="alert" className="text-center text-sm text-red-400">
                {translateAccountBackupMessage(downloadError, t)}
              </p>
            )}
            {restoreMessage && (
              <p role="status" className="text-center text-sm text-zinc-300">
                {translateAccountBackupMessage(restoreMessage, t)}
              </p>
            )}
            <button
            type="button"
            onClick={() => setShowDeleteConfirmation(true)}
            className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm"
          >
            {t("Delete my account")}
          </button>
          </div>
        </section>

        <section className="mb-8 border-b border-white/10 pb-6">
          <h2 className="text-lg font-semibold text-center mb-4 text-green-300">
            {t("About Batchlogg")}
          </h2>
          <div className="flex flex-col items-center gap-4">
            <button
              type="button"
              onClick={() => router.push("/changelog")}
              className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm"
            >
              {t("Changelogs")}
            </button>

            <button
              type="button"
              onClick={() => router.push("/terms")}
              className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm"
            >
              {t("Terms of Service")}
            </button>

            <button
              type="button"
              onClick={() => router.push("/privacy")}
              className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm"
            >
              {t("Privacy Policy")}
            </button>
          </div>
        </section>
        <div className="mt-3 pt-5 text-center">
          
        </div>

      </div>

      {showDeleteConfirmation && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center px-4">
          <div className="bg-zinc-900 p-6 rounded-xl w-full max-w-md border border-white/10">
            <h2 className="text-xl font-bold mb-4">{t("Delete account")}</h2>
            <p className="text-sm text-zinc-300 mb-4">
              {t("This action is permanent. All your batches, recipes, vessels and your profile will be deleted forever.")}{" "}
              {t("A paid subscription ends right away.")}
            </p>
            <label className="block text-sm text-zinc-400 mb-2">
              {t("Confirm with your password")}
            </label>
            <input
              type="password"
              value={deletePassword}
              onChange={(event) => setDeletePassword(event.target.value)}
              placeholder={t("Password")}
              className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
            />
            {deleteError && (
              <p role="alert" className="text-red-400 mt-2">
                {deleteError}
              </p>
            )}
            <div className="flex justify-end gap-3 mt-6">
              <button
                type="button"
                onClick={() => setShowDeleteConfirmation(false)}
                disabled={deletingAccount}
                className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded"
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                onClick={handleDeleteAccount}
                disabled={deletingAccount}
                className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded disabled:cursor-wait disabled:opacity-60"
              >
                {deletingAccount ? t("Deleting…") : t("Delete permanently")}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </main>
  );
}
