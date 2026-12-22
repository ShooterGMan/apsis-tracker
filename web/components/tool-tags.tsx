import { toolInfo, toolsByRecent } from "@/lib/tools";

/** The coding tools a project was worked on with, most recent first. The dot is only a marker; the name carries it. */
export function ToolTags({ tools, max = 3, className = "" }: { tools?: Record<string, string>; max?: number; className?: string }) {
  const ids = toolsByRecent(tools);
  if (!ids.length) return null;
  const shown = ids.slice(0, max), more = ids.length - shown.length;
  return (
    <span className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>
      {shown.map((id) => <ToolTag key={id} id={id} />)}
      {more > 0 && <span>+{more}</span>}
    </span>
  );
}

export function ToolTag({ id }: { id: string }) {
  const t = toolInfo(id);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="size-2 shrink-0 rounded-[3px]" style={{ background: t.hue }} aria-hidden />
      {t.label}
    </span>
  );
}
