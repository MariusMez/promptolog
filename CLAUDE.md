# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Promptolog is a Tauri 2 desktop app (React 19, TypeScript, Vite) for writing, storing and finding prompts. Each prompt is a plain text file, in one folder per project, under `~/Promptolog`.

`README.md` describes the user-facing behaviour, the on-disk layout, a per-file code map and the known limits. Read it before changing behaviour; this file covers what the README does not.

## Commands

```sh
npm install
npm run tauri dev        # the real app with hot reload (needs the Rust toolchain)
npm run tauri build      # bundle into src-tauri/target/release/bundle
npm run dev              # UI only at http://localhost:1420, in-memory demo library, no Rust needed
npm run build            # tsc (type-check) + vite build
npm test                 # all unit tests, once

npx vitest run tests/library.test.ts     # one test file
npx vitest run -t "moves a prompt"       # tests whose name matches
npx vitest                               # watch mode
```

- There is no linter or formatter. `tsc` in strict mode with `noUnusedLocals` / `noUnusedParameters` is the only static check, so an unused import fails `npm run build`. The `eslint-disable-next-line react-hooks/exhaustive-deps` comments mark intent; ESLint is not installed.
- `tsconfig.json` includes only `src/`, so `tests/` is executed by Vitest but never type-checked.
- `tests/source-files/` holds small history files in the layout of each AI tool, malformed lines included; `tests/sources.test.ts` loads them into the memory adapter.
- Vitest has no config of its own and runs in the Node environment (no DOM). Tests cover `src/lib/` only; the hooks and components have none, so check UI changes with `npm run dev`.

## Architecture

**All logic is in the TypeScript front end.** `src-tauri/src/lib.rs` registers plugins (fs, dialog, clipboard, global-shortcut, http) and handles one run event, the Dock click on macOS; there are no custom Tauri commands. A new native ability needs four coordinated edits: the crate in `src-tauri/Cargo.toml`, `.plugin(...)` in `lib.rs`, a permission in `src-tauri/capabilities/*.json`, and the npm package wrapped in `src/lib/platform.ts`.

Layers, bottom to top:

1. `src/lib/fs/`: `FsAdapter`, a small file-system interface with two implementations, `tauriFs` (real disk) and `createMemoryFs()` (tests and browser preview). A new method must be added to both, plus the matching `fs:allow-*` permission.
2. `src/lib/library.ts`: stateless functions `(fs, root, …)` for every on-disk operation. Together with `text.ts`, `search.ts`, `keywords.ts`, `grouping.ts`, `patterns.ts`, `activity.ts`, `ollama.ts` and everything in `sources/`, it has no Tauri, DOM or React imports. Keep it that way: it is what lets the tests run in Node against the memory adapter.
3. `src/lib/platform.ts`: the only module, with `fs/tauriFs.ts`, that imports `@tauri-apps/*`. Each function branches on `inTauri` and falls back to a web API or a no-op, which keeps `npm run dev` working in a plain browser. It also owns the localStorage-backed settings (library root, Ollama model and what it may think about, session pause, scratchpad draft, sources, theme).
4. `src/useLibrary.ts`: the one stateful hook, holding the library and every action the UI can take on it. `src/useOllama.ts` detects the local server; `src/useTray.ts` keeps the menu of the menu bar icon in step with the prompts; `src/useSources.ts` imports the prompts typed in other tools.
5. `src/App.tsx` and `src/components/`: receive data and callbacks from the hooks. `App` owns the view, the search query and the global shortcuts.

### On-disk invariants (`library.ts`)

