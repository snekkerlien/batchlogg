"use client";

import Image from "next/image";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { type Participant } from "./brewDayRoomShared";
import type { ReactNode } from "react";

export function Avatar({
  src,
  online,
  size = "md",
}: {
  src: string | null;
  online?: boolean;
  size?: "sm" | "md";
}) {
  const pixels = size === "sm" ? 32 : 44;
  const dimension = size === "sm" ? "h-8 w-8" : "h-11 w-11";
  return (
    <span className="relative inline-flex shrink-0">
      <Image
        src={src || "/default-avatar.webp"}
        alt=""
        width={pixels}
        height={pixels}
        sizes={`${pixels}px`}
        unoptimized
        className={`${dimension} rounded-full border-2 border-black/60 bg-black/40 object-cover`}
      />
      {online !== undefined && (
        <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5">
          {online && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#22c55e] opacity-60" />}
          <span className={`relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-black ${online ? "bg-[#22c55e]" : "bg-[#71717a]"}`} />
        </span>
      )}
    </span>
  );
}

export default function BrewCrew({ participants, children }: { participants: Participant[]; children?: ReactNode }) {
  const { t } = useTranslation();
  const joined = participants.filter((participant) => participant.status !== "invited");
  const onlineCount = joined.filter((participant) => participant.online).length;
  const sorted = [...participants].sort((a, b) =>
    Number(b.online) - Number(a.online) ||
    Number(b.status === "host") - Number(a.status === "host") ||
    a.username.localeCompare(b.username)
  );

  return (
    <section aria-labelledby="brew-crew-heading" className="rounded-xl border border-white/10 bg-black/60 p-4 backdrop-blur-md sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id="brew-crew-heading" className="text-sm font-semibold uppercase tracking-widest text-green-300">
          {t("Brew crew")}
        </h2>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-green-200" aria-live="polite">
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${onlineCount > 0 ? "animate-pulse bg-[#22c55e]" : "bg-[#71717a]"}`} />
          {t("{count} here now").replace("{count}", String(onlineCount))}
        </p>
      </div>
      <ul className="space-y-3">
        {sorted.map((participant) => (
          <li
            key={participant.user_id}
            className={`flex items-center gap-3 ${participant.status === "invited" ? "opacity-50" : ""}`}
          >
            <Avatar src={participant.avatar_url} online={participant.status === "invited" ? undefined : participant.online} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-white">
                {participant.username}
                {participant.status === "host" && <span aria-hidden="true"> 👑</span>}
              </span>
              <span className="block text-xs text-white/50">
                {participant.status === "host"
                  ? t("Host")
                  : participant.status === "accepted"
                    ? t("Joined")
                    : t("Invited")}
                {participant.status !== "invited" && (
                  <>
                    {" · "}
                    <span className={participant.online ? "text-[#4ade80]" : "text-[#a1a1aa]"}>
                      {participant.online ? t("Online") : t("Away")}
                    </span>
                  </>
                )}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}
