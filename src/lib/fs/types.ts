/** The few file operations Promptolog needs. Two implementations: Tauri and in-memory. */
export interface FsEntry {
  name: string;
  isDirectory: boolean;
  isFile: boolean;
}

export interface FsStat {
  /** Milliseconds since epoch, or null when the platform does not report it. */
  mtime: number | null;
  birthtime: number | null;
}

export interface FsAdapter {
  readDir(path: string): Promise<FsEntry[]>;
  readTextFile(path: string): Promise<string>;
  writeTextFile(path: string, content: string): Promise<void>;
  /** Creates parent folders too; no error if the folder already exists. */
  mkdir(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  stat(path: string): Promise<FsStat>;
}

/** Join path parts with "/", which macOS, Linux and Windows all accept. */
export function joinPath(...parts: string[]): string {
  return parts
    .filter((p) => p !== "")
    .map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, "") : p.replace(/^[\\/]+|[\\/]+$/g, "")))
    .join("/");
}
