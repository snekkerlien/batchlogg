// Cloudflare Worker compatible knowledge loader
// No fs, no path, no dynamic imports — everything is bundled statically
// Only add text we wrote ourselves or have permission to use: this repository is public.

import commonKnowledge from "./commonKnowledge.js";
import knowledge_mal from "./knowledge_mal.js";
import meadHoneytoWaterRatio from "./meadHoneytoWaterRatio.js";

export async function loadKnowledge() {
  return `
${commonKnowledge}

${knowledge_mal}

${meadHoneytoWaterRatio}
`.trim();
}
