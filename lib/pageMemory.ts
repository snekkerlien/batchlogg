// What a page last showed, so coming back shows it at once while the newest version is loaded.
// Only kept in this tab, for one account at a time, and gone after signing out or reloading.
let owner: string | undefined;
const pages = new Map<string, unknown>();

export function rememberPage(userId: string | undefined, page: string, content: unknown) {
  if (!userId) return;
  if (owner !== userId) pages.clear();
  owner = userId;
  pages.set(page, content);
}

export function recallPage<Content>(userId: string | undefined, page: string): Content | undefined {
  return userId && owner === userId ? (pages.get(page) as Content | undefined) : undefined;
}

export function forgetPages() {
  owner = undefined;
  pages.clear();
}
