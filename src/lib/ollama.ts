/**
 * Optional helpers that use a local Ollama server (https://ollama.com).
 * Nothing leaves the machine. When Ollama is not running, the app hides these
 * features and falls back to keyword grouping.
 *
 * API used: GET /api/tags, POST /api/chat (non-streaming, without thinking, with
 * a JSON schema in `format` for structured answers).
 */
import type { SuggestedGroup } from "./grouping";
import { cleanProjectName, fold } from "./text";
import { INBOX } from "./types";

export const OLLAMA_URL = "http://127.0.0.1:11434";

/** `fetch`, injected so the Tauri HTTP plugin (no CORS) or a test double can be used. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Names of the installed models that can chat (embedding-only models are left out). */
export async function listModels(fetchFn: FetchLike, signal?: AbortSignal): Promise<string[]> {
  const response = await fetchFn(`${OLLAMA_URL}/api/tags`, { signal });
  if (!response.ok) throw new Error(`Ollama answered ${response.status}`);
  const data = (await response.json()) as { models?: { name?: string }[] };
  return (data.models ?? [])
    .map((m) => m.name ?? "")
    .filter((name) => name !== "" && !/embed|bge-|minilm/i.test(name))
    .sort((a, b) => a.localeCompare(b));
}

/** What the app asks a model to do. Each can let the model think first, or not: see `Thinking`. */
export const OLLAMA_TASKS = ["review", "challenge", "improve", "group", "tidy"] as const;
export type OllamaTask = (typeof OLLAMA_TASKS)[number];

/**
 * The tasks for which the model may think before answering. None by default:
 * thinking makes a model several times slower, for little gain on answers this short.
 */
export type Thinking = Record<OllamaTask, boolean>;

interface ChatRequest {
  model: string;
  system: string;
  user: string;
  /** JSON schema the answer must follow. */
  format?: object;
  temperature?: number;
  /** Let the model think first, when it is one that does. Otherwise it is asked not to. */
  think?: boolean;
  signal?: AbortSignal;
}

/** What `improvePrompt`, `reviewPrompt`, `challengePrompt` and `tidyPattern` accept beside the prompt. */
export interface AskOptions {
  think?: boolean;
  signal?: AbortSignal;
}

/** What Ollama says about a request it refused, or its status when it says nothing. */
async function problemOf(response: Response): Promise<string> {
  let detail = "";
  try {
    detail = ((await response.json()) as { error?: string }).error ?? "";
  } catch {
    /* no JSON body */
  }
  return detail || `Ollama answered ${response.status}`;
}

export async function chat(fetchFn: FetchLike, request: ChatRequest): Promise<string> {
  const ask = (extra: object) =>
    fetchFn(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: request.signal,
      body: JSON.stringify({
        model: request.model,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
        stream: false,
        ...extra,
        ...(request.format ? { format: request.format } : {}),
        options: { temperature: request.temperature ?? 0, num_ctx: 8192 },
      }),
    });
  // Without the field, a model does as it usually does, which is to think when it can.
  let response = await ask(request.think ? {} : { think: false });
  if (!response.ok) {
    const problem = await problemOf(response);
    // A model or a server may not accept that field. When that can be the reason, ask once more without it.
    if (request.think || (response.status !== 400 && !/think/i.test(problem))) throw new Error(problem);
    response = await ask({});
    if (!response.ok) throw new Error(await problemOf(response));
  }
  const data = (await response.json()) as { message?: { content?: string } };
  return data.message?.content ?? "";
}

/** A text on one line, cut when it is long: enough for a model to tell what a prompt is about. */
const shorten = (text: string, max = 500) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max) + "…" : flat;
};

/** What a model wrote in a field, on one line and without a list marker. Not a text: nothing. */
const oneLine = (value: unknown) =>
  typeof value === "string"
    ? value
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^(?:[-*•]|\d+[.)])\s+/, "")
    : "";

/* ---------- improve a prompt ---------- */

const IMPROVE_SYSTEM = `You improve prompts that a developer is about to give to an AI assistant.
Rewrite the prompt so it is clear, complete and unambiguous: fix spelling and grammar, state the goal first, then the context, then the constraints and the expected result.
Keep every fact, name, URL, file path, number and code snippet exactly as written. Do not invent requirements. Do not answer or carry out the prompt.
Write in the same language as the original prompt.
Return only the rewritten prompt as plain text, with no introduction, no commentary and no Markdown formatting.`;