- A prompt file holds the prompt text and nothing else: never add front matter or metadata to it. Created and used dates live in a per-folder sidecar, `_promptolog.json`, keyed by NFC-normalised file name. Sidecar entries are built by `entryOf`: a new per-prompt field goes there, or it is lost on move, restore and rename.
- `pinned: true` in a sidecar entry makes the prompt reusable (the word the UI uses); the key is absent otherwise, as for `imported`. `setPinned` leaves `usedAt` alone, so that a prompt made ordinary again goes back where it was. In the UI a reusable prompt is reusable whatever its used date: `statusOf` in `components/bits.tsx` is the one place that says so for the list, and `Sidebar` (the counts), `lib/tray.ts` (the menu) and `copy` of `useLibrary` (no "used", no Undo) each test `pinned` before `usedAt`.
- `created` is the moment a prompt was first written and never changes afterwards; the activity figures are built on it. A pasted import cannot know it, so it stores the import date with `imported: true`, and `activity.ts` leaves those prompts out. A prompt brought in from another tool has its own date and is not `imported`: it has `source` and `sourceId` instead. When the sidecar has no entry, the scan reads the date from the timestamp in the file name before falling back to the file's own dates.
- The sidecar also holds `skipped`, the `sourceId`s of prompts deleted from the folder, so that the next import does not bring them back. `knownSources` is what an import must leave out: every entry's `sourceId` plus every `skipped` list. `trashProject` hands the ids of the project to the sidecar of the Inbox, since the project's own sidecar leaves with its folder.
- Any operation that creates, renames, moves or removes a prompt file must also update the sidecar(s) through `updateMeta`, a per-folder read-modify-write queue.
- Names starting with `.` or `_` are invisible to the scan (`_trash/`, `_promptolog.json`, `.git`). Only `.txt` and `.md` files are prompts.
- The app never erases a prompt that has text. "Delete" is `trashPrompt`, a move to `_trash/<project>/`; `fs.remove` is called only by `discardIfEmpty`. Deleting a project is `trashProject`: one rename of its folder, sidecar included, into `_trash/`, so that `restoreProject` (or moving the folder back by hand) brings everything back.
- Merging a project into another is `mergeProject`: everything the scan can see in its folder is renamed into the folder of the other, the sidecar entries and `skipped` follow into the sidecar there, and the emptied folder goes to `_trash/` with its own sidecar. `unmergeProject` starts from that folder, and takes back the entries as they are now. Both write the sidecars once, not once per file: a project can hold thousands of prompts.
- File-name lifecycle: a prompt is created with a timestamp-only "provisional" name (`2026-11-11 1524.txt`, see `isProvisionalName`), renamed once after its first line by `finalizeName` when the user leaves it, and never renamed again. Imports and scratchpad captures pass `named: true` to skip the provisional stage.
- Name comparisons (duplicate projects, `uniqueName`) go through `fold()`, which lower-cases and strips accents, so they hold on case-insensitive file systems.

### Identity: `uid` and `id`

`Prompt.id` is `project/fileName`, the address on disk, and changes on rename and move. `Prompt.uid` is assigned per session and survives both; selection, pending edits and React keys use `uid`. `scanLibrary` takes the previous prompts so a rescan keeps their uids, otherwise the open editor would reset.

### The disk queue in `useLibrary`

- Every disk operation goes through `enqueue`, one serial promise chain, so a save can never overtake a rename. New actions should use it rather than calling `library.ts` directly.
- Queued work reads state at execution time through `libRef` / `find(uid)`, not from the closure. `commit` updates the ref and the React state together.
- Typing updates state at once and records the text in `pending`. `flush` writes it 500 ms after the last keystroke, and also on window blur, before the window closes, and before a move, delete, project rename or rescan.
- `settle(uid)` runs when the selection leaves a prompt: discard it if empty, otherwise finalize its name.
- An error inside the queue becomes a toast and the call resolves to `undefined`; callers test for that instead of catching. Two exceptions: `addProject` and `renameProject` throw so the form can show the message, and the first load shows a full-page error.
- There is no file watcher. The library is rescanned when the window regains focus (at most every 3 s), and text still in `pending` wins over what was read from disk.

### Prompts from other tools (`lib/sources/`, `useSources.ts`)

- One reader per tool (`claudeCode.ts`, `codex.ts`, `geminiCli.ts`), each a `SourceReader` turning the tool's files into `SourcePrompt[]` (`text`, `date`, `cwd`, `sourceId`). The comment at the top of each says which layout it reads and which version it was checked against: update it with the code. A reader counts what it does not understand (`unreadable`) and throws `FormatError` only when it understands nothing.
- A new source needs: its id in `SOURCE_IDS` (`types.ts`), its reader in `SOURCES` (`index.ts`), and its files in `src-tauri/capabilities/default.json`. The tools' folders start with a dot, which `$HOME/**` does not match on macOS and Linux, so each file is named on the commands that read (`read-dir`, `read-text-file`, `read-text-file-lines`, `exists`, `stat`) and on no other: this is what makes the import read-only. Do not widen these scopes or attach them to `fs:scope`.
- `linesOf` reads a file at once up to 32 MB and line by line above (`FsAdapter.readLines`, one call to Rust per line, about 0.3 ms each): never read a session file with `readTextFile` directly.
- `noise.ts` says what is left out (commands, short replies, injected text, secrets), `folders.ts` maps a working directory to a project, and `plan.ts` puts them together: `planImport` for the review, `automaticChoice` for the import without one. All pure and tested.
- Writing goes through `importCaptured` of `useLibrary`, which takes a function: it is called inside the disk queue with what the library holds (`known`, `texts`, `projects`) and returns the prompts to add. The review calls it with a function that returns nothing, to learn the same things.
- The settings remember the project chosen for each folder (`folders`). When projects are merged, `refile` of `useSources` points the folders of the merged ones at the project that took them (`refiled` in `folders.ts`), or an import would ask for the old project again. `useLibrary` knows nothing of the sources: `App` hands `refile` to `mergeProjects`, which calls it with the projects that did merge and keeps what it returns for the undo.
- Per source, the settings remember `since` (the date of the newest prompt seen) and `checkedAt` (when the files were last read). The automatic import only takes prompts newer than `since` minus an hour, from files changed after `checkedAt`; it runs after the rescan on window focus, and never before a first, reviewed, import. A folder unticked in the review is added to the excluded folders.
- The browser preview has a home folder of its own (`DEMO_HOME` in `fs/demo.ts`) with an invented Claude Code history, so the review and the automatic import can be tried with `npm run dev`. Reading the real files can only be checked in `npm run tauri dev`.
- `PromptList` renders `PAGE` rows at a time: a history of thousands of prompts is re-rendered at every keystroke otherwise.

