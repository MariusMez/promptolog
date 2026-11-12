import type { FsAdapter, FsEntry } from "./types";

interface Node {
  content: string | null; // null = folder
  mtime: number;
  birthtime: number;
}

const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "") || "/";
const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";

/**
 * A file system kept in memory. Used by the unit tests and by `npm run dev`
 * in a plain browser, where there is no Tauri and no disk access.
 */
export function createMemoryFs(now: () => number = Date.now): FsAdapter & { dump(): Record<string, string | null> } {
  const nodes = new Map<string, Node>([["/", { content: null, mtime: 0, birthtime: 0 }]]);

  const need = (path: string): Node => {
    const node = nodes.get(norm(path));
    if (!node) throw new Error(`No such file or directory: ${path}`);
    return node;
  };

  const fs: FsAdapter & { dump(): Record<string, string | null> } = {
    async readDir(path) {
      const dir = norm(path);
      if (need(dir).content !== null) throw new Error(`Not a directory: ${path}`);
      const prefix = dir === "/" ? "/" : dir + "/";
      const entries: FsEntry[] = [];
      for (const [p, node] of nodes) {
        if (p !== dir && p.startsWith(prefix) && !p.slice(prefix.length).includes("/")) {
          entries.push({
            name: p.slice(prefix.length),
            isDirectory: node.content === null,
            isFile: node.content !== null,
          });
        }
      }
      return entries;
    },
    async readTextFile(path) {
      const node = need(path);
      if (node.content === null) throw new Error(`Is a directory: ${path}`);
      return node.content;
    },
    async *readLines(path) {
      const lines = (await fs.readTextFile(path)).split("\n");
      if (lines[lines.length - 1] === "") lines.pop(); // the end of the last line starts no new one
      yield* lines;
    },
    async writeTextFile(path, content) {
      const p = norm(path);
      if (need(parentOf(p)).content !== null) throw new Error(`Not a directory: ${parentOf(p)}`);
      const existing = nodes.get(p);
      const t = now();
      nodes.set(p, { content, mtime: t, birthtime: existing?.birthtime ?? t });
    },
    async mkdir(path) {
      const parts = norm(path).split("/").filter(Boolean);
      let current = "";
      for (const part of parts) {
        current += "/" + part;
        const node = nodes.get(current);
        if (node && node.content !== null) throw new Error(`File exists: ${current}`);
        if (!node) nodes.set(current, { content: null, mtime: now(), birthtime: now() });
      }
    },
    async exists(path) {
      return nodes.has(norm(path));
    },
    async rename(from, to) {
      const a = norm(from);
      const b = norm(to);
      need(a);
      need(parentOf(b));
      if (nodes.has(b)) throw new Error(`File exists: ${to}`);
      for (const [p, node] of [...nodes]) {
        if (p === a || p.startsWith(a + "/")) {
          nodes.delete(p);
          nodes.set(b + p.slice(a.length), node);
        }
      }
    },
    async remove(path) {
      const p = norm(path);
      need(p);
      for (const key of [...nodes.keys()]) if (key === p || key.startsWith(p + "/")) nodes.delete(key);
    },
    async stat(path) {
      const node = need(path);
      return { mtime: node.mtime, birthtime: node.birthtime, size: new TextEncoder().encode(node.content ?? "").length };
    },
    dump() {
      const out: Record<string, string | null> = {};
      for (const [p, node] of [...nodes].sort(([a], [b]) => a.localeCompare(b))) out[p] = node.content;
      return out;
    },
  };
  return fs;
}
