# Changelog

What changes for the people who use Promptolog, one section per version, the latest first. The installers of each version are on the [releases page](https://github.com/MariusMez/promptolog/releases).

## 0.2.0 (2026-12-16)

### Added

- **Challenge this**, a third Ollama action in the footer of the editor, after the `/office-hours` command of [gstack](https://github.com/garrytan/gstack). It is about the idea of a prompt, not its wording: two to four things the prompt takes for granted, each with what can be said against it and the question you have to answer, then where the model stands and the one thing to do before you send the prompt. "Add to my prompt" puts each premise and its objection under your text, for you to answer; `⌘Z` removes them. A small task that leaves nothing to challenge gets none. Settings, Ollama, has a box to let the model think first for it. ([#12](https://github.com/MariusMez/promptolog/issues/12))

### Changed

- The footer of the editor puts its Ollama links on a row of their own when the editor is narrow, rather than one text going over another.
- Tauri 2.13 with its plugins, CodeMirror, React 19.3 and Vite 8.4.

### Fixed

- Release: a run now finds the draft release for sure, and never publishes a version with an installer missing. ([#11](https://github.com/MariusMez/promptolog/pull/11))

## 0.1.0 (2026-12-01)

The first public version: prompts as plain text files in one folder per project, tags, search, the Activity page, reusable prompts, the import of prompts pasted or typed in Claude Code, Codex and Gemini CLI, the optional Ollama actions, and the installers for macOS, Windows and Linux. See its [release](https://github.com/MariusMez/promptolog/releases/tag/v0.1.0).
