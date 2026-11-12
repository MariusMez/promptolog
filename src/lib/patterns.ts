/**
 * Spot the prompts of a paste that were written several times with the same wording – offline, no AI.
 *
 * "Écris une issue pour … dans le dépôt …", pasted with another subject each time, is one wording: a prompt
 * worth keeping as reusable. This compares wording, not subject, which makes it different from `suggestGroups`
 * (same subject, any words) and from `findSimilar` (same keywords, in any order).
 *
 * 1. Each prompt becomes a sequence of words. What usually changes from one use to the next (URLs, paths and
 *    file names, numbers, quoted text, code) becomes a "slot": slots are equal to each other, whatever they hold.
 * 2. A run of three words found in at least `MIN_SEEN` prompts is recurring wording. Prompts are grouped when
 *    they share most of their recurring runs; what a prompt is alone to say does not count against it.
 * 3. The pattern of a group is what all its prompts say, in order, found by aligning them two at a time on
 *    their longest common runs. `…` stands where they differ.
 * 4. A pattern is kept when it is long enough: `MIN_WORDS` words at least, that are most of what a typical prompt
 *    of the group says. A wording of three words has to be nearly all of it (`SHORT_SHARE`), one of `LONG` words
 *    or more half of it (`MIN_SHARE`). The patterns found in the most prompts come first.
 *
 * Tuned on a library of 5,000 prompts typed in a terminal, where the same error message pasted three times is the
 * main false alarm: a long run of common words is no proof of a wording, which is why the share is what counts.
 */
import { cluster } from "./grouping";
import { fold } from "./text";

export interface Pattern {
  /** The common wording, with `…` where the prompts differ. */
  text: string;
  /** Indexes into the input array, in their original order. */
  items: number[];
}

export interface PatternOptions {
  /** How many prompts must share a wording. */
  minSeen?: number;
  /** How many words the common wording must have. */
  minWords?: number;
}

const MIN_SEEN = 3;
const MIN_WORDS = 3;
/** The part of a typical prompt that the common wording has to be: for a wording of `MIN_WORDS` words, and of `LONG` or more. */
const SHORT_SHARE = 0.75;
const MIN_SHARE = 0.5;
const LONG = 8;
/** Two prompts are linked when they share this part of their recurring runs. */
const LINK = 0.5;
const RUN = 3;
/** A piece of common wording between two parts that change has at least this many words: "de", alone, is chance. */
const MIN_PIECE = 2;
/** A longer prompt is compared on its beginning and its end: a wording that comes back is seldom in the middle of a long text. */
const HEAD = 300;
const TAIL = 100;

const SLOT = "…";

interface Token {
  /** What is compared: the word without case, accents or the punctuation around it, or `SLOT`. */
  key: string;
  /** As written. */
  text: string;
  /** The white space before it. */
  before: string;
  /** For a slot: what stands for it when the prompts differ there, and the loose punctuation that follows it. */
  blank?: string;
  after?: string;
}

