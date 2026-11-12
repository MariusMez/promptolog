import { exists, mkdir, readDir, readTextFile, readTextFileLines, remove, rename, stat, writeTextFile } from "@tauri-apps/plugin-fs";
import type { FsAdapter } from "./types";

/** Real files, through Tauri's fs plugin. Access is limited to the home folder (see capabilities/default.json). */
export const tauriFs: FsAdapter = {
  async readDir(path) {
    const entries = await readDir(path);
    return entries.map((e) => ({ name: e.name, isDirectory: e.isDirectory, isFile: e.isFile }));
  },
  readTextFile: (path) => readTextFile(path),
  async *readLines(path) {
    // Leaving the loop early closes the file: the plugin's iterator does it when it is returned.
    for await (const line of await readTextFileLines(path)) yield line;
  },
  writeTextFile: (path, content) => writeTextFile(path, content),
  mkdir: (path) => mkdir(path, { recursive: true }),
  exists: (path) => exists(path),
  rename: (from, to) => rename(from, to),
  remove: (path) => remove(path),
  async stat(path) {
    const info = await stat(path);
    return {
      mtime: info.mtime ? info.mtime.getTime() : null,
      birthtime: info.birthtime ? info.birthtime.getTime() : null,
      size: info.size,
    };
  },
};
