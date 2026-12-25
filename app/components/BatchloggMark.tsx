/** The Batchlogg bottle in one colour, for paper. */
export default function BatchloggMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="148 8 274 540" className={className}>
      <g fill="none" stroke="currentColor" strokeWidth="13">
        <rect x="264" y="20" width="42" height="72" rx="14" />
        <path strokeWidth="10" d="M285 34v44" />
        <path strokeLinejoin="round" d="M259 146c0 62-99 54-99 134v190c0 38 30 66 66 66h117c36 0 66-28 66-66V280c0-80-99-72-99-134Z" />
      </g>
      <g fill="currentColor">
        <path d="M277 92h16v20h-16zM253 110h63a5 5 0 0 1 5 5v21h-73v-21a5 5 0 0 1 5-5z" />
        <path d="M178 352c84 0 104-40 162-40 20 0 36 4 51 9v149c0 28-22 48-48 48H226c-26 0-48-20-48-48z" />
      </g>
    </svg>
  );
}