/** In this order: a code block, inline code, quoted text, a web address, anything else up to the next space. */
const ATOM = /(```[\s\S]*?```)|(`[^`\n]+`)|("[^"\n]+"|“[^”\n]+”|«[^»]+»|'[^'\n]+'(?![\p{L}\p{N}]))|(https?:\/\/\S+)|(\S+)/gu;

const AROUND = /^[("'[{<«“]+|[)"'\]}>»”.,;:!?…]+$/g;
const EXTENSION = /^[A-Za-z][A-Za-z0-9]{0,4}$/;

/** `src/lib/text.ts`, `~/Documents`, `C:\temp`, `README.md`: where a file is, or its name. */
function isPath(word: string): boolean {
  const separators = word.match(/[\\/]/g)?.length ?? 0;
  if (separators > 0) {
    return /^(~|\.{1,2})?[\\/]/.test(word) || /^[A-Za-z]:\\/.test(word) || separators > 1 || /\.[A-Za-z0-9]{1,5}$/.test(word);
  }
  const parts = word.split(".");
  // "e.g" and "N.B" are not file names.
  return parts.length > 1 && /^[\w-]+(\.[\w-]+)+$/.test(word) && EXTENSION.test(parts[parts.length - 1]) && parts.some((part) => part.length > 1);
}

/** `user_id`, `findPatterns`, `save()`, `--force`: a name out of some code. */
const isCode = (word: string) =>
  /[\p{L}\p{N}]_[\p{L}\p{N}]/u.test(word) || /\p{Ll}\p{Lu}/u.test(word) || /\w\(.*\)$/.test(word) || /^--?[A-Za-z][\w-]*$/.test(word);

/** The words of a prompt, in order, with a slot for each thing that usually changes. */
function tokensOf(text: string): Token[] {
  const tokens: Token[] = [];
  // Punctuation that stands alone before the first word: it goes with that word.
  let lead: string | null = null;
  let end = 0;
  for (const found of text.matchAll(ATOM)) {
    const raw = found[0];
    const before = text.slice(end, found.index);
    end = found.index + raw.length;
    const last = tokens[tokens.length - 1];
    let token: Token;
    if (found[1] || found[4]) token = { key: SLOT, text: raw, before, blank: SLOT };
    else if (found[2]) token = { key: SLOT, text: raw, before, blank: "`…`" };
    else if (found[3]) token = { key: SLOT, text: raw, before, blank: raw[0] + SLOT + raw[raw.length - 1] };
    else {
      const core = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      if (core === "") {
        // Punctuation that stands alone (" : " in French, "-" at the start of a line) goes with the word before it.
        if (!last) lead = lead === null ? raw : lead + before + raw;
        else if (last.key === SLOT) last.after = (last.after ?? "") + before + raw;
        else last.text += before + raw;
        continue;
      }
      const word = raw.replace(AROUND, "");
      const changes = /^v?\d/i.test(core) || /https?:\/\//.test(raw) || isPath(word) || isCode(word);
      token = changes ? { key: SLOT, text: raw, before, blank: SLOT } : { key: fold(core).replace(/’/g, "'"), text: raw, before };
    }
    if (lead !== null) {
      token = { ...token, text: lead + before + token.text, before: "" };
      lead = null;
    }
    // Two slots in a row are one: "12 34" changes as a whole.
    if (last && last.key === SLOT && token.key === SLOT && !last.after) {
      last.text += before + token.text;
      last.blank = SLOT;
    } else {
      tokens.push(token);
    }
  }
  return tokens;
}

const isWord = (key: string) => key !== SLOT && key[0] !== "\u0000";

/** What two sequences have in common, as runs: the one with the most words first, then the same on each side of it. */
function commonRuns(a: string[], b: string[]): [inA: number, inB: number, length: number][] {
  const found: [number, number, number][] = [];
  // For the runs that end at each place of `b`, on this row of `a` and on the one before: their length, and their words.
  let length = new Int32Array(b.length + 1);
  let words = new Int32Array(b.length + 1);
  let lengthBefore = new Int32Array(b.length + 1);
  let wordsBefore = new Int32Array(b.length + 1);
  const search = (aFrom: number, aTo: number, bFrom: number, bTo: number) => {
    if (aFrom >= aTo || bFrom >= bTo) return;
    let best: [number, number, number] = [0, 0, 0];
    let bestWords = 0;
    lengthBefore.fill(0, bFrom, bTo + 1);
    wordsBefore.fill(0, bFrom, bTo + 1);
    for (let i = aFrom; i < aTo; i++) {
      length.fill(0, bFrom, bTo + 1);
      words.fill(0, bFrom, bTo + 1);
      for (let j = bFrom; j < bTo; j++) {
        if (a[i] !== b[j]) continue;
        length[j + 1] = lengthBefore[j] + 1;
        words[j + 1] = wordsBefore[j] + (isWord(a[i]) ? 1 : 0);
        if (words[j + 1] > bestWords || (words[j + 1] === bestWords && length[j + 1] > best[2])) {
          bestWords = words[j + 1];
          best = [i - length[j + 1] + 1, j - length[j + 1] + 1, length[j + 1]];
        }
      }
      [length, lengthBefore] = [lengthBefore, length];
      [words, wordsBefore] = [wordsBefore, words];
    }
    if (bestWords < MIN_PIECE) return;
    search(aFrom, best[0], bFrom, best[1]);
    found.push(best);
    search(best[0] + best[2], aTo, best[1] + best[2], bTo);
  };
  search(0, a.length, 0, b.length);
  return found;
}

/** A token of the common wording. */
interface Piece {
  token: Token;
  /** How many prompts say something else between the piece before and this one. */
  gaps: number;
  /** A slot that does not hold the same thing in every prompt. */
  varies: boolean;
}

interface Wording {
  pieces: Piece[];
  /** How many prompts go on after the last piece. */
  tails: number;
  /** How many prompts say it. */
  prompts: number;
}

/** What is left of a wording once a prompt more has to say it too. */
function shared(wording: Wording, tokens: Token[]): Wording {
  const pieces: Piece[] = [];
  let inWording = -1;
  let inPrompt = -1;
  // Where pieces are given up, every prompt so far had them: they all say something there that this one does not.
  const gapsAt = (was: number, a: number, b: number) => (a - inWording > 1 ? wording.prompts : was) + (b - inPrompt > 1 ? 1 : 0);
  for (const [a, b, length] of commonRuns(wording.pieces.map((piece) => piece.token.key), tokens.map((token) => token.key))) {
    for (let k = 0; k < length; k++) {
      const piece = wording.pieces[a + k];
      pieces.push({
        token: piece.token,
        gaps: gapsAt(piece.gaps, a + k, b + k),
        varies: piece.varies || (piece.token.key === SLOT && piece.token.text !== tokens[b + k].text),
      });
      inWording = a + k;
      inPrompt = b + k;
    }
  }
  return { pieces, tails: gapsAt(wording.tails, wording.pieces.length, tokens.length), prompts: wording.prompts + 1 };
}

/**
 * Whether `…` stands at a place where `count` of the prompts say something of their own: a quarter of them at least.
 * One prompt in twenty that starts with "ok, " does not make the wording start with `…`.
 */
const isGap = (count: number, wording: Wording) => count * 4 >= wording.prompts && count > 0;

/** The pieces between two gaps, as lists. */
function runsOf(wording: Wording): Piece[][] {
  const runs: Piece[][] = [];
  for (const piece of wording.pieces) {
    if (isGap(piece.gaps, wording) || runs.length === 0) runs.push([]);
    runs[runs.length - 1].push(piece);
  }
  return runs;
}

const wordsIn = (pieces: Piece[]) => pieces.filter((piece) => isWord(piece.token.key)).length;

/** Without the runs too short to be more than chance, once every prompt has been through. */
function tidied(wording: Wording): Wording {
  const pieces: Piece[] = [];
  // Whether a run was left out since the last one kept: every prompt says what it said.
  let leftOut = false;
  for (const run of runsOf(wording)) {
    if (wordsIn(run) < MIN_PIECE) {
      leftOut = true;
      continue;
    }
    pieces.push(leftOut ? { ...run[0], gaps: wording.prompts } : run[0], ...run.slice(1));
    leftOut = false;
  }
  return { ...wording, pieces, tails: leftOut ? wording.prompts : wording.tails };
}

/** The wording as text: as its shortest prompt wrote it, with `…` where the others differ. */
function textOf(wording: Wording): string {
  const parts: { text: string; before: string }[] = [];
  for (const piece of wording.pieces) {
    const { token } = piece;
    const gap = isGap(piece.gaps, wording);
    if (gap) parts.push({ text: SLOT, before: " " });
    // After a gap, the line breaks of the prompt are kept, not the space that led to what was left out.
    parts.push({
      text: (piece.varies ? (token.blank ?? SLOT) : token.text) + (token.after ?? ""),
      before: gap && !token.before.includes("\n") ? " " : token.before,
    });
  }
  if (isGap(wording.tails, wording)) parts.push({ text: SLOT, before: " " });
  let text = "";
  let previous = "";
  for (const part of parts) {
    if (part.text === SLOT && previous === SLOT) continue; // one `…` says it
    text += (text === "" ? "" : part.before) + part.text;
    previous = part.text;
  }
  return text;
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];

/**
 * The wordings that come back in `texts`: for each, what its prompts have in common and which prompts they are.
 * The one found in the most prompts comes first. A prompt is in one pattern at most.
 */
export function findPatterns(texts: string[], options: PatternOptions = {}): Pattern[] {
  const minSeen = Math.max(2, options.minSeen ?? MIN_SEEN);
  const minWords = options.minWords ?? MIN_WORDS;
  const all = texts.map(tokensOf);
  // What is compared of each prompt: all of it, or the two ends of a long one, with a token like no other between them.
  const compared = all.map((tokens, i) =>
    tokens.length <= HEAD + TAIL ? tokens : [...tokens.slice(0, HEAD), { key: `\u0000${i}`, text: "", before: " " }, ...tokens.slice(-TAIL)],
  );

  // The runs of three words, and the prompts each one is in.
  const seenIn = new Map<string, number[]>();
  compared.forEach((tokens, i) => {
    for (let at = 0; at + RUN <= tokens.length; at++) {
      const keys = tokens.slice(at, at + RUN).map((token) => token.key);
      if (keys.filter(isWord).length < 2 || keys.some((key) => key[0] === "\u0000")) continue;
      const run = keys.join(" ");
      const prompts = seenIn.get(run);
      if (!prompts) seenIn.set(run, [i]);
      else if (prompts[prompts.length - 1] !== i) prompts.push(i);
    }
  });

  // How many recurring runs each prompt has, and each pair of prompts shares.
  const recurring = new Array<number>(texts.length).fill(0);
  const sharedRuns = new Map<number, number>();
  for (const prompts of seenIn.values()) {
    if (prompts.length < minSeen) continue;
    for (let a = 0; a < prompts.length; a++) {
      recurring[prompts[a]]++;
      for (let b = a + 1; b < prompts.length; b++) {
        const pair = prompts[a] * texts.length + prompts[b];
        sharedRuns.set(pair, (sharedRuns.get(pair) ?? 0) + 1);
      }
    }
  }
  const likeness = (a: number, b: number) => {
    const both = sharedRuns.get(Math.min(a, b) * texts.length + Math.max(a, b)) ?? 0;
    return both / (recurring[a] + recurring[b] - both);
  };

  // Prompts linked to each other, directly or not, are looked at together: the others cannot be of their group.
  const root = texts.map((_, i) => i);
  const rootOf = (i: number): number => (root[i] === i ? i : (root[i] = rootOf(root[i])));
  for (const pair of sharedRuns.keys()) {
    const a = Math.floor(pair / texts.length);
    const b = pair % texts.length;
    if (likeness(a, b) >= LINK) root[rootOf(a)] = rootOf(b);
  }
  const linked = new Map<number, number[]>();
  texts.forEach((_, i) => linked.set(rootOf(i), [...(linked.get(rootOf(i)) ?? []), i]));

  const patterns: (Pattern & { words: number })[] = [];
  for (const prompts of linked.values()) {
    if (prompts.length < minSeen) continue;
    const size = prompts.length;
    const sim = new Float64Array(size * size);
    for (let a = 0; a < size; a++) for (let b = a + 1; b < size; b++) sim[a * size + b] = sim[b * size + a] = likeness(prompts[a], prompts[b]);
    for (const group of cluster(sim, size, LINK)) {
      if (group.length < minSeen) continue;
      const items = group.map((at) => prompts[at]);
      // From the shortest prompt, the closest to the wording alone, to the longest.
      const [first, ...others] = [...items].sort((a, b) => compared[a].length - compared[b].length || a - b);
      let wording: Wording = { pieces: compared[first].map((token) => ({ token, gaps: 0, varies: false })), tails: 0, prompts: 1 };
      for (const other of others) wording = shared(wording, compared[other]);
      wording = tidied(wording);

      const words = wordsIn(wording.pieces);
      if (words < minWords) continue;
      // The shorter the wording, the more of the prompt it has to be: "… le script de …" is in many prompts by chance.
      const share = median(items.map((i) => words / Math.max(1, all[i].filter((token) => isWord(token.key)).length)));
      const short = Math.max(0, LONG - words) / (LONG - MIN_WORDS);
      if (share < MIN_SHARE + (SHORT_SHARE - MIN_SHARE) * short) continue;
      // Written the same each time: as it was written, whatever its length.
      const same = items.every((i) => texts[i].trim() === texts[first].trim());
      patterns.push({ text: same ? texts[first].trim() : textOf(wording), items, words });
    }
  }
  return patterns
    .sort((a, b) => b.items.length - a.items.length || b.words - a.words || a.items[0] - b.items[0])
    .map(({ text, items }) => ({ text, items }));
}
