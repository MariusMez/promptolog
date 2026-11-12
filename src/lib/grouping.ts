/**
 * Suggest projects for a batch of pasted prompts – offline, no AI.
 *
 * Each prompt becomes a bag of weighted keywords (rare words weigh more, and a
 * web site or repository mentioned by several prompts weighs most). Prompts are
 * then merged bottom-up while they stay similar enough (average-linkage
 * clustering). What ends up alone goes to the Inbox. The result is a starting
 * point that the import screen lets you correct.
 */
import { keywordsOf, sitesOf, stem } from "./keywords";
import { fold, uniqueName, words } from "./text";
import { INBOX } from "./types";

export interface SuggestedGroup {
  name: string;
  /** Indexes into the input array, in their original order. */
  items: number[];
}

export interface GroupingOptions {
  /** 0–1. Higher = fewer, tighter groups. */
  threshold?: number;
  /** Project names that already exist: a group gets one of these names when it matches. */
  existingProjects?: string[];
}

const SITE_WEIGHT = 3;
const NEIGHBOUR_BONUS = 0.04;
const DEFAULT_THRESHOLD = 0.14;

interface Doc {
  weights: Map<string, number>;
  surfaces: Map<string, string>;
  siteLabels: Map<string, string>;
}

function buildDocs(texts: string[]): Doc[] {
  const raw = texts.map((text) => {
    const counts = new Map<string, number>();
    const surfaces = new Map<string, string>();
    const siteLabels = new Map<string, string>();
    for (const { term, surface } of keywordsOf(text)) {
      counts.set(term, (counts.get(term) ?? 0) + 1);
      if (!surfaces.has(term)) surfaces.set(term, surface);
    }
    for (const site of sitesOf(text)) {
      const term = "@" + site.key;
      counts.set(term, SITE_WEIGHT);
      siteLabels.set(term, site.label);
    }
    return { counts, surfaces, siteLabels };
  });

  const df = new Map<string, number>();
  for (const { counts } of raw) for (const term of counts.keys()) df.set(term, (df.get(term) ?? 0) + 1);

  const n = texts.length;
  return raw.map(({ counts, surfaces, siteLabels }) => {
    const weights = new Map<string, number>();
    let norm = 0;
    for (const [term, count] of counts) {
      const seenIn = df.get(term) ?? 1;
      if (seenIn < 2) continue; // a word used by one prompt only cannot link two prompts
      const idf = Math.log(1 + n / seenIn);
      const w = (term.startsWith("@") ? count : 1 + Math.log(count)) * idf;
      weights.set(term, w);
      norm += w * w;
    }
    norm = Math.sqrt(norm) || 1;
    for (const [term, w] of weights) weights.set(term, w / norm);
    return { weights, surfaces, siteLabels };
  });
}

function cosine(a: Doc, b: Doc): number {
  const [small, large] = a.weights.size < b.weights.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [term, w] of small.weights) {
    const other = large.weights.get(term);
    if (other) dot += w * other;
  }
  return dot;
}

/** Average-linkage agglomerative clustering on a similarity matrix. */
export function cluster(sim: Float64Array, n: number, threshold: number): number[][] {
  let clusters: number[][] = Array.from({ length: n }, (_, i) => [i]);
  // between[a][b] = average similarity between clusters a and b
  let between: number[][] = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => sim[a * n + b]));

  for (;;) {
    let best = threshold;
    let pair: [number, number] | null = null;
    for (let a = 0; a < clusters.length; a++) {
      for (let b = a + 1; b < clusters.length; b++) {
        if (between[a][b] >= best) {
          best = between[a][b];
          pair = [a, b];
        }
      }
    }
    if (!pair) break;
    const [a, b] = pair;
    const sizeA = clusters[a].length;
    const sizeB = clusters[b].length;
    const merged = [...clusters[a], ...clusters[b]].sort((x, y) => x - y);
    const row = clusters.map((_, c) => (between[a][c] * sizeA + between[b][c] * sizeB) / (sizeA + sizeB));
    const keep = clusters.map((_, c) => c).filter((c) => c !== a && c !== b);
    clusters = [...keep.map((c) => clusters[c]), merged];
    between = [...keep.map((c) => [...keep.map((d) => between[c][d]), row[c]]), [...keep.map((c) => row[c]), 0]];
  }
  return clusters;
}

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

function nameFor(items: number[], docs: Doc[], existing: string[]): string {
  // 1. A site or repository shared by at least half of the group names it.
  const siteCount = new Map<string, number>();
  for (const i of items) for (const term of docs[i].siteLabels.keys()) siteCount.set(term, (siteCount.get(term) ?? 0) + 1);
  const topSite = [...siteCount].sort((a, b) => b[1] - a[1])[0];
  if (topSite && topSite[1] * 2 >= items.length) {
    for (const i of items) {
      const label = docs[i].siteLabels.get(topSite[0]);
      if (label) return matchExisting(capitalise(label), existing);
    }
  }
  // 2. Otherwise the word most of its prompts share (two words when a second one is just as widespread).
  const score = new Map<string, { total: number; count: number; surface: string }>();
  for (const i of items) {
    for (const [term, w] of docs[i].weights) {
      if (term.startsWith("@")) continue;
      const entry = score.get(term) ?? { total: 0, count: 0, surface: docs[i].surfaces.get(term) ?? term };
      entry.total += w;
      entry.count += 1;
      score.set(term, entry);
    }
  }
  const ranked = [...score.values()]
    .filter((e) => e.count >= Math.min(2, items.length))
    .sort((a, b) => b.count - a.count || b.total - a.total);
  if (ranked.length === 0) return "Group";
  const top = ranked.filter((e, i) => i === 0 || (i === 1 && e.count === ranked[0].count)).map((e) => e.surface.toLowerCase());
  return matchExisting(capitalise(top.join(" ")), existing);
}

/** "Serveurs" and "serveur" are the same project: compare names without case, accents or plural. */
const nameKey = (name: string) => words(fold(name)).map(stem).join(" ");

/** Reuse an existing project's exact name when the suggestion means the same. */
function matchExisting(name: string, existing: string[]): string {
  const wanted = nameKey(name);
  const firstWord = wanted.split(" ")[0];
  return (
    existing.find((p) => nameKey(p) === wanted) ??
    existing.find((p) => p !== INBOX && nameKey(p) === firstWord) ??
    name
  );
}

export function suggestGroups(texts: string[], options: GroupingOptions = {}): SuggestedGroup[] {
  const n = texts.length;
  if (n === 0) return [];
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  const existing = options.existingProjects ?? [];
  const docs = buildDocs(texts);

  const sim = new Float64Array(n * n);
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      let s = cosine(docs[a], docs[b]);
      if (s > 0 && b === a + 1) s += NEIGHBOUR_BONUS; // prompts written one after the other often belong together
      sim[a * n + b] = sim[b * n + a] = s;
    }
  }

  const clusters = cluster(sim, n, threshold);
  const groups: SuggestedGroup[] = [];
  const loose: number[] = [];
  const taken: string[] = [INBOX];
  for (const items of clusters.sort((a, b) => b.length - a.length || a[0] - b[0])) {
    if (items.length < 2) {
      loose.push(...items);
      continue;
    }
    const suggested = nameFor(items, docs, existing);
    // Two groups may not share a name, but a group may take the name of an existing project.
    const name = taken.some((t) => t === suggested) ? uniqueName(suggested, taken) : suggested;
    taken.push(name);
    groups.push({ name, items });
  }
  if (loose.length) groups.push({ name: INBOX, items: loose.sort((a, b) => a - b) });
  return groups;
}
