import { cleanAddress } from "./clean";

const CLICKABLE = "a[href], button, summary, [role=button], [role=tab], [role=menuitem], [role=option], [role=switch]";

function textsIn(element: Element): string[] {
  const texts = [element.getAttribute("aria-label"), element.getAttribute("title"), element.textContent];
  // An icon, a number or a name can stand beside the text of the button.
  const collect = (node: Node) => node.childNodes.forEach((child) => {
    if (child.nodeType === 3) texts.push(child.nodeValue);
    else collect(child);
  });
  collect(element);
  return texts.flatMap((text) => text?.trim() || []);
}

/**
 * What was pressed, or an empty text. `siteText` gives the English text for the site's own texts, and
 * nothing for others: names and messages written by members must not end up in a report.
 */
export function describeClick(target: Element, siteText: (text: string) => string | undefined, origin: string): string {
  const element = target.closest(CLICKABLE);
  if (!element) return "";
  const name = textsIn(element).map(siteText).find(Boolean);
  const href = element.getAttribute("href");
  const label = name ? `"${name}"` : href === null ? "a button without a known name" : "a link";
  if (href === null) return label;
  try {
    const url = new URL(href, origin);
    if (url.origin === origin) return `${label} to ${cleanAddress(url.href)}`;
    return `${label} to ${url.hostname || url.protocol}`;
  } catch {
    return label;
  }
}
