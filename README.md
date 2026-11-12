# Promptolog

A desktop app to write, store and find prompts. Works offline. Each prompt is a plain text file, grouped in one folder per project.

Built with Tauri 2, React and TypeScript.

## Run it

Prerequisites: Node 20+, Rust (stable), and on macOS the Xcode command line tools.

```sh
npm install
npm run tauri dev      # run the app with hot reload
npm run tauri build    # build Promptolog.app / the .dmg into src-tauri/target/release/bundle
```

Other commands:

```sh
npm test               # unit tests (library, search, grouping, activity, Ollama client)
npm run dev            # UI only, in a browser, with an in-memory demo library
npm run build          # type-check and build the front end
```

In RustRover, open the project folder; the Rust crate is in `src-tauri/`.

## How it works for the user

- **Write first.** `⌘N` opens an empty prompt, you type, it is saved as you go. The first line is the title.
- **Scratchpad.** The box under the list is always there: type an idea, `⌘↵` saves it to the Inbox without leaving the prompt you were reading. From any application, `Ctrl+Alt+N` brings the window forward with the same note in a larger box, ready to type.
- **Projects.** One folder per project, plus an Inbox for what is not filed yet. Move a prompt with the Project menu above the editor. Rename or delete a project with the links next to its name, above its list.
- **To use / Used.** A new prompt is "to use". Copy (`⌘⇧C`, or the button on a row) puts the text on the clipboard and marks it as used; it stays in the project as history. Undo is offered each time.
- **Search.** `⌘K` (or `⌘⇧F`) searches every project at once, ignoring case and accents.
- **Already written?** While you write, the footer points to earlier prompts that share most of their vocabulary.
- **Menu bar icon.** While the app runs, its icon in the menu bar (the system tray on Windows and Linux) lists the newest prompts to use and those used last: choose one to copy it, from any application. "New prompt…" opens the larger scratchpad box. Closing the window does not quit the app: it stays in the menu bar, and the icon (or the Dock, on macOS) opens the window again. Quit with `⌘Q` or "Quit Promptolog" in the icon's menu.
- **Activity.** Each prompt keeps the moment it was first written. The Activity page, at the bottom of the sidebar, shows the prompts written per day, the hours and weekdays you write on, and your work sessions: runs of prompts started less than an hour apart (you can change that pause in Settings). It covers what the list shows, everything or one project. Imported prompts are not counted, since nobody knows when they were written.
- **Import.** Paste the content of one or several editor tabs. It is split into prompts on blank lines, grouped into suggested projects, and you correct the grouping before importing.
- **Settings.** `⌘,`, the Settings entry at the bottom of the sidebar, or "Settings…" in the application menu on macOS: the prompts folder, the pause that ends a work session, the Ollama model, and which of its three actions may let that model think before it answers.
- **Ollama (optional).** When a local Ollama server is running, the import can ask a model to group the prompts, and the editor footer offers two actions. "What is missing?" lists three to five questions, in the language of the prompt, about what an AI would have to guess; "Add to my prompt" puts them under your text for you to answer in your own words, and `⌘Z` removes them. "Improve with Ollama" suggests a rewrite instead. Neither changes your text until you accept. Nothing is sent outside the machine.

## Where the data lives

By default `~/Promptolog` (change it in Settings). The folder must be inside your home folder.

```
~/Promptolog/
  Inbox/
  My project/
    2026-11-11 1524 first words of the prompt.txt   <- the prompt, nothing else
    _promptolog.json                                <- first-written / used dates, per file name
  _trash/                                           <- deleted prompts and projects
```

- A prompt file contains only the prompt text. `.txt` and `.md` files you drop into a project folder show up as prompts.
- A new file is first named with its timestamp, then renamed once after its first line when you leave the prompt. Later edits do not rename it.
- "Delete" moves the file to `_trash/`. The app never erases a prompt that has text.
- Deleting a project moves its whole folder to `_trash/`, under its own name (or `name (2)` when that one is taken). Move the folder back to bring the project back with its dates.
- If you rename a file outside the app, its used date is lost (the prompt shows as "to use"). The date it was written is read back from the timestamp at the start of the file name, so keep that part.

Sync and backup: put the folder in iCloud Drive or Dropbox, or make it a Git repository. The app re-reads the folder each time its window regains focus.

## Code map

```
src/
  lib/
    library.ts     the on-disk library: scan, create, save, rename, move, trash, import
    text.ts        titles, previews, file names, splitting pasted text
    search.ts      search, highlighting, "similar prompt" detection
    keywords.ts    keyword and URL extraction (French + English stop words)
    grouping.ts    offline project suggestions for the import (TF-IDF + clustering)
    activity.ts    writing activity: prompts per day, hour and weekday, work sessions
    tray.ts        which prompts the menu bar icon lists
    ollama.ts      optional local Ollama client: list models, improve, review, group
    platform.ts    everything Tauri-specific (clipboard, folder picker, hotkey, menus, menu bar icon, HTTP)
    fs/            file-system adapters: Tauri plugin, and in-memory for tests and browser preview
  useLibrary.ts    React state + actions, with a queue so disk operations never overlap
  useOllama.ts     detects Ollama and remembers the chosen model
  useTray.ts       keeps the menu of the menu bar icon in step with the library
  components/      Sidebar, PromptList (with the scratchpad), EditorPane, TextEditor, Activity, ImportDialog,
                   and the modal windows built on Modal: SettingsDialog, CaptureDialog, ConfirmDialog
src-tauri/
  src/lib.rs               registers the plugins, and shows the window again on a Dock click (macOS)
  capabilities/*.json      what the window is allowed to do (files under $HOME, clipboard write,
                           folder picker, hotkey, menu bar icon, HTTP to 127.0.0.1:11434 only)
  tauri.conf.json          window, CSP, bundle
tests/             Vitest unit tests
```

Things you may want to change:

- Global hotkey: `QUICK_CAPTURE_SHORTCUT` in `src/lib/platform.ts`.
- Grouping sensitivity: `DEFAULT_THRESHOLD` in `src/lib/grouping.ts`.
- The default pause that ends a work session (the user changes it in Settings): `SESSION_GAP_MINUTES` in `src/lib/activity.ts`.
- How many prompts the menu bar icon lists: `TRAY_TO_USE` and `TRAY_USED` in `src/lib/tray.ts`.
- Ollama prompts: `IMPROVE_SYSTEM`, `REVIEW_SYSTEM` and `GROUP_SYSTEM` in `src/lib/ollama.ts`.

## Known limits of this first version

- Not yet run on macOS by its author: it was built and exercised on Linux (see the spec in the Claude project for what was tested).
- No file watcher: external changes appear when the window regains focus.
- The library folder must be inside the home folder.
- The Ollama features were tried against one real model only (`gemma4:31b-mlx`, Ollama 0.40.16), on a few prompts in French and in English; the unit tests use a stand-in server that mimics the documented API.
- An Ollama answer is not streamed: nothing shows until it is complete. Unless Settings allow it for an action, the model is asked not to think before answering: that model then answers in 2 to 4 seconds instead of 9 to 110, with questions that are a little less sharp when the prompt is already precise.
- What a model without thinking answers to that request was not tried. When Ollama refuses it, the app asks once more without it.
