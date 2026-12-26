/** The small line above a page title. */
export default function SiteName({ className = "" }: { className?: string }) {
  return (
    <p className={`text-xs font-semibold uppercase tracking-[0.2em] text-green-300 sm:text-sm ${className}`}>
      Batchlogg
    </p>
  );
}
