/**
 * What an import leaves out of a tool's history: it keeps prompts, not everything that was typed.
 * `noiseOf` names the reason, so that the review can say how many were left out and why.
 */

export type Noise = "command" | "injected" | "short" | "secret";

/** `/model`, `/effort max`, `/plugin:skill args`. A path such as `/Users/me/shot.png` has a second slash. */
const SLASH_COMMAND = /^\/[a-z][\w:.-]*(\s|$)/i;

/**
 * Text that a tool adds to the conversation by itself, in a wrapper of its own. The readers take what was
 * typed from files that do not hold such text; this is for the day one of them starts to.
 */
const INJECTED = new RegExp(
  "^<(?:" +
    [
      // Codex
      "environment_context",
      "user_instructions",
      "user_shell_command",
      "turn_aborted",
      "subagent_notification",
      "goal_context",
      "codex_internal_context",
      "hook_prompt",
      "external_[\\w-]+",
      // Gemini CLI
      "session_context",
      "hook_context",
      // Claude Code
      "system-reminder",
      "command-name",
      "command-message",
      "command-args",
      "local-command-stdout",
      "local-command-stderr",
      "local-command-caveat",
      "bash-input",
      "bash-stdout",
      "bash-stderr",
      "task-notification",
      // The projects of the Claude application
      "wake",
      "relay",
      "agent-message",
      "scheduled-task",
    ].join("|") +
    ")[\\s>]",
);

/** What a tool shows where something was pasted or attached, when the content itself is not to be had. */
const PLACEHOLDER = /\[(?:Pasted text|Image|\.\.\.Truncated text) #\d+[^\]\n]*\]/g;

/** How much of a prompt is words of its author. */
export const typedLength = (text: string) => text.replace(PLACEHOLDER, " ").replace(/\s+/g, " ").trim().length;

/**
 * Shapes of keys, tokens and passwords. A basic check, on purpose: it catches what is copied from a console
 * or a `.env` file, and will miss a password that looks like a word.
 */
const SECRETS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{20,}/, // OpenAI, Anthropic, and the services that took up the form
  /\b[sr]k_(?=\w*\d)\w{20,}/, // Stripe, HeyGen, ElevenLabs
  /\bgh[pousr]_[A-Za-z0-9]{30,}/, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{30,}/,
  /\bglpat-[A-Za-z0-9_-]{20,}/, // GitLab
  /\bAKIA[0-9A-Z]{16}\b/, // AWS access key
  /\bAIza[0-9A-Za-z_-]{35}/, // Google API key
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/, // Slack
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, // JSON Web Token
  /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/:@]+@/i, // user:password@host
  // "password = …", "api_key: …", "mot de passe : …", when what follows mixes letters and digits
  /\b(?:pass(?:word|wd)?|pwd|secret|token|api[_-]?key|access[_-]?key|mot de passe|mdp)\b["']?\s*[:=]\s*["']?(?=[^\s"']*\d)(?=[^\s"']*[A-Za-z])[^\s"']{8,}/i,
  // "the password of the server: …", in a sentence: up to four words in between, and not an address or a path
  /\b(?:password|mot de passe|mdp)(?:\s+[^\s:=]+){1,4}\s*[:=]\s*["']?(?!https?:|[~./])(?=[^\s"']*\d)(?=[^\s"']*[A-Za-z])[^\s"']{8,}/i,
];

export const looksSecret = (text: string) => SECRETS.some((shape) => shape.test(text));

/** The text with what looks like a key or a password struck out, to show which prompt was left out without showing why. */
export const withoutSecrets = (text: string) =>
  SECRETS.reduce((shown, shape) => shown.replace(new RegExp(shape.source, shape.flags + "g"), "•••"), text);

/**
 * Why a text typed in a tool is not a prompt worth keeping, or null when it is one:
 * a slash command or a shell line, text the tool wrote itself, a reply of a word or two
 * (fewer than `minLength` characters), or something that looks like it holds a key or a password.
 */
export function noiseOf(text: string, minLength: number): Noise | null {
  const typed = text.trimStart();
  if (INJECTED.test(typed)) return "injected";
  if (SLASH_COMMAND.test(typed) || typed.startsWith("!")) return "command";
  if (typedLength(typed) < minLength) return "short";
  if (looksSecret(typed)) return "secret";
  return null;
}