### Other cross-file facts

- Ollama is reached through `httpFetch` (the Tauri HTTP plugin), injected into `ollama.ts` as a `FetchLike` so tests can pass a fake. The CSP in `tauri.conf.json` does not allow a direct `fetch` to it. The server URL is hard-coded in both `src/lib/ollama.ts` and `src-tauri/capabilities/default.json`.
- File access is scoped to `$HOME/**` in `capabilities/default.json`, which is why the library folder must be inside the home folder.
- Both import groupers, `suggestGroups` (offline TF-IDF and clustering) and `groupWithOllama`, return `SuggestedGroup[]` (indexes into the pasted texts), so `ImportDialog` treats them the same way.
- `findPatterns` (`patterns.ts`) looks in the same pasted texts for a wording that comes back, and returns indexes too. It does not depend on the grouping: `ImportDialog` runs it once per pasted text, not at each regrouping, so that what was ticked and edited stays. It compares wording, not subject (the comment at its top says how), shares `cluster` with `grouping.ts`, and its thresholds were set by running it on a real library: change them with a real one at hand, the fixtures are too clean to tell. A kept wording is one more item of an `ImportGroup`, with `pinned: true`, in the project `REUSABLE`; `importPrompts` never marks such an item as used.
- `EditorPane` and the `TextEditor` in it (CodeMirror 6) are mounted once per prompt through `key={…uid}`, which is also what drops an Ollama suggestion when the selection moves on. Changes that do not come from typing (a suggestion accepted, a file changed on disk) reach the editor through its `value` and are dispatched with the `fromOutside` annotation, so they are not reported back as edits, and with `isolateHistory`, so each one is a single undo step.
- Both Ollama actions of the editor (`improvePrompt`, `reviewPrompt`) share the `Suggestion` state, the panel and the `AbortController` of `EditorPane`. A review that is not a list of questions throws: an empty list means "nothing is missing" and is shown as such.
- `chat` in `ollama.ts`, which the four Ollama features go through, sends `think: false`, and sends the request once more without it when Ollama answers 400 or an error that mentions thinking. A feature whose box is ticked in Settings (`Thinking`, one flag per `OllamaTask`, held by `useOllama`) passes `think: true`, which leaves the field out: the model then does as it usually does. A new task goes in `OLLAMA_TASKS` and in `THINKING_CHOICES` of `SettingsDialog`.
- The Activity page (`components/Activity.tsx`) takes the place of the editor while no prompt is selected, and is scoped by the list's `View`. Its figures come from `activity.ts`, in local time. The charts are plain HTML and CSS, with no chart library; the calendar shades `--heat-1` to `--heat-4` are fixed values in each colour scheme, not computed.
- Native menus are built from the front end, in `platform.ts`, with `@tauri-apps/api/menu` and `@tauri-apps/api/tray`: no Rust code. "Settings…" is inserted in the default application menu on macOS only (`onSettingsMenu`). The menu bar icon (`setTray`) needs the `tray-icon` feature of the `tauri` crate; it is looked up by id before being created, because it outlives a page reload, and its menu is replaced as a whole each time `lib/tray.ts` lists different prompts. Neither can be seen in the browser preview: check them in `npm run tauri dev`.
- Closing the window hides it (`hideWhenClosed` in `platform.ts`, which needs `core:window:allow-hide`): the app stays in the menu bar. It only does so when the menu bar icon exists, so the window is never hidden with no way back. The window comes back through `bringToFront` (icon menu, global shortcut) or, on macOS, a Dock click, which only Rust sees (`RunEvent::Reopen` in `lib.rs`). Quitting is ⌘Q, or `closeApp`, which destroys the window: the app ends with its last window.
- The modal windows (`SettingsDialog`, `CaptureDialog`, `ConfirmDialog`, `MergeDialog`) are native `<dialog>` elements opened through `components/Modal.tsx`; `ImportDialog` predates it and has its own backdrop. `CaptureDialog` edits the same note as the scratchpad under the list, which is why that text is state of `App`. `SettingsDialog` has three tabs (`components/Tabs.tsx`) and one size, so that it does not move from one tab to the next: the tabs stay in place and the panel under them scrolls. The tab shown is state of `App` too, so that Settings opens again where it was left, after an import for instance.
- `SourcesSettings` is shown twice: as the "Sources" tab of Settings and as the "From other tools" tab of `ImportDialog`. Both can be on screen, since Settings opens over the import view: each field of it follows the setting when that changes elsewhere, and the id of its `<datalist>` comes from `useId`. "Import now…" goes through `reviewFrom` of `App` from both, which closes the window it was asked from. The global shortcut and the menu bar icon open it; in the browser preview, Ctrl+Alt+N does while the page has the focus.
- The width of the list is the CSS variable `--list-width` on `.list-pane`, whose `width` clamps it between 280px and what leaves 340px to the editor; the middle column of the `.app` grid is `auto` and follows. `ListResizer`, inside the pane, writes the variable straight to the style while it is dragged, so that the app is not rendered at each move, and reports the width once, when it is let go: `App` keeps it in state and in localStorage. `LIST_MIN` and `LIST_WIDTH` repeat the 280px and the 340px default of `styles.css`.
- Search is the hand-written substring matcher in `search.ts`. `minisearch` is listed in `package.json` but nothing imports it.
- Stop words and stemming in `keywords.ts` cover French and English, and the test fixtures are French prompts. Keep both languages working when touching search, similarity or grouping.
- Styling is one file, `src/styles.css`, built on the CSS variables at its top. There is no CSS framework.
- The theme (Settings, General) is `system`, `light`, `dark` or `cyberpunk`. `applyTheme` in `platform.ts` writes a chosen one as `data-theme` on the root, and hands Tauri the light or dark that goes with it (`NATIVE_THEME`; `setTheme` of `@tauri-apps/api/app`, permission `core:app:allow-set-app-theme`) for the title bar, the menus and the folder picker; `main.tsx` calls it before the first render. Without the attribute, `prefers-color-scheme` decides. The dark variables are therefore in `styles.css` twice, under the media query and under `:root[data-theme="dark"]`: change both. A colour must come from a variable, or it will not follow the theme.
- `cyberpunk` is the one theme that is more than colours. Its variables are at the top of `styles.css`, after the dark ones, which also apply to it on a dark system and lose by coming first: it has to set every one of them, a new variable included. Its shapes, lettering and glitches are the last section of the file, and must stay last for the same reason. A new theme needs its name in `Theme` and `NATIVE_THEME`, its label in `THEMES` of `SettingsDialog`, and its block of variables.
- In that section, a corner is cut with `clip-path`, which hides what is drawn outside the box: a focus ring goes inside (`outline-offset`), a shadow is lost, and a field shows the focus with its border. The cut takes the border with it, and a gradient draws it again from `--cut`, `--edge` and `--edge-width`: a rule that changes one of them must be at least as specific as the one that cut the corner. A text area is cut at the top, its bottom right corner being the handle that resizes it.
- Its typeface is Rajdhani (`--display`, from `@fontsource/rajdhani`): `main.tsx` imports the weights 600 and 700 and the Latin subsets, and nothing else, so another weight is drawn with the nearest of the two. It is for the titles, the labels and the buttons; the text of a prompt keeps `--ui` and `--mono`, in the list as in the editor. Its capitals are wider than the text they replace, so its buttons are smaller and have less room at the sides: the row of buttons above the editor must be no longer than in the other themes, where it already takes the width of the default window. Compare the `scrollWidth` of `.editor-head` in both when their lettering changes.
- Its glitches are three sets of keyframes, each played once and all under `prefers-reduced-motion: no-preference`: `cyber-glitch` (the name of the app), `cyber-jolt` (what is pointed at) and `cyber-select` (what is chosen), the rule of the last one after the rule of the second. `cyber-select` moves the item sideways and replaces its `clip-path` while it plays, which is why `.rows` hides what goes over its sides. The tiles of the Activity page share their rows (`subgrid`), so that their figures stay side by side when a label in capitals takes two lines.
- The version number is repeated in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
