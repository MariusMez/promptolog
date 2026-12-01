import { keywordsOf } from "./keywords";
import type { Tag } from "./tags";
import { fold, titleOf, words } from "./text";
import type { Prompt } from "./types";

/* Folded text is cached per prompt object; edited prompts are new objects, so the cache stays correct. */
const foldedBody = new WeakMap<Prompt, string>();
const haystack = (p: Prompt) => {
  let text = foldedBody.get(p);
  if (text === undefined) {
    text = fold(p.body) + "\n" + fold(p.project);
    foldedBody.set(p, text);
  }
  return text;
};

/** The query as folded words: "Éclipse TOTALE" → ["eclipse", "totale"]. */
export function queryTerms(query: string): string[] {
  return [...new Set(words(query))];
}

/**
 * Prompts containing every word of the query (accents and case ignored, partial words allowed),
 * in their text, the name of their project or the labels of their tags: pass the tags of the library for those.
 * Title matches come first, then the most recent prompts.
 */
export function searchPrompts(prompts: Prompt[], query: string, tags: Tag[] = []): Prompt[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return [];
  // Not in the cache of a prompt: a tag that is renamed changes no prompt. Few prompts have a tag.
  const labels = new Map(tags.map((tag) => [tag.id, fold(tag.label)]));
  const hits: { prompt: Prompt; score: number }[] = [];
  for (const prompt of prompts) {
    let text = haystack(prompt);
    for (const id of prompt.tags) {
      if (labels.has(id)) text += "\n" + labels.get(id);
    }
    if (!terms.every((t) => text.includes(t))) continue;
    const title = fold(titleOf(prompt.body, 400));
    let score = 0;
    for (const t of terms) {
      if (title.includes(t)) score += 10;
      if (new RegExp(`(^|[^\\p{L}\\p{N}])${t}`, "u").test(text)) score += 2;
    }
    hits.push({ prompt, score });
  }
  return hits
    .sort((a, b) => b.score - a.score || b.prompt.created.localeCompare(a.prompt.created))
    .map((h) => h.prompt);
}

export interface Segment {
  text: string;
  hit: boolean;
}

/** Split `text` into plain and matching segments, so the list can highlight what was found. */
export function highlight(text: string, terms: string[]): Segment[] {
  if (terms.length === 0 || text === "") return [{ text, hit: false }];
  // Fold character by character, remembering where each folded character came from.
  let folded = "";
  const origin: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const f = fold(text[i]);
    folded += f;
    for (let k = 0; k < f.length; k++) origin.push(i);
  }
  const marked = new Uint8Array(text.length);
  for (const term of terms) {
    for (let at = folded.indexOf(term); at !== -1; at = folded.indexOf(term, at + term.length)) {
      for (let k = at; k < at + term.length; k++) marked[origin[k]] = 1;
    }
  }
  const segments: Segment[] = [];
  for (let i = 0; i < text.length; ) {
    const hit = marked[i] === 1;
    let j = i;
    while (j < text.length && (marked[j] === 1) === hit) j++;
    segments.push({ text: text.slice(i, j), hit });
    i = j;
  }
  return segments;
}

/** A one-line excerpt of the body around the first match (or its beginning when the match is in the title). */
export function excerpt(body: string, terms: string[], max = 180): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const folded = fold(flat);
  let first = -1;
  if (folded.length === flat.length) {
    for (const t of terms) {
      const at = folded.indexOf(t);
      if (at !== -1 && (first === -1 || at < first)) first = at;
    }
  }
  if (first <= max * 0.6) return flat.length > max ? flat.slice(0, max - 1).trimEnd() + "…" : flat;
  const start = Math.max(0, first - 50);
  const cut = flat.slice(start, start + max - 2);
  return "…" + cut.trimStart() + (start + max - 2 < flat.length ? "…" : "");
}

/* ---------- "did I already write this?" ---------- */

const keywordSets = new WeakMap<Prompt, Set<string>>();
const keywordSet = (p: Prompt) => {
  let set = keywordSets.get(p);
  if (!set) {
    set = new Set(keywordsOf(p.body).map((k) => k.term));
    keywordSets.set(p, set);
  }
  return set;
};

/**
 * Other prompts that share most of their vocabulary with `prompt`.
 * Both need at least `minWords` distinct keywords, so short notes do not trigger it.
 */
export function findSimilar(prompt: Prompt, prompts: Prompt[], minWords = 5, minOverlap = 0.6): Prompt[] {
  const mine = keywordSet(prompt);
  if (mine.size < minWords) return [];
  const found: { prompt: Prompt; overlap: number }[] = [];
  for (const other of prompts) {
    if (other.uid === prompt.uid) continue;
    const theirs = keywordSet(other);
    if (theirs.size < minWords) continue;
    const [small, large] = mine.size <= theirs.size ? [mine, theirs] : [theirs, mine];
    let shared = 0;
    for (const term of small) if (large.has(term)) shared++;
    const overlap = shared / small.size;
    if (overlap >= minOverlap) found.push({ prompt: other, overlap });
  }
  return found
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 3)
    .map((f) => f.prompt);
}
