"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-start justify-center gap-5 px-5">
      <h1 className="text-3xl font-semibold">This page didn’t load</h1>
      <p className="text-muted">Try again in a moment.</p>
      <button className="btn btn-primary" onClick={reset}>Try again</button>
    </main>
  );
}
