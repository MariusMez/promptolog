import type { CSSProperties, ReactNode } from "react";
import { highlight } from "../lib/search";
import type { Tag, TagColor } from "../lib/tags";
import type { Prompt } from "../lib/types";

/** Where a prompt stands: kept to be copied again and again, waiting to be used, or used. */
export type Status = "reusable" | "to-use" | "used";

/** A reusable prompt is listed as such whatever its used date. */
export const statusOf = (prompt: Prompt): Status => (prompt.pinned ? "reusable" : prompt.usedAt ? "used" : "to-use");

/** Arrow that comes round = reusable. Hollow ring = still to use. Check = used. Shape carries the meaning, not only colour. */
export function StatusMark({ status }: { status: Status }) {
  return status === "reusable" ? (
    <svg className="mark reusable" viewBox="0 0 14 14" aria-label="Reusable" role="img">
      <path
        d="M11.3 8.6a4.5 4.5 0 1 1-1.1-4.7l2.1 2M12.3 2.7v3.2H9.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ) : status === "used" ? (
    <svg className="mark used" viewBox="0 0 14 14" aria-label="Used" role="img">
      <path d="M2.5 7.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg className="mark to-use" viewBox="0 0 14 14" aria-label="To use" role="img">
      <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

export function CopyIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10.5 3.2v-.1c0-.6-.5-1.1-1.1-1.1H3.6c-.6 0-1.1.5-1.1 1.1v5.8c0 .6.5 1.1 1.1 1.1h.1" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Gives what it is set on the colour of a tag, as `--tag`: a variable of the theme, which the tag follows. */
export const tagColor = (color: TagColor) => ({ "--tag": `var(--tag-${color})` }) as CSSProperties;

/** Text with the search words highlighted. */
export function Marked({ text, terms }: { text: string; terms: string[] }): ReactNode {
  if (terms.length === 0) return text;
  return highlight(text, terms).map((segment, i) => (segment.hit ? <mark key={i}>{segment.text}</mark> : segment.text));
}

/** A tag as it is shown on a prompt: its label on its colour, after a dot of that colour. `terms` are the search words. */
export function TagChip({ tag, terms = [] }: { tag: Tag; terms?: string[] }) {
  return (
    <span className="tag" style={tagColor(tag.color)}>
      <Marked text={tag.label} terms={terms} />
    </span>
  );
}
