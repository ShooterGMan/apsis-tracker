/** What a share sheet sends, as one line: the text, with the title and link added when they aren't already in it. */
export function sharedText(title: string, text: string, url: string) {
  const words = [title && !text.includes(title) ? (text ? `${title} —` : title) : "", text, url && !text.includes(url) ? url : ""];
  return words.filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 500);
}
