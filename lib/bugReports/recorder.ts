import { isDesktopApp } from "@/lib/desktopApp";
import { siteText } from "@/lib/i18n/messages";
import { cleanAddress, cleanText } from "./clean";
import { describeClick } from "./clicks";
import { BUG_MAX_STEPS, parseBugDetails, type BugDetails, type BugKind, type BugStep } from "./report";

// The last things that happened on the site. They stay in the tab, and only leave the browser if the
// visitor sends a bug report.
const STORAGE_KEY = "batchlogg-last-steps";
// Sent by every page by itself. Only interesting when they fail.
const BACKGROUND = /^POST \/api\/(analytics|auth\/callback) worked$/;
const steps: BugStep[] = [];
let started = false;

function add(kind: BugStep["kind"], text: string) {
  const last = steps[steps.length - 1];
  const step = { at: new Date().toISOString(), kind, text: cleanText(text).slice(0, 500) };
  if (!step.text || (last?.kind === kind && last.text === step.text)) return;
  steps.push(step);
  if (steps.length > BUG_MAX_STEPS) steps.shift();
}

// Pages that save the same thing again and again by themselves would push out everything else.
function addSave(text: string) {
  if (BACKGROUND.test(text)) return;
  for (let index = steps.length - 1; index >= 0; index--) {
    const { kind, text: earlier } = steps[index];
    if (kind === "click" || kind === "page") break;
    if (kind === "save" && earlier === text) return;
  }
  add("save", text);
}

// Some links load the whole page again, which empties the memory.
function keepStepsBetweenPages() {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]");
    if (Array.isArray(saved)) steps.unshift(...(saved as BugStep[]));
  } catch {
    // Without storage, a report only has the steps on this page.
  }
  window.addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(steps));
    } catch {
      // The same.
    }
  });
}

function describe(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value !== "object" || value === null || !("message" in value)) return "";
  const { name, message, code } = value as { name?: unknown; message: unknown; code?: unknown };
  return [name, code, message].filter((part) => typeof part === "string" && part).join(": ");
}

export function recordPage(href: string) {
  add("page", cleanAddress(href));
}

export function startBugRecorder() {
  if (started || typeof window === "undefined") return;
  started = true;
  keepStepsBetweenPages();

  // Before the page's own handlers, so the click comes first also when it leads to an error.
  document.addEventListener("click", (event) => {
    if (event.target instanceof Element) add("click", describeClick(event.target, siteText, window.location.origin));
  }, true);

  const logError = console.error;
  console.error = (...values: unknown[]) => {
    logError(...values);
    add("error", values.map(describe).filter(Boolean).join(" "));
  };
  window.addEventListener("error", (event) => add("error", describe(event.error) || event.message));
  window.addEventListener("unhandledrejection", (event) => add("error", describe(event.reason)));

  const send = window.fetch;
  window.fetch = async function recordedFetch(input, init) {
    const href = input instanceof Request ? input.url : String(input);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const request = () => {
      const url = new URL(href, window.location.href);
      // Other sites are only named, and Supabase questions can hold what someone searched for.
      return `${method} ${url.origin === window.location.origin ? cleanAddress(url.href) : `${url.hostname}${url.pathname}`}`;
    };
    try {
      const response = await send.call(window, input, init);
      if (response.status >= 400) {
        const step = `${request()} answered ${response.status}`;
        void response.clone().json()
          .then((body) => describe(body) || (typeof body?.error === "string" ? body.error : ""))
          .catch(() => "")
          .then((message) => add("request", message ? `${step}: ${message}` : step));
      } else if (method !== "GET" && method !== "HEAD") {
        addSave(cleanText(`${request()} worked`));
      }
      return response;
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        try {
          add("request", `${request()} failed: ${describe(error)}`);
        } catch {
          // The request itself was wrong. Whoever made it gets the error below.
        }
      }
      throw error;
    }
  };
}

function appType() {
  if (isDesktopApp()) return "Desktop app";
  return window.matchMedia("(display-mode: standalone)").matches ? "Installed web app" : "Browser";
}

export function createBugDetails(kind: BugKind, error?: Error & { digest?: string }): BugDetails | null {
  return parseBugDetails({
    kind,
    occurredAt: new Date().toISOString(),
    page: window.location.href,
    error: error && { name: error.name, message: error.message, stack: error.stack, digest: error.digest },
    steps,
    app: {
      version: process.env.NEXT_PUBLIC_APP_VERSION,
      commit: process.env.NEXT_PUBLIC_APP_COMMIT,
      type: appType(),
    },
    device: {
      browser: navigator.userAgent,
      window: `${window.innerWidth} x ${window.innerHeight}`,
      screen: `${window.screen.width} x ${window.screen.height}, scale ${window.devicePixelRatio}`,
      touch: navigator.maxTouchPoints > 0 ? "Yes" : "No",
      language: `${document.documentElement.lang} (browser: ${navigator.language})`,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      online: navigator.onLine ? "Yes" : "No",
      openFor: `${Math.round(performance.now() / 1000)} s`,
      cameFrom: document.referrer ? cleanText(document.referrer.split("?")[0]) : "",
    },
  });
}