/** An answer without the code fence a model sometimes puts around it. */
const plainText = (answer: string) =>
  answer
    .trim()
    .replace(/^```[a-z]*\n([\s\S]*?)\n```$/i, "$1")
    .trim();

export async function improvePrompt(fetchFn: FetchLike, model: string, text: string, options: AskOptions = {}): Promise<string> {
  return plainText(await chat(fetchFn, { model, system: IMPROVE_SYSTEM, user: text, temperature: 0.2, ...options }));
}

/* ---------- say what is missing from a prompt ---------- */

const REVIEW_SYSTEM = `You review a prompt that a developer is about to give to an AI assistant.
Find what the assistant would have to guess: what is ambiguous or absent about the goal, the context, the constraints or the expected result.
Return three to five short questions to the author, one sentence each, most important first. Ask only what changes the answer the assistant would give.
Write the questions in the same language as the prompt.
Questions only: do not answer or carry out the prompt, do not rewrite it, do not give advice.
When the prompt is already clear and complete, return an empty list.`;

const REVIEW_FORMAT = {
  type: "object",
  properties: { questions: { type: "array", items: { type: "string" } } },
  required: ["questions"],
};

/** The most questions shown, whatever the model returns. */
const MAX_QUESTIONS = 5;

/**
 * Ask a local model what an AI would have to guess to carry out this prompt.
 * Returns short questions in the language of the prompt, or an empty list when
 * nothing is missing. The prompt itself is never rewritten.
 */
export async function reviewPrompt(fetchFn: FetchLike, model: string, text: string, options: AskOptions = {}): Promise<string[]> {
  const answer = await chat(fetchFn, { model, system: REVIEW_SYSTEM, user: text, format: REVIEW_FORMAT, temperature: 0.2, ...options });
  let listed: unknown;
  try {
    listed = (JSON.parse(answer) as { questions?: unknown } | null)?.questions;
  } catch {
    /* not JSON: reported below, since an empty list would read as "nothing is missing" */
  }
  if (!Array.isArray(listed)) throw new Error("The model did not answer with a list of questions.");
  const questions: string[] = [];
  for (const item of listed) {
    // One line each, without the "- " or "1. " a model sometimes adds.
    const question = oneLine(item);
    if (question && !questions.includes(question)) questions.push(question);
  }
  return questions.slice(0, MAX_QUESTIONS);
}

/** `body` followed by the questions as a list, for the author to answer in their own words. */
export function withQuestions(body: string, questions: string[]): string {
  if (questions.length === 0) return body;
  const list = questions.map((q) => `- ${q}`).join("\n");
  const text = body.trimEnd();
  return text ? `${text}\n\n${list}` : list;
}

/* ---------- challenge the idea behind a prompt ---------- */

/*
 * After the /office-hours command of gstack (https://github.com/garrytan/gstack): its premise challenge, its
 * forcing questions and its rules against flattery. That command is a conversation, with one question at a time,
 * a search and a design document at the end; a local model asked once can only open it. So this is the first
 * push: the premises, a position, and the one thing to do next. The author answers in the prompt.
 */
const CHALLENGE_SYSTEM = `You challenge the idea behind a prompt that a developer is about to give to an AI assistant, as a demanding partner does in office hours: the problem is understood before anything is built.
The prompt asks for something to be built, changed or decided. Do not judge how it is written. Judge whether it asks for the right thing.
Find its premises: what it takes for granted without evidence. Look at these, and keep only the ones that apply:
- The problem: is it the right one? Would another framing give a much simpler or more useful result?
- Doing nothing: is the pain real and observed, or imagined? What exists already that partly solves it?
- The person: who exactly needs this, and what do they do today instead? "Users" is not a person.
- The scope: is this the narrowest version that is useful this week, or a platform built before one feature has proved itself?
- The words: a term nobody could measure, such as "seamless", "better" or "modern".
Return two to four premises, the most damaging first. For each one, "premise" states what is assumed in one short sentence, as a plain statement that does not begin with "The prompt assumes", and "push" pushes back in one or two sentences that end with the question the author has to answer.
Then "verdict": your position on the idea in one sentence, with the evidence that would change your mind. And "next": the one concrete thing to do before sending this prompt. An action, not a strategy.
Be direct, and take a position on every point. Never write "interesting", "you might consider" or "that could work". Challenge the strongest reading of the prompt, not a weak one. Use only what the prompt says: do not invent facts about the project or its users.
When the prompt is a small, well-defined task that leaves nothing to challenge, such as fixing a typo or renaming a variable, return an empty list of premises, an empty verdict and an empty next.
Write every field in the language the prompt is written in, even when it quotes words of another language: a prompt in French is challenged in French.
Do not answer or carry out the prompt, and do not rewrite it.`;

