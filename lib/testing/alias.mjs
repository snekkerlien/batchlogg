import { existsSync } from "node:fs";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);

// Lets a test open a TypeScript file that has "@/" imports: import this file first, and then use
// `await import(...)` for the TypeScript file.
registerHooks({
  resolve(specifier, context, nextResolve) {
    // Next.js is the one that finds this file without its ending.
    if (specifier === "next/headers") return nextResolve("next/headers.js", context);
    if (!specifier.startsWith("@/")) return nextResolve(specifier, context);
    const path = [".ts", ".tsx", "/index.ts"].map((ending) => new URL(specifier.slice(2) + ending, root)).find((url) => existsSync(url));
    return nextResolve(path?.href ?? specifier, context);
  },
});
