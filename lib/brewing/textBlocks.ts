export type TextBlock =
  | { kind: "text"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "numbers"; items: { number: number; text: string }[] }
  | { kind: "bullets"; items: string[] };

const NUMBERED = /^\s*(\d{1,3})[.)]\s+(\S.*)$/;
const BULLET = /^\s*[-*•–]\s+(\S.*)$/;

/** Splits "1. Mash, 2. Boil, 3. Chill" on one line into its steps, or returns null when it isn't a list. */
function splitInlineList(line: string) {
  // After punctuation any number can start a step. After a space only "2. Boil" does, and not
  // "2. addition", since numbers with a dot are also used for dates and ordinals.
  const marker = /(^|[,;:.!?]\s+|\s+(?=\d{1,2}[.)]\s+\p{Lu}))(\d{1,2})[.)]\s+(?=\S)/gu;
  const found: { number: number; start: number; end: number }[] = [];
  for (const match of line.matchAll(marker)) {
    if (Number(match[2]) !== found.length + 1) continue;
    found.push({ number: found.length + 1, start: match.index + match[1].length, end: match.index + match[0].length });
  }
  if (found.length < 2) return null;
  return {
    intro: line.slice(0, found[0].start).trim(),
    items: found.map(({ number, end }, index) => ({
      number,
      text: line.slice(end, found[index + 1]?.start).trim().replace(index + 1 < found.length ? /[,;]$/ : /$^/, ""),
    })),
  };
}

/** Finds lists and headings in what a brewer has written, so they can be shown as such. */
export function textBlocks(text: string): TextBlock[] {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const blocks: TextBlock[] = [];
  let paragraph: string[] = [];
  // The numbered list that can still get more steps, also after an empty line.
  let list: { number: number; text: string }[] | null = null;
  const endParagraph = () => {
    if (paragraph.length) blocks.push({ kind: "text", text: paragraph.join("\n") });
    paragraph = [];
  };
  const continuesLater = (from: number, number: number) =>
    lines.slice(from).some((line) => Number(NUMBERED.exec(line)?.[1]) === number);

  lines.forEach((line, index) => {
    if (!line.trim()) {
      endParagraph();
      return;
    }
    const inline = splitInlineList(line.trim());
    if (inline) {
      if (inline.intro) paragraph.push(inline.intro);
      endParagraph();
      blocks.push({ kind: "numbers", items: inline.items });
      list = null;
      return;
    }
    const numbered = NUMBERED.exec(line);
    if (numbered) {
      const item = { number: Number(numbered[1]), text: numbered[2].trim() };
      if (list && item.number === list[list.length - 1].number + 1) {
        list.push(item);
        return;
      }
      if (item.number === 1 || continuesLater(index + 1, item.number + 1)) {
        endParagraph();
        list = [item];
        blocks.push({ kind: "numbers", items: list });
        return;
      }
    }
    const bullet = BULLET.exec(line);
    // More about a step stays with it, as long as the next step comes later.
    if (list && continuesLater(index + 1, list[list.length - 1].number + 1)) {
      list[list.length - 1].text += `\n${bullet ? `• ${bullet[1].trim()}` : line.trim()}`;
      return;
    }
    list = null;
    if (bullet) {
      endParagraph();
      const last = blocks[blocks.length - 1];
      if (last?.kind === "bullets" && lines[index - 1]?.trim()) last.items.push(bullet[1].trim());
      else blocks.push({ kind: "bullets", items: [bullet[1].trim()] });
      return;
    }
    paragraph.push(line.trim());
  });
  endParagraph();

  return blocks.map((block, index) => {
    const next = blocks[index + 1]?.kind;
    const isHeading = block.kind === "text" && block.text.length <= 60 && /^[^\n]+:$/.test(block.text) &&
      (next === "numbers" || next === "bullets");
    return isHeading ? { kind: "heading", text: block.text } : block;
  });
}

/** Steps that are saved one by one, as one numbered text. */
export function numberedSteps(steps: unknown): string {
  const filled = (Array.isArray(steps) ? steps : [])
    .filter((step): step is string => typeof step === "string" && Boolean(step.trim()))
    .map((step) => step.trim().replace(/^\d{1,3}[.)]\s+/, ""));
  return filled.map((step, index) => `${index + 1}. ${step}`).join("\n");
}
