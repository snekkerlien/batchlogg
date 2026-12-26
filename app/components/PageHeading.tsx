import { ReactNode } from "react";
import SiteName from "./SiteName";

export default function PageHeading({
  title,
  subtitle,
  siteName = true,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Off for pages that belong to a business or a member's taps, or have their own line above the title. */
  siteName?: boolean;
}) {
  return (
    <header className="w-full min-w-0">
      {siteName && <SiteName className="mt-4 text-center" />}
      <h1 className={`${siteName ? "mt-2" : "mt-4"} break-words text-center text-[clamp(1.5rem,8vw,2.25rem)] font-bold leading-tight text-green-300 sm:text-4xl`}>
        {title}
      </h1>
      {subtitle != null && (
        <p className="mb-8 mt-3 break-words text-center text-white/70">{subtitle}</p>
      )}
    </header>
  );
}
