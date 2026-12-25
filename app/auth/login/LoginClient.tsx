"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabaseBrowser } from "../../../lib/supabase/supabaseBrowser";
import FormField from "@/app/components/FormField";
import AuthRequiredLabel from "../AuthRequiredLabel";
import AuthShell, { AuthError, authInputClass, authLinkClass, authPrimaryButtonClass } from "../AuthShell";
import { getSafeRedirect } from "@/lib/navigation/safeRedirect";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { LOGIN_AUTH_CODE_KEYS, LOGIN_AUTH_MESSAGE_KEYS, translateApiError, translateAuthApiError, translateAuthCode } from "@/lib/i18n/apiErrors";

export default function LoginClient() {
  const { t } = useTranslation();
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg("");

    const form = new FormData(e.currentTarget);
    const email = form.get("email")?.toString().trim() ?? "";
    const password = form.get("password")?.toString() ?? "";

    if (!email || !password) {
      setErrorMsg(t("Please enter your email address and password."));
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const redirect = params.get("redirect");

    setSubmitting(true);
    try {
      const { data, error } = await supabaseBrowser.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        console.error("Could not sign in", { code: error.code, status: error.status });
        setErrorMsg(
          translateAuthCode(error.code, t, LOGIN_AUTH_CODE_KEYS) ??
          (Object.hasOwn(LOGIN_AUTH_MESSAGE_KEYS, error.message)
            ? translateApiError(error.message, t, LOGIN_AUTH_MESSAGE_KEYS)
            : t("Could not log in. Please try again."))
        );
        return;
      }
      if (!data.session) {
        setErrorMsg(t("Could not establish a login session. Please try again."));
        return;
      }

      const sessionResponse = await fetch("/api/auth/callback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ session: data.session }),
      });
      const result: { error?: string } = await sessionResponse.json();
      if (!sessionResponse.ok) {
        setErrorMsg(result.error ? translateAuthApiError(result.error, t) : t("Could not synchronize your login. Please try again."));
        return;
      }
      router.replace(getSafeRedirect(redirect));
    } catch (loginError) {
      console.error("Could not complete login", loginError);
      setErrorMsg(t("Could not log in. Please check your connection and try again."));
    } finally {
      setSubmitting(false);
    }
  }


  return (
    <AuthShell title={t("Log in")} subtitle={t("Welcome back. Log in to pick up where you left off.")}>
      <form onSubmit={handleLogin} className="space-y-4">
        {errorMsg && <AuthError id="login-error">{errorMsg}</AuthError>}

        <FormField id="login-email" label={<AuthRequiredLabel text="Email address" />}>
          <input
            id="login-email"
            type="email"
            name="email"
            autoComplete="email"
            required
            disabled={submitting}
            aria-invalid={Boolean(errorMsg)}
            aria-describedby={errorMsg ? "login-error" : undefined}
            className={authInputClass}
          />
        </FormField>

        <FormField id="login-password" label={<AuthRequiredLabel text="Password" />}>
          <input
            id="login-password"
            type="password"
            name="password"
            autoComplete="current-password"
            required
            disabled={submitting}
            aria-invalid={Boolean(errorMsg)}
            aria-describedby={errorMsg ? "login-error" : undefined}
            className={authInputClass}
          />
        </FormField>

        <div className="text-right">
          <Link href="/auth/forgot" prefetch={false} className={authLinkClass}>
            {t("Forgot password?")}
          </Link>
        </div>

        <button type="submit" disabled={submitting} className={authPrimaryButtonClass}>
          {submitting ? t("Logging in…") : t("Log in")}
        </button>

        <p className="border-t border-white/10 pt-4 text-center text-sm text-white/65">
          {t("New to Batchlogg?")}{" "}
          <Link href="/auth/signup" prefetch={false} className={authLinkClass}>
            {t("Create new account")}
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

