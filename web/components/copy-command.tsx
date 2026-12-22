"use client";
import { useState } from "react";

export function CopyCommand({ text, label = "Copy command" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl bg-surface p-4">
      <code className="block text-[15px] wrap-anywhere">{text}</code>
      <button type="button" className="btn btn-primary mt-4" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? "Copied" : label}</button>
    </div>
  );
}
