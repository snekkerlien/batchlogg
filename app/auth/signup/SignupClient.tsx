"use client";

import { Fragment, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "../../../lib/supabase/supabaseBrowser";
import {
  ACQUISITION_SOURCE_STORAGE_KEY,
  getAcquisitionSource,
  inferAcquisitionSource,
} from "@/lib/analytics/acquisitionSource";
import FormField from "@/app/components/FormField";
import AuthRequiredLabel from "../AuthRequiredLabel";
import AuthShell, { AuthError, authInputClass, authLinkClass, authPrimaryButtonClass, authSecondaryButtonClass } from "../AuthShell";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { SIGNUP_AUTH_CODE_KEYS, translateAuthApiError, translateAuthCode } from "@/lib/i18n/apiErrors";

type SignupStep = "username" | "credentials";

export default function SignupClient() {
  const { t } = useTranslation();
  const router = useRouter();
  const [step, setStep] = useState<SignupStep>("credentials");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [errorField, setErrorField] = useState<
    "username" | "email" | "password" | "confirmPassword" | null
  >(null);
  const [checkingUsername, setCheckingUsername] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [availability, setAvailability] = useState<"available" | "taken" | "error">("error");
  const [checkedName, setCheckedName] = useState("");
  const candidateName = username.trim().toLowerCase();
  const availabilityStatus = !candidateName
    ? "idle"
    : candidateName === checkedName
      ? availability
      : "checking";

  useEffect(() => {
    if (step !== "username") return;
    const candidate = username.trim().toLowerCase();
    if (!candidate || candidate.length > 64) return;
    if (candidate === checkedName) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/profile/username-availability?username=${encodeURIComponent(candidate)}`,
          { cache: "no-store" }
        );
        const result = await response.json();
        if (cancelled) return;
        setAvailability(!response.ok ? "error" : result.available ? "available" : "taken");
        setCheckedName(candidate);
      } catch {
        if (cancelled) return;
        setAvailability("error");
        setCheckedName(candidate);
      }
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, step, checkedName]);

  function validatePassword(value: string) {
    if (value.length < 8) {
      return t("Password must be at least 8 characters.");
    }
    if (!/[A-Z]/.test(value)) {
      return t("Password must contain at least one uppercase letter.");
    }
    return "";
  }

  function handleCredentialsSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setErrorField(null);

    if (!email.trim() || !password || !confirmPassword) {
      setError(t("All fields are required."));
      setErrorField(!email.trim() ? "email" : !password ? "password" : "confirmPassword");
      return;
    }

    const passwordError = validatePassword(password);
    if (passwordError) {
      setError(passwordError);
      setErrorField("password");
      return;
    }

    if (password !== confirmPassword) {
      setError(t("Passwords do not match."));
      setErrorField("confirmPassword");
      return;
    }

    setStep("username");
  }

  async function checkUsername(): Promise<string | null> {
    const normalizedUsername = username.trim().toLowerCase();
    if (!normalizedUsername) {
      setError(t("Please choose a username."));
      setErrorField("username");
      return null;
    }
    if (normalizedUsername.length > 64) {
      setError(t("Username must be 64 characters or fewer."));
      setErrorField("username");
      return null;
    }

    setCheckingUsername(true);
    try {
      const response = await fetch(
        `/api/profile/username-availability?username=${encodeURIComponent(normalizedUsername)}`,
        { cache: "no-store" }
      );
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || t("Could not check username availability."));
      }
      if (!result.available) {
        setError(t("That username is already taken. Please choose another."));
        setErrorField("username");
        return null;
      }

      setUsername(normalizedUsername);
      return normalizedUsername;
    } catch (availabilityError) {
      console.error("Could not check username availability", availabilityError);
      setError(
        availabilityError instanceof Error
          ? translateAuthApiError(availabilityError.message, t)
          : t("Could not check username availability. Please try again.")
      );
      setErrorField("username");
      return null;
    } finally {
      setCheckingUsername(false);
    }
  }

  async function handleSignup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setErrorField(null);

    const username = await checkUsername();
    if (!username) return;

    const normalizedEmail = email.trim();

    setCreatingAccount(true);
    try {
      let storedSource: ReturnType<typeof getAcquisitionSource> = null;
      try {
        storedSource = getAcquisitionSource(
          window.sessionStorage.getItem(ACQUISITION_SOURCE_STORAGE_KEY)
        );
      } catch (storageError) {
        console.error("Could not read the signup source category for this session", storageError);
      }
      const signupResponse = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: normalizedEmail,
          password,
          username,
          signupSource: storedSource ?? inferAcquisitionSource(
              document.referrer,
              window.location.search,
              window.location.hostname
            ),
        }),
      });
      const signupResult = await signupResponse.json();

      if (!signupResponse.ok || !signupResult.userId) {
        console.error("[Signup error]", signupResult.error);
        setError(
          translateAuthCode(signupResult.code, t, SIGNUP_AUTH_CODE_KEYS) ??
          (signupResult.error ? translateAuthApiError(signupResult.error, t) : t("Could not create account."))
        );
        return;
      }

      const {
        data: loginData,
        error: loginError,
      } = await supabaseBrowser.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (loginError || !loginData.session) {
        console.error("Could not log in after registration", loginError);
        setError(t("Could not log in after registration."));
        return;
      }

      const profileResponse = await fetch("/api/profile/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${loginData.session.access_token}`,
        },
        credentials: "include",
        body: JSON.stringify({
          id: signupResult.userId,
          username,
          email: normalizedEmail,
        }),
      });

      if (!profileResponse.ok) {
        const profileResult = await profileResponse.json().catch(() => null);
        console.error("Could not create user profile", profileResult);
        const summary = t("Account created, but profile setup failed. Please contact support.");
        const detail = typeof profileResult?.error === "string"
          ? translateAuthApiError(profileResult.error, t)
          : "";
        setError(detail && detail !== summary ? `${summary} ${detail}` : summary);
        return;
      }

      window.dispatchEvent(new Event("batchlogg-profile-created"));
      router.replace("/dashboard");
    } catch (signupError) {
      console.error("Could not complete signup", signupError);
      setError(t("Could not complete signup. Please try again."));
    } finally {
      setCreatingAccount(false);
    }
  }

  return (
    <AuthShell
      title={t("Create new account")}
      subtitle={t("Join Batchlogg and start tracking your brews.")}
    >
      <form
        onSubmit={step === "username" ? handleSignup : handleCredentialsSubmit}
        className="space-y-4"
      >
        <div className="flex gap-2" aria-hidden="true">
          <span className="h-1.5 flex-1 rounded-full bg-green-500" />
          <span className={`h-1.5 flex-1 rounded-full ${step === "username" ? "bg-green-500" : "bg-white/15"}`} />
        </div>

        {step === "username" ? (
          <Fragment key="username-step">
            <p className="text-sm font-medium text-white/70">
              {t("Step 2 of 2: Choose a username")}
            </p>
            <FormField id="signup-username" label={<AuthRequiredLabel text="Username" />}>
              <input
                id="signup-username"
                type="text"
                name="username"
                value={username}
                maxLength={64}
                autoComplete="username"
                required
                autoFocus
                disabled={checkingUsername || creatingAccount}
                aria-invalid={errorField === "username"}
                aria-describedby={error ? "signup-error" : undefined}
                onChange={(event) => {
                  setUsername(event.target.value);
                  setError("");
                  setErrorField(null);
                }}
                className={authInputClass}
              />
            </FormField>
            {availabilityStatus !== "idle" && (
              <p
                role="status"
                className={`text-sm ${
                  availabilityStatus === "available"
                    ? "text-green-300"
                    : availabilityStatus === "checking"
                      ? "text-white/60"
                      : "text-red-300"
                }`}
              >
                {availabilityStatus === "checking"
                  ? t("Checking…")
                  : availabilityStatus === "available"
                    ? `${t("Username")} “${candidateName}” ${t("is available.")}`
                    : availabilityStatus === "taken"
                      ? t("That username is already taken. Please choose another.")
                      : t("Could not check username availability.")}
              </p>
            )}
            <p className="text-sm leading-6 text-white/65">
              {t("By creating an account, you confirm that you are at least 18 and accept the terms.")}{" "}
              <a href="/terms" target="_blank" rel="noreferrer" className={authLinkClass}>{t("Terms of Service")}</a>
              {" · "}
              <a href="/privacy" target="_blank" rel="noreferrer" className={authLinkClass}>{t("Privacy Policy")}</a>
            </p>
            <button
              type="submit"
              disabled={checkingUsername || creatingAccount || availabilityStatus === "taken"}
              className={authPrimaryButtonClass}
            >
              {checkingUsername
                ? t("Checking…")
                : creatingAccount
                  ? t("Creating account…")
                  : t("Create account")}
            </button>
            <button
              type="button"
              disabled={checkingUsername || creatingAccount}
              onClick={() => {
                setError("");
                setErrorField(null);
                setStep("credentials");
              }}
              className={authSecondaryButtonClass}
            >
              {t("Back")}
            </button>
          </Fragment>
        ) : (
          <Fragment key="credentials-step">
            <p className="text-sm font-medium text-white/70">
              {t("Step 1 of 2: Add your email and password")}
            </p>
            <FormField id="signup-email" label={<AuthRequiredLabel text="Email address" />}>
              <input
                id="signup-email"
                type="email"
                name="email"
                value={email}
                autoComplete="email"
                required
                disabled={creatingAccount}
                aria-invalid={errorField === "email"}
                aria-describedby={error ? "signup-error" : undefined}
                onChange={(event) => setEmail(event.target.value)}
                className={authInputClass}
              />
            </FormField>
            <FormField
              id="signup-password"
              label={<AuthRequiredLabel text="Password" />}
              hint={t("At least 8 characters and one uppercase letter.")}
            >
              <input
                id="signup-password"
                type="password"
                name="password"
                value={password}
                autoComplete="new-password"
                required
                disabled={creatingAccount}
                aria-invalid={errorField === "password"}
                aria-describedby={error ? "signup-error" : undefined}
                onChange={(event) => setPassword(event.target.value)}
                className={authInputClass}
              />
            </FormField>
            <FormField id="signup-confirm-password" label={<AuthRequiredLabel text="Confirm password" />}>
              <input
                id="signup-confirm-password"
                type="password"
                name="confirmPassword"
                value={confirmPassword}
                autoComplete="new-password"
                required
                disabled={creatingAccount}
                aria-invalid={errorField === "confirmPassword"}
                aria-describedby={error ? "signup-error" : undefined}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className={authInputClass}
              />
            </FormField>
            <button type="submit" className={authPrimaryButtonClass}>
              {t("Continue")}
            </button>
          </Fragment>
        )}

        {error && <AuthError id="signup-error">{error}</AuthError>}

        <p className="border-t border-white/10 pt-4 text-center text-sm text-white/65">
          {t("Already have an account?")}{" "}
          <a href="/auth/login" className={authLinkClass}>
            {t("Log in")}
          </a>
        </p>
      </form>
    </AuthShell>
  );
}
