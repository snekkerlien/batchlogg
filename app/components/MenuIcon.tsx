const PATHS: Record<string, string[]> = {
  "/dashboard": ["M4 3h5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z", "M15 3h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z", "M15 12h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z", "M4 15h5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z"],
  "/batch-history": ["M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3", "M8 14h8"],
  "/my-recipes": ["M5 4a2 2 0 0 1 2-2h12v18H7a2 2 0 0 0-2 2V4z", "M9 7h6M9 11h6"],
  "/calendar": ["M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M3 10h18M8 3v4M16 3v4"],
  "/inventory": ["M3 8l9-5 9 5v8l-9 5-9-5V8z", "M3 8l9 5 9-5M12 13v8"],
  "/taproom": ["M6 8h10v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8z", "M16 11h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2M6 8a3 3 0 0 1 3-4 3 3 0 0 1 5 0 2 2 0 0 1 2 4"],
  "/shopping-list": ["M3 4h2l2.5 11h10L20 7H6", "M9 19.5a.5.5 0 1 0 0 .1M17 19.5a.5.5 0 1 0 0 .1"],
  "/abv-tools": ["M6 2h12a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z", "M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15v3M8 18.5h.01M12 18.5h.01"],
  "/brew-insights": ["M4 3v18h17", "M8 17v-4M13 17V8M18 17v-7"],
  "/brew-days": ["M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M2.5 20a6.5 6.5 0 0 1 13 0M18 8v6M15 11h6"],
  "/notes": ["M5 3h14v12l-6 6H5V3z", "M13 21v-6h6M9 8h6M9 12h3"],
  "/kegs": ["M6 4h12v3l1 2v6l-1 2v3H6v-3l-1-2V9l1-2V4z", "M5 9h14M5 15h14M10 4V2h4v2"],
  "/recipes": ["M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2z", "M12 6v14"],
  "/community/friends": ["M12 20s-8-4.5-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.5 12 20 12 20z"],
  "/community/messages": ["M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z", "M3.5 6.5 12 13l8.5-6.5"],
  "/community/forum": ["M4 4h16v12h-9l-5 4v-4H4V4z", "M8 9h8M8 12h5"],
  "/members": ["M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6M18 14.5a6.5 6.5 0 0 1 3.5 5.5"],
  "/business": ["M12 3l2.7 5.7 6.3.8-4.6 4.3 1.2 6.2-5.6-3-5.6 3 1.2-6.2L3 9.5l6.3-.8L12 3z"],
  "/games": ["M12 4 2 9l10 5 10-5-10-5z", "M6 11v5c2 2 4 3 6 3s4-1 6-3v-5M22 9v6"],
};

export default function MenuIcon({ href, className = "h-5 w-5" }: { href: string; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>
      {(PATHS[href] ?? []).map((path) => <path key={path} d={path} />)}
    </svg>
  );
}
