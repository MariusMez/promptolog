/** The tools whose prompts can be brought in, in the order Settings lists them. */
import { claudeCode } from "./claudeCode";
import { claudeDesktop } from "./claudeDesktop";
import { codex } from "./codex";
import { geminiCli } from "./geminiCli";
import type { SourceId, SourceReader } from "./types";

export const SOURCES: SourceReader[] = [claudeCode, claudeDesktop, codex, geminiCli];

export const readerOf = (id: SourceId) => SOURCES.find((reader) => reader.id === id)!;

/** The name of the tool a prompt came from: `source` is what the sidecar holds, which can be older or newer than this list. */
export const sourceLabel = (source: string) => SOURCES.find((reader) => reader.id === source)?.label ?? source;
