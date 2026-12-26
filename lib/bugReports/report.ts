import { cleanAddress, cleanText } from "./clean";

export const BUG_COMMENT_MAX_LENGTH = 2000;
export const BUG_REPORT_MAX_BYTES = 60_000;
export const BUG_MAX_STEPS = 50;

export type BugKind = "crash" | "site-crash" | "not-found";
export type BugStep = { at: string; kind: "page" | "click" | "save" | "request" | "error"; text: string };

export type BugDetails = {
  kind: BugKind;
  occurredAt: string;
  page: string;
  error: { name: string; message: string; stack: string; digest: string } | null;
  /** What happened on the site before the error, oldest first. */
  steps: BugStep[];
  app: { version: string; commit: string; type: string };
  device: Record<string, string>;
  /** Added by the server. */
  server?: { commit: string; error?: { message: string; stack: string } };
};

const KINDS: BugKind[] = ["crash", "site-crash", "not-found"];
const STEP_KINDS = ["page", "click", "save", "request", "error"];
const DEVICE_FIELDS = ["browser", "window", "screen", "touch", "language", "timeZone", "online", "openFor", "cameFrom"];

const record = (value: unknown) =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
// Postgres can't save the null character.
const text = (value: unknown, max: number) =>
  typeof value === "string" ? cleanText(value.replaceAll("\u0000", "").slice(0, max * 2)).slice(0, max) : "";
const time = (value: unknown) => {
  const date = new Date(typeof value === "string" ? value : NaN);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
};

/** Only keeps what a report should hold. Null when it is not a report. */
export function parseBugDetails(value: unknown): BugDetails | null {
  const input = record(value);
  const kind = KINDS.find((item) => item === input.kind);
  const occurredAt = time(input.occurredAt);
  if (!kind || !occurredAt || typeof input.page !== "string") return null;

  const error = record(input.error);
  const app = record(input.app);
  const device = record(input.device);
  return {
    kind,
    occurredAt,
    page: cleanAddress(input.page.slice(0, 1000)).slice(0, 500),
    error: input.error
      ? {
          name: text(error.name, 100),
          message: text(error.message, 2000),
          stack: text(error.stack, 8000),
          digest: text(error.digest, 100),
        }
      : null,
    steps: (Array.isArray(input.steps) ? input.steps : []).slice(-BUG_MAX_STEPS).flatMap((item) => {
      const step = record(item);
      const at = time(step.at);
      const stepKind = STEP_KINDS.find((name) => name === step.kind) as BugStep["kind"] | undefined;
      return at && stepKind ? [{ at, kind: stepKind, text: text(step.text, 500) }] : [];
    }),
    app: { version: text(app.version, 30), commit: text(app.commit, 40), type: text(app.type, 40) },
    device: Object.fromEntries(
      DEVICE_FIELDS.map((field) => [field, text(device[field], 400)]).filter(([, content]) => content)
    ),
  };
}

/** Pages with different ids are the same page. */
export function pagePattern(page: string): string {
  return page
    .split("?")[0]
    .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, "[id]")
    .replace(/^\/members\/[^/]+/, "/members/[username]");
}

/** Equal for reports about the same problem, also when they come from different versions. */
export function problemOf(details: BugDetails): string {
  if (details.kind === "not-found") return `not-found ${pagePattern(details.page)}`;
  const message = details.server?.error?.message || details.error?.message || "";
  const name = details.error?.name ?? "";
  return [
    name,
    message
      .split("\n")[0]
      .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, "[id]")
      .replace(/\d+/g, "#"),
    pagePattern(details.page),
  ].join(" | ");
}

export function bugTitle(details: BugDetails): string {
  if (details.kind === "not-found") return `Page not found: ${pagePattern(details.page)}`;
  return (
    details.server?.error?.message ||
    [details.error?.name, details.error?.message].filter(Boolean).join(": ") ||
    "Unknown error"
  ).split("\n")[0].slice(0, 300);
}

const DEVICE_LABELS: Record<string, string> = {
  browser: "Browser",
  window: "Window",
  screen: "Screen",
  touch: "Touch screen",
  language: "Language",
  timeZone: "Time zone",
  online: "Online",
  openFor: "Page open for",
  cameFrom: "Came from",
};

/** The whole report as text, for the person who sends it and for copying in the admin panel. */
export function describeBug(details: BugDetails, comment?: string | null): string {
  const { error, server, app, device, steps } = details;
  const crashed = new Date(details.occurredAt).getTime();
  const lines = [
    bugTitle(details),
    "",
    `Page: ${details.page}`,
    `Time: ${details.occurredAt}`,
    `Version: ${[app.version, app.commit].filter(Boolean).join(" ")} (${app.type})`,
  ];
  if (server?.commit && server.commit !== app.commit) lines.push(`Server version: ${server.commit}`);
  if (error?.digest) lines.push(`Error code: ${error.digest}`);
  for (const [field, content] of Object.entries(device)) lines.push(`${DEVICE_LABELS[field] ?? field}: ${content}`);
  if (comment) lines.push("", "Comment:", comment);
  if (steps.length > 0) {
    lines.push("", "Before the error:");
    for (const step of steps) {
      const seconds = Math.max(0, Math.round((crashed - new Date(step.at).getTime()) / 1000));
      lines.push(`- ${seconds} s before, ${step.kind}: ${step.text}`);
    }
  }
  if (server?.error) lines.push("", "Error on the server:", server.error.stack || server.error.message);
  if (error?.stack) lines.push("", "Error in the browser:", error.stack);
  return lines.join("\n");
}
