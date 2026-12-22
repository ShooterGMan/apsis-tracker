/** "git@github.com:Me/App.git" and "https://token@github.com/Me/App" both become "github.com/me/app". */
export function normaliseRepo(input: string | null | undefined): string | null {
  if (!input) return null;
  const m = input
    .trim()
    .replace(/^[a-z+]+:\/\//i, "")
    .replace(/^[^@/]*@/, "")
    .match(/^([\w.-]+\.[a-z]+)(?::\d+)?[:/]+([\w.~/-]+?)(?:\.git)?\/*$/i);
  if (!m || !m[2].includes("/")) return null;
  return `${m[1]}/${m[2]}`.toLowerCase().slice(0, 300);
}