const CHALLENGE_FORMAT = {
  type: "object",
  properties: {
    premises: {
      type: "array",
      items: {
        type: "object",
        properties: { premise: { type: "string" }, push: { type: "string" } },
        required: ["premise", "push"],
      },
    },
    verdict: { type: "string" },
    next: { type: "string" },
  },
  required: ["premises", "verdict", "next"],
};

/** The most premises shown, whatever the model returns. */
const MAX_PREMISES = 4;

/** Something the prompt takes for granted, and what is said against it: one or two sentences that end with a question. */
export interface Premise {
  premise: string;
  push: string;
}

export interface Challenge {
  /** Empty when the prompt leaves nothing to challenge: `verdict` and `next` are empty too. */
  premises: Premise[];
  /** Where the model stands on the idea, in a sentence. */
  verdict: string;
  /** The one thing to do before the prompt is sent. */
  next: string;
}

/**
 * Ask a local model to challenge what a prompt asks for, not how it is written: `reviewPrompt` is for that.
 * The answer is in the language of the prompt, and the prompt itself is never rewritten.
 */
export async function challengePrompt(fetchFn: FetchLike, model: string, text: string, options: AskOptions = {}): Promise<Challenge> {
  const answer = await chat(fetchFn, { model, system: CHALLENGE_SYSTEM, user: text, format: CHALLENGE_FORMAT, temperature: 0.2, ...options });
  const parsed = ((): { premises?: unknown; verdict?: unknown; next?: unknown } | null => {
    try {
      return JSON.parse(answer);
    } catch {
      return null; // not JSON: reported below, since an empty list would read as "nothing to challenge"
    }
  })();
  const listed = parsed?.premises;
  if (!parsed || !Array.isArray(listed)) throw new Error("The model did not answer with a list of premises.");
  const premises: Premise[] = [];
  for (const item of listed as ({ premise?: unknown; push?: unknown } | null)[]) {
    const premise = oneLine(item?.premise);
    const push = oneLine(item?.push);
    // A premise with nothing said against it is not a challenge.
    if (push && !premises.some((p) => p.push === push)) premises.push({ premise, push });
  }
  // Premises the model listed and none that can be shown: not the same as having nothing to say.
  if (premises.length === 0 && listed.length > 0) throw new Error("The model did not answer with a list of premises.");
  // A position on nothing would only be an opinion on the prompt.
  if (premises.length === 0) return { premises, verdict: "", next: "" };
  return { premises: premises.slice(0, MAX_PREMISES), verdict: oneLine(parsed.verdict), next: oneLine(parsed.next) };
}

/**
 * `body` followed by what was said against each premise, for the author to answer. The premise comes first:
 * "Nothing shows it. Who complained?" says nothing once the panel is closed.
 */
export function withChallenge(body: string, challenge: Challenge): string {
  return withQuestions(
    body,
    challenge.premises.map((p) => (p.premise ? `${p.premise} ${p.push}` : p.push)),
  );
}

/* ---------- tidy a wording found in several prompts ---------- */

const TIDY_SYSTEM = `You are given a prompt template that a developer reuses with AI assistants, and some of the prompts it was found in.
The template is the wording those prompts have in common. Each "…" marks a place where they differ: the part the developer changes at each use.
Tidy the template so that it reads as one complete prompt: fix spelling, grammar, capitalisation and punctuation.
Keep each "…" where it is, and keep the meaning. Never put the content of one example in place of a "…": it stands for what changes.
One exception: a "…" at the very beginning or the very end of the template can go when the examples only differ there by a few words of the same meaning. Write the simplest of those words in its place.
Do not add requirements, and do not answer or carry out the prompt.
Write in the same language as the template.
Return only the tidied template as plain text, with no introduction, no commentary and no Markdown formatting.`;

/** How many of its prompts the model is shown with a wording, and how much of each. */
const TIDY_EXAMPLES = 5;
const TIDY_EXAMPLE_LENGTH = 400;

const changingParts = (text: string) => text.match(/…/g)?.length ?? 0;

