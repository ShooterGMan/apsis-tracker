"use client";
import { useState } from "react";

/** Copies a prompt that picks the project back up in Claude Code or Antigravity. */
export function ResumeButton({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4">
      <button
        type="button" className="btn btn-primary"
        onClick={() => navigator.clipboard.writeText(prompt).then(() => { setCopied(true); setTimeout(() => setCopied(false), 4000); })}
      >
        {copied ? "Copied. Paste it into your coding tool" : "Copy resume prompt"}
      </button>
      <details className="mt-3 text-[15px]">
        <summary className="link inline-flex min-h-11 cursor-pointer list-none items-center text-muted">See the prompt</summary>
        <pre className="mt-1 max-h-80 overflow-auto rounded-lg border border-line p-3 font-sans text-[14px] whitespace-pre-wrap">{prompt}</pre>
      </details>
    </div>
  );
}
