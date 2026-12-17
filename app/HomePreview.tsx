import type { ReactNode } from "react";
import TranslatedText from "./components/TranslatedText";

export type WorkflowStep = "plan" | "brew" | "improve";

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-white/10 bg-black/20 p-3">
      <dt className="text-xs font-medium uppercase tracking-wide text-white/50">
        <TranslatedText text={label} />
      </dt>
      <dd className="mt-1 font-semibold text-white">{children}</dd>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 className="mb-3 text-lg font-semibold text-green-300">
        <TranslatedText text={title} />
      </h3>
      {children}
    </>
  );
}

const malts = [
  { name: "Pale malt", ebc: 7, amount: "4.5 kg" },
  { name: "Munich malt", ebc: 18, amount: "0.5 kg" },
];

const stock = [
  {
    name: "Pale malt",
    category: "Malts",
    badge: "EBC 7",
    badgeClass: "border-orange-300/20 bg-orange-300/10 text-orange-100",
    amount: "12 kg",
    low: false,
  },
  {
    name: "Citra",
    category: "Hops",
    badge: "12%",
    badgeClass: "border-amber-300/20 bg-amber-300/10 text-amber-100",
    amount: "30 g",
    low: true,
  },
];

function PlanPreview() {
  return (
    <Card title="Recipe at a glance">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Metric label="Original gravity">1.052</Metric>
        <Metric label="Final gravity">1.012</Metric>
        <Metric label="ABV">5.2%</Metric>
      </dl>
      <h4 className="mb-2 mt-4 text-sm font-semibold text-white">
        <TranslatedText text="Malts" />
      </h4>
      <ul className="divide-y divide-white/10 rounded-lg border border-white/10 text-sm text-white/85">
        {malts.map((malt) => (
          <li key={malt.name} className="flex justify-between gap-4 px-3 py-2">
            <span>
              {malt.name}
              <span className="text-white/55"> · {malt.ebc} EBC</span>
            </span>
            <span className="shrink-0 font-medium">{malt.amount}</span>
          </li>
        ))}
      </ul>
      <h4 className="mb-2 mt-4 text-sm font-semibold text-white">
        <TranslatedText text="Inventory" />
      </h4>
      <ul className="grid gap-3 sm:grid-cols-2">
        {stock.map((item) => (
          <li key={item.name} className="rounded-xl border border-white/10 bg-zinc-900 p-3">
            <p className="font-semibold leading-tight">{item.name}</p>
            <p className="mt-1 text-xs text-white/60"><TranslatedText text={item.category} /></p>
            <span className={`mt-2 inline-block rounded-md border px-2 py-1 text-xs ${item.badgeClass}`}>{item.badge}</span>
            <div className="mt-2 flex items-center justify-between">
              <p className="font-bold">{item.amount}</p>
              <span className={`text-sm font-semibold ${item.low ? "text-amber-300" : "text-green-400"}`}>
                <TranslatedText text={item.low ? "Low stock" : "In stock"} />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const reminders = [
  { message: "Check gravity", when: "7 Dec 2026, 18:00", due: true },
  { message: "Add dry hops", when: "10 Dec 2026, 09:00", due: false },
];

function BrewPreview() {
  return (
    <Card title="Batch at a glance">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Metric label="Batch ID">12</Metric>
        <Metric label="Started">
          6 <TranslatedText text="days" /> <TranslatedText text="ago" />
        </Metric>
        <Metric label="Batch volume">20 L</Metric>
        <Metric label="Original gravity">1.052</Metric>
        <Metric label="Beer style">Pale Ale</Metric>
        <Metric label="Fermentation stage">
          <TranslatedText text="Primary fermentation" />
        </Metric>
      </dl>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <section className="rounded-lg border border-white/10 bg-black/20 p-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-white">
              <TranslatedText text="Fermentation graph" />
            </h4>
            <span className="text-xs text-white/50">SG</span>
          </div>
          <svg
            viewBox="0 0 240 88"
            className="mt-3 h-20 w-full"
            aria-hidden="true"
          >
            <path d="M24 8v62h200" fill="none" stroke="rgb(255 255 255 / 15%)" />
            <path d="M24 18 C52 25 61 39 85 43 S122 54 145 60 S190 65 224 68" fill="none" stroke="#86efac" strokeWidth="3" />
            <circle cx="224" cy="68" r="4" fill="#86efac" />
          </svg>
          <div className="flex justify-between text-xs text-white/55">
            <span>1.052</span>
            <span>1.010</span>
          </div>
        </section>
        <section className="rounded-lg border border-white/10 bg-black/20 p-3">
          <h4 className="text-sm font-semibold text-white">
            <TranslatedText text="Keg tracking" />
          </h4>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-sm text-white/70">Pale Ale</span>
            <span className="font-semibold text-green-200">18 L</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
            <span className="block h-full w-3/4 rounded-full bg-green-400" />
          </div>
          <p className="mt-2 text-xs text-white/55">
            42 <TranslatedText text="Pours remaining" />
          </p>
        </section>
      </div>
      <h4 className="mb-2 mt-4 text-sm font-semibold text-white">
        <TranslatedText text="Reminders" />
      </h4>
      <ul className="space-y-2">
        {reminders.map((reminder) => (
          <li key={reminder.message} className="rounded-lg bg-black/20 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm">{reminder.message}</p>
              {reminder.due && (
                <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
                  <TranslatedText text="Due" />
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-white/50">
              <TranslatedText text="Scheduled task" /> · {reminder.when}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const comparedBatches = ["Summer Pale Ale", "Autumn Amber"];
const comparisonRows = [
  { label: "Original gravity · target", values: ["1.052", "1.050"] },
  { label: "Original gravity · actual", values: ["1.054", "1.049"] },
  { label: "Final gravity", values: ["1.011", "1.012"] },
  { label: "ABV · actual", values: ["5.6%", "4.9%"] },
];

function ImprovePreview() {
  return (
    <Card title="Brewing insights">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Metric label="Batches logged">8</Metric>
        <Metric label="Finished batches">6</Metric>
        <Metric label="Average final ABV">5.4%</Metric>
        <Metric label="Average time to finish">
          24 <TranslatedText text="days" />
        </Metric>
        <Metric label="Average attenuation">76.8%</Metric>
        <Metric label="Average OG vs recipe">+0.002</Metric>
      </dl>
      <h4 className="mb-2 mt-4 text-sm font-semibold text-white">
        <TranslatedText text="Compare batches" />
      </h4>
      <div className="overflow-x-auto rounded-lg border border-white/10">
        <table className="w-full min-w-[20rem] text-left text-sm">
          <thead className="bg-black/25">
            <tr>
              <th scope="col" className="px-3 py-3 font-medium text-white/55">
                <TranslatedText text="Measurement" />
              </th>
              {comparedBatches.map((batch) => (
                <th key={batch} scope="col" className="px-3 py-3 font-semibold text-green-200">{batch}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {comparisonRows.map((row) => (
              <tr key={row.label} className="border-t border-white/10">
                <th scope="row" className="px-3 py-2.5 font-medium text-white/65">
                  <TranslatedText text={row.label} />
                </th>
                {row.values.map((value, index) => (
                  <td key={comparedBatches[index]} className="px-3 py-2.5 text-white/85">{value}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default function HomePreview({ step }: { step: WorkflowStep }) {
  return (
    <div
      className="mx-auto mt-4 w-full max-w-xl rounded-xl border border-white/10 bg-white/5 p-5 text-left shadow-lg shadow-black/30"
      aria-hidden="true"
    >
      <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3 text-xs text-white/50">
        <span><TranslatedText text="Product preview" /></span>
        <span>Batchlogg</span>
      </div>
      {step === "plan" && <PlanPreview />}
      {step === "brew" && <BrewPreview />}
      {step === "improve" && <ImprovePreview />}
    </div>
  );
}
