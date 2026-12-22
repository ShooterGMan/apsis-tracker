import Link from "next/link";

export function Mark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <g transform="rotate(-24 16 16)">
        <ellipse cx="16" cy="16" rx="13" ry="8" fill="none" stroke="var(--far)" strokeWidth="1.6" />
        <circle cx="9" cy="16" r="3.4" fill="var(--near)" />
        <circle cx="29" cy="16" r="2.2" fill="var(--ink)" />
      </g>
    </svg>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-5 pb-20 sm:px-8">
      <header className="flex items-center justify-between py-5">
        <Link href="/" className="flex min-h-11 items-center gap-2.5 font-display text-lg font-semibold"><Mark /> Apsis</Link>
        <nav className="flex items-center gap-5 text-[15px] text-muted">
          <Link href="/week" className="flex min-h-11 items-center hover:text-ink">This week</Link>
          <Link href="/settings" className="flex min-h-11 items-center hover:text-ink">Settings</Link>
        </nav>
      </header>
      <main>{children}</main>
    </div>
  );
}
