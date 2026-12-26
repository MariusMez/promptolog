# Promptolog

A desktop app to write, store and find prompts. Works offline. Each prompt is a plain text file, grouped in one folder per project.

No account, nothing sent anywhere: your prompts stay in a folder of your computer. Free and open source, under the [GNU General Public License, version 3](LICENSE).

![The Promptolog window: projects on the left, the prompts of a project, and the editor](https://promptolog.app/screens/editeur-sombre.webp)

Website: [promptolog.app](https://promptolog.app)

## Download

| System | File |
|---|---|
| macOS (Apple Silicon and Intel) | [Promptolog_macos_universal.dmg](https://github.com/MariusMez/promptolog/releases/latest/download/Promptolog_macos_universal.dmg) |
| Windows | [Promptolog_windows_x64_setup.exe](https://github.com/MariusMez/promptolog/releases/latest/download/Promptolog_windows_x64_setup.exe) |
| Linux | [AppImage](https://github.com/MariusMez/promptolog/releases/latest/download/Promptolog_linux_x64.AppImage), [.deb](https://github.com/MariusMez/promptolog/releases/latest/download/Promptolog_linux_x64.deb), [.rpm](https://github.com/MariusMez/promptolog/releases/latest/download/Promptolog_linux_x64.rpm) |

Every version, with its notes, is on the [releases page](https://github.com/MariusMez/promptolog/releases).

### The warning at the first launch

The installers are not signed with a paid Apple or Microsoft certificate yet, so the system asks before it opens the app the first time:

- **macOS.** "Promptolog cannot be opened because Apple cannot check it": open System Settings, Privacy & Security, and click "Open Anyway" at the bottom of the page. This is asked once. From a terminal, `xattr -dr com.apple.quarantine /Applications/Promptolog.app` does the same.
- **Windows.** "Windows protected your PC": click "More info", then "Run anyway".
- **Linux.** Make the AppImage executable (`chmod +x Promptolog_linux_x64.AppImage`), or install the `.deb` or `.rpm` with your package manager.

You can also build the app yourself from this repository: see below.

## Build it

Built with Tauri 2, React and TypeScript.

Prerequisites: Node 20+, Rust (stable), and on macOS the Xcode command line tools. On Linux, the [libraries Tauri needs](https://tauri.app/start/prerequisites/#linux).

```sh
npm install
npm run tauri dev      # run the app with hot reload
npm run tauri build    # build the installer for your system into src-tauri/target/release/bundle
```

Other commands:

```sh
npm test               # unit tests (library, tags, search, grouping, patterns, activity, Ollama client, sources)
npm run dev            # UI only, in a browser, with an in-memory demo library
npm run build          # type-check and build the front end
```

In RustRover, open the project folder; the Rust crate is in `src-tauri/`.

## Release a version

1. Set the new version number in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` (the three must agree; `package-lock.json` and `src-tauri/Cargo.lock` repeat it), and in `CHANGELOG.md` move what is under "Unreleased" to a section for the version, with its date and its link at the bottom of the file ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/)). Commit.
2. Tag that commit and push the tag: `git tag v0.3.0 && git push origin v0.3.0`.
3. Once the release is published (see below), update the website: set `version` in `lib/site.ts` of [promptolog-website](https://github.com/MariusMez/promptolog-website) and push to `main`, which puts it online. The number shown on promptolog.app and its link to the release are written there by hand. Check at the same time that its texts are still true for the new version (`lib/i18n/`, one file per language, and `app/llms.txt/route.ts`).

Once, before the first release that updates itself: make the key that signs the updates, with `npm run tauri signer generate -- -w ~/.tauri/promptolog.key`. Put the content of `~/.tauri/promptolog.key.pub` in `plugins.updater.pubkey` of `src-tauri/tauri.conf.json`, and the content of `~/.tauri/promptolog.key` in the secret `TAURI_SIGNING_PRIVATE_KEY` of the repository (`gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/promptolog.key`), with its password, if it has one, in `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep that file: an installed app only accepts an update signed with it, so a lost key means that every user has to download the next version by hand.

The workflow in `.github/workflows/release.yml` then builds the installers for macOS, Windows and Linux and publishes them as a GitHub Release once all of them are there. If a run fails half way, start it again for the same tag from the Actions tab: Release, "Run workflow", with the tag in the field. The files keep the same names from one version to the next, so the links above, and those of the website, always give the latest version. Beside the installers, the release holds what an installed app fetches to update itself, a signature for each of those files, and `latest.json`, which the app reads to learn the latest version: the workflow writes it last, and does not publish a release without it.

## Contributing

Issues and pull requests are welcome. The ideas for what comes next are in the [issues](https://github.com/MariusMez/promptolog/issues). Before a pull request, run `npm test` and `npm run build`; `CLAUDE.md` describes the architecture and the rules the code keeps to.

## How it works for the user

- **Write first.** `⌘N` opens an empty prompt, you type, it is saved as you go. The first line is the title.
- **Scratchpad.** The box under the list is always there: type an idea, `⌘↵` saves it to the Inbox without leaving the prompt you were reading. From any application, `Ctrl+Alt+N` brings the window forward with the same note in a larger box, ready to type.
- **Projects.** One folder per project, plus an Inbox for what is not filed yet. Move a prompt with the Project menu above the editor. Rename or delete a project with the links next to its name, above its list. "Merge…", next to them, is for a project that exists under several names, after an import for instance: tick the other names, and their prompts move into the project shown, with their dates. Undo is offered.
- **AI projects.** The name of a project is a label of your own. Under it, once a source is turned on, "AI projects" says which projects of your AI tools send their prompts there: for Claude Code, the desktop application of Claude, Codex and Gemini CLI, a project is the folder they work in. Tick as many as you like, whatever they are called (the API, the site and the mobile application of one client, for instance). Their prompts that were waiting in the Inbox can move there at the same time.
- **To use / Used.** A new prompt is "to use". Copy (`⌘⇧C`, or the button on a row) puts the text on the clipboard and marks it as used; it stays in the project as history. Undo is offered each time.
- **Reusable.** Some prompts are pasted again and again ("write an issue for this request"). Turn on "Reusable", above the editor, and the prompt is listed first in its project, under "Reusable": copying it does not mark it as used, and it is not counted in the numbers of the sidebar, which are the prompts waiting to be used. Search finds it like any other, with its own mark.
- **Tags.** A tag is a name and a colour ("bug", "idea", "doc"), made in Settings, under Tags, and good for the prompts of every project. Drag a tag there by the dots before it (or use `↑` and `↓` on them) to change the order of the tags, which is the one they are shown in everywhere. The row above the text of a prompt shows all of them: click one to put it on the prompt, click again to take it off. The list shows the tags of each prompt. In the sidebar, the arrow before a project (or before "All prompts") unfolds the tags its prompts have, with the number of prompts for each: choose one, and the list keeps to those prompts, until the tag next to its title is clicked. A prompt written while the list is kept to a tag has that tag. Deleting a tag takes it off its prompts and deletes none of them.
- **Search.** `⌘K` (or `⌘⇧F`) searches every project at once, ignoring case and accents: in the text of the prompts, the names of their projects and their tags. Type the name of a tag to find the prompts that have it, in every project.
- **Room for the list.** Drag the line between the list and the editor to make the list wider or narrower; the width is kept. A double click on the line brings the usual width back. On a large screen the list grows with the window: it takes a third of what the window has over its usual 1280 pixels, whatever width you gave it.
- **Already written?** While you write, the footer points to earlier prompts that share most of their vocabulary.
- **Menu bar icon.** While the app runs, its icon in the menu bar (the system tray on Windows and Linux) lists the reusable prompts, the newest prompts to use and those used last: choose one to copy it, from any application. "New prompt…" opens the larger scratchpad box. Closing the window does not quit the app: it stays in the menu bar, and the icon (or the Dock, on macOS) opens the window again. Quit with `⌘Q` or "Quit Promptolog" in the icon's menu.
- **Activity.** Each prompt keeps the moment it was first written. The Activity page, at the bottom of the sidebar, shows the prompts written per day, the hours and weekdays you write on, and your work sessions: runs of prompts started less than an hour apart (you can change that pause in Settings). It covers what the list shows, everything or one project. Prompts imported by pasting are not counted, since nobody knows when they were written.
- **Sources.** Most prompts are typed straight into an AI tool. Settings lists the tools that left a history on this computer (Claude Code, the desktop application of Claude, Codex, Gemini CLI), each one off until you turn it on; so does "Import prompts", under "From other tools". "Import now" shows what it found, by folder, with the project each folder goes to, and writes nothing before you confirm. "Keep importing" then brings in what you type there each time the window gets the focus: into the project of its folder, or into the Inbox. These prompts keep the date they were typed, arrive as used, and are counted by the Activity page. A menu above the list shows the prompts of one tool, or only those written here. See [Sources](#sources) for what is read.
- **Import.** "Import prompts", at the bottom of the sidebar. Paste the content of one or several editor tabs: it is split into prompts on blank lines, grouped into suggested projects, and you correct the grouping before importing. When a wording comes back in three prompts or more, with another address or another subject each time, the review lists it under "Written several times", with `…` where the prompts differ: tick "Keep as a reusable prompt", correct the text if needed, and the import adds it as one more prompt, reusable, in the project "Reusable". Nothing is added unless ticked, and the prompts the wording was found in are imported as usual. The second tab, "From other tools", holds the sources, the same as in Settings.
- **Settings.** `⌘,`, the Settings entry at the bottom of the sidebar, or "Settings…" in the application menu on macOS. Four tabs: General (the prompts folder, the pause that ends a work session, the version and its updates, see below, and the appearance: light, dark, the same as the system, which is the default, or Cyberpunk, a dark theme of its own: yellow on black, cut corners, a typeface of its own for the titles and the buttons, and a glitch on what is pointed at or chosen, which stops when the system is set to reduce motion), Tags (see above), Ollama (the model, and which of its five actions may let that model think before it answers) and Sources.
- **Ollama (optional).** When a local Ollama server is running, the import can ask a model to group the prompts, and to tidy a wording you keep as a reusable prompt ("… met a jour la doc …" becomes "Mets à jour la doc …"), and the editor footer offers three actions. "What is missing?" lists three to five questions, in the language of the prompt, about what an AI would have to guess; "Add to my prompt" puts them under your text for you to answer in your own words, and `⌘Z` removes them. "Challenge this" is about the idea, not the wording, after the `/office-hours` command of [gstack](https://github.com/garrytan/gstack): two to four things the prompt takes for granted, each with what can be said against it and the question you have to answer, then where the model stands and the one thing to do before you send the prompt. "Add to my prompt" puts each of them under your text, with what was said against it, for you to answer; a small task that leaves nothing to challenge gets none. "Improve with Ollama" suggests a rewrite instead. None of them changes your text until you accept. Nothing is sent outside the machine.
- **Version and updates.** "About Promptolog", in the application menu on macOS, says the version; Settings, General, says it on every system. Once a day, the app asks github.com for its latest release (a box in Settings turns this off; nothing about you or your prompts is sent). When a newer version exists, "Update to 0.3.0" appears at the bottom of the sidebar and opens Settings on what changed; "Install and restart" saves your prompts, fetches the new version, checks its signature, puts it in the place of this one and starts the app again. "Check for updates" in Settings, or "Check for Updates…" in the application menu on macOS, looks at once. Nothing is installed until you ask.

## Where the data lives

By default `~/Promptolog` (change it in Settings). The folder must be inside your home folder.

```
~/Promptolog/
  Inbox/
  My project/
    2026-11-11 1524 first words of the prompt.txt   <- the prompt, nothing else
    _promptolog.json                                <- first-written / used dates, origin, "reusable" mark and tags, per file name
    _links.json                                     <- the projects of your AI tools whose prompts go here, by folder (only if there are some)
  _tags.json                                        <- the tags: an id, a name and a colour each
  _trash/                                           <- deleted prompts and projects
```

- A prompt file contains only the prompt text. `.txt` and `.md` files you drop into a project folder show up as prompts.
- A new file is first named with its timestamp, then renamed once after its first line when you leave the prompt. Later edits do not rename it.
- "Delete" moves the file to `_trash/`. The app never erases a prompt that has text.
- Deleting a project moves its whole folder to `_trash/`, under its own name (or `name (2)` when that one is taken). Move the folder back to bring the project back with its dates.
- Merging a project into another moves everything in its folder to the folder of the other, a file whose name is taken there as `name (2).txt`. The emptied folder goes to `_trash/`.
- A prompt holds the ids of its tags, not their names: renaming a tag changes `_tags.json` and nothing else. The colour is one of nine names (`red`, `orange`, `yellow`, `green`, `teal`, `blue`, `purple`, `pink`, `gray`), which each theme draws in its own shade.
- If you rename a file outside the app, its used date and its tags are lost (the prompt shows as "to use"). The date it was written is read back from the timestamp at the start of the file name, so keep that part.

Sync and backup: put the folder in iCloud Drive or Dropbox, or make it a Git repository. The app re-reads the folder each time its window regains focus.

## Sources

Promptolog only reads these files, and never writes in the folders of the other tools: the app is not allowed to (see `src-tauri/capabilities/default.json`). Nothing leaves the machine.

| Tool | What is read | What is never read |
|---|---|---|
| Claude Code | `~/.claude/history.jsonl`: what was typed at the prompt, with its date and working directory. `~/.claude/paste-cache/`: the text pasted into a prompt, while Claude Code still has it. | Settings, memory, everything else. The sessions are for the next line. |
| Claude desktop (the Code sessions, Cowork and the projects of the application) | `~/.claude/projects/*/*.jsonl`, the sessions: the first lines of each, which say where it was started from. In those started from the application, the messages you typed, and those you wrote in a project of the application and that it handed to the session. For Cowork, on macOS, the messages you typed in the sessions it keeps under `~/Library/Application Support/Claude/local-agent-mode-sessions/`, and the folder you gave to each, from the file that describes it (`local_….json`). | The rest of the sessions started in a terminal. In the others, every other line: answers, tool calls and their output, what one Claude tells another. The files of sub-agents. |
| Codex (terminal, desktop application, IDE extension) | `~/.codex/sessions/**/rollout-*.jsonl`: the header of each session (its working directory) and the prompts typed in it. `~/.codex/history.jsonl`, which the terminal interface writes. | In the session files, every other line: answers, tool calls and their output, what Codex adds by itself. The sessions of sub-agents. Compressed sessions (`.jsonl.zst`). Configuration and credentials. |
| Gemini CLI | `~/.gemini/tmp/*/logs.json`: what was typed at the prompt. `~/.gemini/projects.json` and `.project_root`: the folder each project stands for. | The sessions in `chats/`, with the answers and the tool calls. |

Of what was typed, an import leaves out:

- slash commands and shell lines (`/model`, `!git status`);
- replies shorter than 20 characters ("oui", "continue"): the length is a setting;
- what looks like it holds a key, a token or a password. It is a basic check on the shape of the text, and the import says how many prompts it left out for it;
- the folders you untick in the review, or list in Settings, with the folders inside them;
- a text you already have word for word (a prompt written here, then pasted into the tool), and a text sent several times, which is kept once;
- what was imported before, and what you deleted since: a deleted prompt does not come back.

Prompts typed in a terminal can hold client data that this check does not see. Importing copies them into your prompts folder, which you may be syncing.

A folder goes to the project it is linked to, by a review or by "AI projects" under the name of a project, else to the project named like it, else to the project of the closest folder above it that has one, else to the Inbox. A worktree (`app/.claude/worktrees/fix`) counts as its repository. Several folders can be linked to one project, and Settings lists the links. They are kept in the folder of the project, so they follow it when it is renamed, in the app or outside, when it is merged into another, deleted or restored.

The files of the tools are not documented formats. Each reader says in its first lines which version it was checked against (`src/lib/sources/`), passes over what it does not understand, and reports in Settings a source it cannot read at all, while the others go on.

## Code map

```
src/
  lib/
    library.ts     the on-disk library: scan, create, save, rename, move, merge, trash, import, tags, links
    tags.ts        what a tag is, and the changes to the list of tags: one more, another name, another colour
    text.ts        titles, previews, file names, splitting pasted text
    search.ts      search, highlighting, "similar prompt" detection
    keywords.ts    keyword and URL extraction (French + English stop words)
    grouping.ts    offline project suggestions for the import (TF-IDF + clustering)
    patterns.ts    offline search, in an import, for a wording that comes back in several prompts
    activity.ts    writing activity: prompts per day, hour and weekday, work sessions
    tray.ts        which prompts the menu bar icon lists
    ollama.ts      optional local Ollama client: list models, improve, review, challenge, group, tidy
    sources/       prompts typed in other tools: one reader per tool (claudeCode, claudeDesktop, codex, geminiCli),
                   what is left out (noise), folder to project (folders), what an import takes (plan), settings
    platform.ts    everything Tauri-specific (clipboard, folder picker, hotkey, menus, menu bar icon, HTTP, updates)
    updates.ts     the state of an update, when to look for one, and the notes of a release as plain text
    fs/            file-system adapters: Tauri plugin, and in-memory for tests and browser preview
  useLibrary.ts    React state + actions, with a queue so disk operations never overlap
  useOllama.ts     detects Ollama and remembers the chosen model
  useSources.ts    the import from other tools: reviewed first, then on its own when the window gets the focus
  useUpdates.ts    the version of the app; looks for a new one once a day, fetches and installs it when asked
  useTray.ts       keeps the menu of the menu bar icon in step with the library
  components/      Sidebar, PromptList (with the scratchpad, and ListResizer, the line that sets its width),
                   EditorPane, TextEditor, Activity, ImportDialog, Tabs, TagsSettings (the Tags tab of
                   Settings), SourcesSettings (in Settings and in the import view), and the modal windows built on Modal: SettingsDialog, CaptureDialog,
                   ConfirmDialog, MergeDialog, LinksDialog, SourceImportDialog (the review of an import from a tool)
src-tauri/
  src/lib.rs               registers the plugins, and shows the window again on a Dock click (macOS)
  capabilities/*.json      what the window is allowed to do (files under $HOME, clipboard write,
                           folder picker, hotkey, menu bar icon, HTTP to 127.0.0.1:11434 only,
                           and reading, never writing, the history files of the other AI tools)
  tauri.conf.json          window, CSP, bundle
.github/workflows/
  release.yml              builds the installers and publishes a release on a version tag
tests/             Vitest unit tests; source-files/ holds small history files in the layout of each tool
```

Things you may want to change:

- Global hotkey: `QUICK_CAPTURE_SHORTCUT` in `src/lib/platform.ts`.
- Grouping sensitivity: `DEFAULT_THRESHOLD` in `src/lib/grouping.ts`.
- The default pause that ends a work session (the user changes it in Settings): `SESSION_GAP_MINUTES` in `src/lib/activity.ts`.
- How many prompts the menu bar icon lists: `TRAY_REUSABLE`, `TRAY_TO_USE` and `TRAY_USED` in `src/lib/tray.ts`.
- What counts as a wording that comes back: in `src/lib/patterns.ts`, `MIN_SEEN` (in how many prompts), `MIN_WORDS` (how long), and `SHORT_SHARE` and `MIN_SHARE` (how much of a typical prompt it has to be, for a short wording and for a long one).
- The project an import files the reusable prompts under: `REUSABLE` in `src/lib/types.ts`.
- Ollama prompts: `IMPROVE_SYSTEM`, `REVIEW_SYSTEM`, `CHALLENGE_SYSTEM`, `TIDY_SYSTEM` and `GROUP_SYSTEM` in `src/lib/ollama.ts`.
- What an import from a tool leaves out: the shapes of commands and secrets in `src/lib/sources/noise.ts`, and the default shortest prompt, `DEFAULT_MIN_LENGTH` in `src/lib/sources/settings.ts`.
- The colours a tag can have: `TAG_COLORS` in `src/lib/tags.ts`, with one variable `--tag-<name>` per colour in each theme, at the top of `src/styles.css`.
- The colours: the variables at the top of `src/styles.css`. The dark ones are there twice, for a dark system and for the dark theme chosen in Settings. The Cyberpunk theme has its colours there too, and its shapes, lettering and glitches in the last section of the file; its typeface is `--display`, loaded in `src/main.tsx`.
- How many rows the list shows before "Show more": `PAGE` in `src/components/PromptList.tsx`.
- How wide the list starts, and how far it can be dragged: `LIST_WIDTH`, `LIST_MIN` and `LIST_MAX` in `src/components/ListResizer.tsx`, with the same figures in the `.list-pane` rule of `src/styles.css`. What a wide window adds to it: `WIDE` and `SHARE` in the same file, and in the same rule.

## Known limits of this first version

- The installers are not signed: the system warns at the first launch (see [Download](#download)), and the app does not update itself.
- Built and exercised mostly on Linux so far.
- No file watcher: external changes appear when the window regains focus.
- The library folder must be inside the home folder.
- The Ollama features were tried against one real model only (`gemma4:31b-mlx`, Ollama 0.40.16), on a few prompts in French and in English; the unit tests use a stand-in server that mimics the documented API.
- An Ollama answer is not streamed: nothing shows until it is complete. Unless Settings allow it for an action, the model is asked not to think before answering: that model then answers in 2 to 4 seconds instead of 9 to 110, with questions that are a little less sharp when the prompt is already precise.
- "Challenge this" was tried against `gemma4:31b-mlx` and `qwen3.8:27b-mlx`, on four prompts in French and in English. Its answer is longer than the others: 12 to 28 seconds without thinking, under a second when there is nothing to challenge. It is one answer, where `/office-hours` is a conversation: the model does not push again on what you reply.
- What a model without thinking answers to that request was not tried. When Ollama refuses it, the app asks once more without it.
- Sources: the Claude Code reader was run on a real history of 7,000 entries, and the Claude desktop reader on the sessions of one machine: 162 of Claude Code, 9 of them started from the application, and 30 of Cowork. The Codex reader was run on the sessions of one machine, written by the desktop application (version 0.163); the format of its terminal interface comes from the source of Codex. The Gemini CLI reader was written from the source of Gemini CLI 0.68 and never run against a real installation.
- Codex compresses its older sessions (`.jsonl.zst`), which are not read: only its recent sessions can be imported, so "Keep importing" is what catches them in time. Claude Code removes pasted text from its cache after a while: a prompt whose paste is gone keeps the mark `[Pasted text #1 +12 lines]`.
- The automatic import looks at the Codex sessions of the last 14 days. A session taken up again after longer is found by "Import now".
- A prompt left out because it looks like it holds a key cannot be imported from the review: copy it by hand if the check was wrong.
- Claude desktop: a project of the application keeps its conversation on the servers of Anthropic. Only the messages it handed to a session on this computer can be imported. A session started in a terminal and continued in the application counts as one of the terminal: what was typed in the application is not imported. The sessions of Cowork are looked for where macOS has them, not on Windows. Those that were given no folder go to the Inbox, and those that run on the servers of Anthropic are not on this computer.
- Chat exports (ChatGPT, Claude, the Gemini application) are not read yet.
- A wording that comes back is looked for in pasted text only: not in the prompts already in the library, nor in what is imported from another tool. Its thresholds were set on one library of 5,000 prompts typed in a terminal, in French; there, what gets through by mistake is mostly an error message pasted three times. A sentence pasted in front of a long request, different each time, is not found: the common wording has to be at least half of a typical prompt.
- The `…` of a reusable prompt is plain text, to replace by hand once the prompt is pasted: there are no fields to fill in.
- Tags: a pasted import and an import from a tool give none. Deleting a tag has no undo. The menu bar icon does not show them.
- A history of several thousand prompts makes each re-reading of the folder longer (two calls per file, in the background) when the window regains focus. The list shows 200 rows at a time.
- Updates: the first version that updates itself is 0.2.0; from 0.1.0, download it by hand. The app replaces itself when it was installed from the .dmg, the Windows installer or the AppImage. The release also holds a signed .deb and .rpm for the apps installed from those, which was not tried: when an installation fails, Settings gives the address of the releases. Fetching and installing a real release was not tried before 0.2.0 was published: the notice, the progress and a failure were tried in the browser preview with an invented release (`npm run dev`, then `?update=0.9.0` in the address), and the signed files with a build of this machine.

## Licence

Copyright © 2026 Marius (MariusMez).

Promptolog is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It is distributed in the hope that it will be useful, but without any warranty. See [LICENSE](LICENSE) for the full text.