/**
 * Ask a local model to tidy a wording that `findPatterns` found: what is left of several prompts once their
 * differences are taken out can start in the middle of a sentence. `examples` are prompts it was found in.
 * The `…` are the point of a wording: an answer that has none left, or more of them, is refused. It can have
 * fewer: "… une code review de cette PR …" reads better as "Fais une code review de cette PR : …".
 */
export async function tidyPattern(fetchFn: FetchLike, model: string, wording: string, examples: string[], options: AskOptions = {}): Promise<string> {
  const user =
    `Template:\n${wording}\n\nExamples:\n` +
    examples
      .slice(0, TIDY_EXAMPLES)
      .map((example, i) => `[${i + 1}] ${shorten(example, TIDY_EXAMPLE_LENGTH)}`)
      .join("\n");
  const answer = await chat(fetchFn, { model, system: TIDY_SYSTEM, user, temperature: 0.2, ...options });
  const tidy = plainText(answer).replace(/\.{3}/g, "…");
  if (tidy === "") throw new Error("The model returned nothing.");
  const before = changingParts(wording);
  const after = changingParts(tidy);
  if (after > before || (before > 0 && after === 0)) throw new Error("The model did not keep the “…” where they were.");
  return tidy;
}

/* ---------- group prompts into projects ---------- */

const GROUP_SYSTEM = `You file prompts that a developer wrote for AI assistants into projects.
A project is the application, product or subject a prompt is about – not the kind of task (bug, feature, question).
For each prompt, reuse a name from "Known projects" when the prompt belongs to it. Otherwise give a short new name: one to three words, in the language of the prompts.
Use "${INBOX}" only when a prompt is too vague to tell.`;

const GROUP_FORMAT = {
  type: "object",
  properties: {
    assignments: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "integer" }, project: { type: "string" } },
        required: ["id", "project"],
      },
    },
  },
  required: ["assignments"],
};

export interface OllamaGroupingOptions {
  existingProjects?: string[];
  /** Called after each batch with the number of prompts filed so far. */
  onProgress?: (done: number, total: number) => void;
  think?: boolean;
  signal?: AbortSignal;
  batchSize?: number;
}

/**
 * Ask a local model to file each prompt, a batch at a time. Project names found
 * in earlier batches are passed to later ones so the names stay consistent.
 */
export async function groupWithOllama(
  fetchFn: FetchLike,
  model: string,
  texts: string[],
  options: OllamaGroupingOptions = {},
): Promise<SuggestedGroup[]> {
  const batchSize = options.batchSize ?? 15;
  const names: string[] = (options.existingProjects ?? []).filter((n) => n !== INBOX);
  const canonical = (raw: string): string => {
    const clean = cleanProjectName(raw);
    if (!clean || fold(clean) === fold(INBOX)) return INBOX;
    const known = names.find((n) => fold(n) === fold(clean));
    if (known) return known;
    names.push(clean);
    return clean;
  };

  const projectOf = new Array<string>(texts.length).fill(INBOX);
  for (let start = 0; start < texts.length; start += batchSize) {
    const batch = texts.slice(start, start + batchSize);
    const user =
      `Known projects: ${JSON.stringify(names)}\n\nPrompts:\n` +
      batch.map((text, i) => `[${i + 1}] ${shorten(text)}`).join("\n") +
      `\n\nReturn one assignment per prompt, with its number as id.`;
    const answer = await chat(fetchFn, { model, system: GROUP_SYSTEM, user, format: GROUP_FORMAT, think: options.think, signal: options.signal });
    let assignments: { id?: unknown; project?: unknown }[] = [];
    try {
      const parsed = JSON.parse(answer) as { assignments?: unknown };
      if (Array.isArray(parsed.assignments)) assignments = parsed.assignments;
    } catch {
      /* the model did not return JSON: this batch stays in the Inbox */
    }
    for (const a of assignments) {
      const index = typeof a.id === "number" ? a.id - 1 : -1;
      if (index >= 0 && index < batch.length && typeof a.project === "string") {
        projectOf[start + index] = canonical(a.project);
      }
    }
    options.onProgress?.(Math.min(start + batchSize, texts.length), texts.length);
  }

  const groups = new Map<string, number[]>();
  projectOf.forEach((project, i) => groups.set(project, [...(groups.get(project) ?? []), i]));
  return [...groups]
    .map(([name, items]) => ({ name, items }))
    .sort((a, b) => (a.name === INBOX ? 1 : b.name === INBOX ? -1 : b.items.length - a.items.length));
}
