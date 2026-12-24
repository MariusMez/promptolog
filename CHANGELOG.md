# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-24

### Added

- "AI projects", under the name of a project: choose which projects of your AI tools (the folders Claude Code, Codex and Gemini CLI work in) send their prompts there, as many as you like, whatever they are called. The prompts of those projects that are waiting in the Inbox can move there at the same time, and Undo is offered. ([#14](https://github.com/MariusMez/promptolog/issues/14))
- Import of the prompts typed in the desktop application of Claude, "Claude desktop" in Settings, Sources: those of its Code sessions, those of its Cowork sessions (on macOS, in the folder you gave to each), and those written in its projects and handed to a session on this computer. The sessions started in a terminal are left at their first lines. ([#7](https://github.com/MariusMez/promptolog/issues/7))

### Changed

- The name of a project is only a label: its links to the projects of your AI tools are kept in its own folder, in `_links.json`, and follow it when it is renamed, even outside the app, merged, deleted or restored. The choices made with an earlier version are taken up at the first start.
- In Settings, Sources, the project of each folder is chosen from a list.
- The check that leaves keys and passwords out of an import knows two more shapes: keys that start with `sk_`, and a password given in a sentence ("the password of the server: …").
- Update Vite to 8.4.4, TypeScript to 7.0, CodeMirror, and the Rust packages Tauri is built on. One of them, `cookie`, had a [security alert](https://github.com/advisories/GHSA-8wcq-xq25-7fhm).

### Fixed

- Renaming a project no longer sends to the Inbox what "Keep importing" brings from its folders.

## [0.2.0] - 2026-12-16

### Added

- "Challenge this", a third Ollama action in the footer of the editor, after the `/office-hours` command of [gstack](https://github.com/garrytan/gstack). It is about the idea of a prompt, not its wording: two to four things the prompt takes for granted, each with what can be said against it and the question you have to answer, then where the model stands and the one thing to do before you send the prompt. ([#12](https://github.com/MariusMez/promptolog/issues/12))
- "Add to my prompt", for a challenge: each premise and its objection go under your text, for you to answer. `⌘Z` removes them.
- A box in Settings, Ollama, to let the model think first for "Challenge this".
- Updates from the app: once a day it asks github.com for its latest release, "Update to …" appears in the sidebar when there is one, and "Install and restart", in Settings, fetches it, checks its signature and puts it in the place of the version in use. A box in Settings turns the daily check off. When the app cannot replace itself, it says where to download the new version.
- The version of the app in Settings, General, with "Check for updates", and "Check for Updates…" in the application menu on macOS, under "About Promptolog".

### Changed

- The footer of the editor puts its Ollama links on a row of their own when the editor is narrow.
- Update Tauri to 2.13 with its plugins, CodeMirror, React to 19.3 and Vite to 8.4.

### Fixed

- "Looks like one you already wrote" no longer goes over the Ollama links in a narrow editor.
- The release workflow finds the draft release for sure, and never publishes a version with an installer missing. ([#11](https://github.com/MariusMez/promptolog/pull/11))

## [0.1.0] - 2026-12-01

### Added

- Prompts as plain text files, in one folder per project, with a scratchpad and search.
- Tags, with a colour and an order, and the list of a project by tag.
- Reusable prompts, kept at the top of their project.
- The Activity page.
- Import of pasted prompts, grouped by subject, and of the prompts typed in Claude Code, Codex and Gemini CLI.
- Merging projects that are the same, with undo.
- Optional Ollama actions: "What is missing?", "Improve with Ollama", and grouping and tidying at import.
- Light, dark and Cyberpunk themes.
- A menu bar icon and a global shortcut to capture a prompt.
- Installers for macOS, Windows and Linux.

[unreleased]: https://github.com/MariusMez/promptolog/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/MariusMez/promptolog/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/MariusMez/promptolog/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/MariusMez/promptolog/releases/tag/v0.1.0
