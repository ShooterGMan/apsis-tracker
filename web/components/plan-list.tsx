import type { PlanItem, Step } from "@/lib/types";

export function Check({ done, small }: { done: boolean; small?: boolean }) {
  return (
    <svg viewBox="0 0 20 20" className={`mt-0.5 ${small ? "size-4" : "size-5"}`} role="img" aria-label={done ? "Done" : "To do"}>
      <circle cx="10" cy="10" r="8.5" fill={done ? "var(--ink)" : "none"} stroke={done ? "var(--ink)" : "var(--muted)"} strokeWidth="1.5" />
      {done && <path d="m6 10.3 2.7 2.7L14 7.5" fill="none" stroke="var(--bg)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

const count = (steps: Step[]) => `${steps.filter((s) => s.done).length} of ${steps.length}`;

export function ProgressBar({ done, total }: { done: number; total: number }) {
  return (
    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
      <div className="h-full rounded-full bg-near" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
    </div>
  );
}

/** Plan items, with sub-steps indented under the item they belong to. */
export function PlanList({ items }: { items: PlanItem[] }) {
  return (
    <ul className="mt-4 grid gap-3">
      {items.map((i, n) => (
        <li key={n} className="grid grid-cols-[1.25rem_1fr] gap-x-3">
          <Check done={i.done || (!!i.steps?.length && i.steps.every((s) => s.done))} />
          <span className={`min-w-0 break-words ${i.done ? "text-muted" : ""}`}>
            {i.text}
            {!!i.steps?.length && <span className="ml-2 text-[13px] tabular-nums text-muted">{count(i.steps)}</span>}
          </span>
          {!!i.steps?.length && (
            <ul className="col-start-2 mt-2 grid gap-1.5">
              {i.steps.map((s, k) => (
                <li key={k} className="grid grid-cols-[1rem_1fr] gap-2.5 text-[15px]">
                  <Check done={s.done} small />
                  <span className={`min-w-0 break-words ${s.done ? "text-muted" : ""}`}>{s.text}</span>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}
