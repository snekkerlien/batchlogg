import Link from "next/link";
import AdminNotificationBadge from "./AdminNotificationBadge";

const ICONS = {
  users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6M18 14.5a6.5 6.5 0 0 1 3.5 5.5",
  star: "M12 3l2.7 5.7 6.3.8-4.6 4.3 1.2 6.2-5.6-3-5.6 3 1.2-6.2L3 9.5l6.3-.8L12 3z",
  shop: "M4 10v10h16V10M3 10l2-6h14l2 6zM9 20v-5h6v5",
  flag: "M5 21V4M5 4h12l-2 4 2 4H5",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.500-1-8-4-8-9V6zM9 12l2 2 4-4",
  lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3",
  bug: "M8 9a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0zM12 9v10M8 11H4M8 15H4M16 11h4M16 15h4M9 6 7 3M15 6l2-3",
  message: "M4 4h16v12h-9l-5 4v-4H4zM8 9h8M8 12h5",
  map: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14",
  switch: "M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7zM16 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  megaphone: "M4 10v4h3l9 4V6l-9 4zM19 9.500a4 4 0 0 1 0 5M8 14.500V19h3v-3",
  chart: "M4 3v18h17M8 17v-4M13 17V8M18 17v-7",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
};

type AdminTool = {
  href: string;
  title: string;
  text: string;
  icon: keyof typeof ICONS;
  /** What is waiting. Null when it could not be loaded. */
  count?: number | null;
};
export type AdminToolGroup = { title: string; tools: (AdminTool | false)[] };

/** The tools a staff member can use, with what is waiting for them on top. */
export default function AdminTools({ groups, complete }: { groups: AdminToolGroup[]; complete: boolean }) {
  const shown = groups
    .map(({ title, tools }) => ({ title, tools: tools.filter((tool): tool is AdminTool => tool !== false) }))
    .filter(({ tools }) => tools.length > 0);
  const waiting = shown.flatMap(({ tools }) => tools.filter((tool) => (tool.count ?? 0) > 0));

  return (
    <>
      <section aria-labelledby="admin-attention-heading" className="mb-10">
        <h2 id="admin-attention-heading" className="mb-3 text-lg font-semibold text-green-300">Needs attention</h2>
        {waiting.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {waiting.map((tool) => (
              <li key={tool.href}>
                <Link href={tool.href} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] py-1.5 pl-2 pr-4 text-sm transition hover:border-white/30 hover:bg-white/10">
                  <AdminNotificationBadge count={tool.count ?? 0} />
                  {tool.title}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-white/60">
            {complete ? "Nothing is waiting for you. Time for a brew." : "Nothing new in the counts that could be loaded."}
          </p>
        )}
      </section>

      <div className="grid items-start gap-x-6 gap-y-8 md:grid-cols-2">
        {shown.map(({ title, tools }) => (
          <section key={title} aria-labelledby={`admin-${title}`}>
            <h2 id={`admin-${title}`} className="mb-3 text-lg font-semibold text-green-300">{title}</h2>
            <ul className="divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.07] to-white/[0.02]">
              {tools.map((tool) => (
                <li key={tool.href}>
                  <Link href={tool.href} className="group flex min-h-16 items-center gap-4 px-4 py-3 transition hover:bg-white/[0.06]">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/30 text-green-300 transition group-hover:border-white/25">
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                        <path d={ICONS[tool.icon]} />
                      </svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{tool.title}</span>
                      <span className="block text-sm text-white/60">{tool.text}</span>
                    </span>
                    <AdminNotificationBadge count={tool.count ?? 0} />
                    <span aria-hidden="true" className="text-white/40 transition group-hover:translate-x-1 group-hover:text-white">›</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
