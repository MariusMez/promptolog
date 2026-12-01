/**
 * Tags: a label and a colour, to sort the prompts of a project by kind ("bug", "idea", "doc").
 * The tags are those of the whole library (see `TAGS_FILE` in library.ts); a prompt holds the ids of its own.
 * Everything here is pure: the library reads and writes, the app shows.
 */
import { fold } from "./text";
import type { Prompt } from "./types";

/**
 * The colours a tag can have, by name. What each one looks like is a variable of the theme, `--tag-<name>`
 * in styles.css: a tag stays readable when the theme changes.
 */
export const TAG_COLORS = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "gray"] as const;
export type TagColor = (typeof TAG_COLORS)[number];

export interface Tag {
  /** What the prompts hold. It never changes, so that renaming a tag touches no prompt, and is never given twice. */
  id: string;
  label: string;
  color: TagColor;
}

const LONGEST_LABEL = 40;

const isColor = (value: unknown): value is TagColor => TAG_COLORS.includes(value as TagColor);

/** A label as it is kept: on one line, without spaces around it. */
export function cleanTagLabel(label: string): string {
  return label.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, LONGEST_LABEL).trim();
}

/** The tags a file holds, leaving out what is not one. A colour this version does not know is shown in gray. */
export function parseTags(raw: unknown): Tag[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { tags?: unknown }).tags) ? (raw as { tags: unknown[] }).tags : [];
  const tags: Tag[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const { id, label, color } = item as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || typeof label !== "string") continue;
    const clean = cleanTagLabel(label);
    if (clean === "" || tags.some((tag) => tag.id === id)) continue;
    tags.push({ id, label: clean, color: isColor(color) ? color : "gray" });
  }
  return tags;
}

/** The label to give a tag, or an error that says why not: empty, or the name of another tag. */
function freeLabel(tags: Tag[], label: string, except?: string): string {
  const clean = cleanTagLabel(label);
  if (!clean) throw new Error("Give the tag a name.");
  const taken = tags.find((tag) => tag.id !== except && fold(tag.label) === fold(clean));
  if (taken) throw new Error(`A tag named “${taken.label}” already exists.`);
  return clean;
}

/** An id no tag has. Random, and not the next number: the id of a deleted tag must not come back. */
function freeId(tags: Tag[], random: () => number): string {
  for (;;) {
    const id = "t" + random().toString(36).slice(2, 8).padEnd(6, "0");
    if (!tags.some((tag) => tag.id === id)) return id;
  }
}

/** `tags` with one more. Throws with a readable message when the label is empty or taken. */
export function withTag(tags: Tag[], label: string, color: TagColor, random: () => number = Math.random): Tag[] {
  return [...tags, { id: freeId(tags, random), label: freeLabel(tags, label), color }];
}

/** `tags` with another label for one of them. Throws as `withTag` does. */
export function withLabel(tags: Tag[], id: string, label: string): Tag[] {
  const clean = freeLabel(tags, label, id);
  return tags.map((tag) => (tag.id === id ? { ...tag, label: clean } : tag));
}

export function withColor(tags: Tag[], id: string, color: TagColor): Tag[] {
  return tags.map((tag) => (tag.id === id ? { ...tag, color } : tag));
}

/** `tags` with one of them at another place: `index` is the one it has in the list that is returned. */
export function withTagAt(tags: Tag[], id: string, index: number): Tag[] {
  const tag = tags.find((other) => other.id === id);
  if (!tag) return tags;
  const rest = tags.filter((other) => other.id !== id);
  const at = Math.max(0, Math.min(rest.length, index));
  return [...rest.slice(0, at), tag, ...rest.slice(at)];
}

/** The colour offered for a new tag: the first one that the fewest tags have. */
export function nextColor(tags: Tag[]): TagColor {
  const used = (color: TagColor) => tags.filter((tag) => tag.color === color).length;
  return TAG_COLORS.reduce((best, color) => (used(color) < used(best) ? color : best));
}

/** The tags of a prompt, in the order of the library's. An id that names no tag is passed over. */
export function tagsOf(prompt: Pick<Prompt, "tags">, tags: Tag[]): Tag[] {
  return prompt.tags.length === 0 ? [] : tags.filter((tag) => prompt.tags.includes(tag.id));
}

/** How many of these prompts have each tag, by tag id. */
export function tagCounts(prompts: Pick<Prompt, "tags">[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const prompt of prompts) {
    for (const id of prompt.tags) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
