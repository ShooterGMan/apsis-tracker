import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-start justify-center gap-5 px-5">
      <h1 className="text-3xl font-semibold">There’s nothing here</h1>
      <p className="text-muted">The project may have been deleted.</p>
      <Link href="/" className="btn btn-primary">See your projects</Link>
    </main>
  );
}
