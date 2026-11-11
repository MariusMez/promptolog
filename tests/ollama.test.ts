import { describe, expect, it } from "vitest";
import { groupWithOllama, improvePrompt, listModels, OLLAMA_URL, type FetchLike } from "../src/lib/ollama";
import { INBOX } from "../src/lib/types";

/** A stand-in for Ollama that answers with the response shapes of its API reference. */
function fakeOllama(reply: (body: any) => string) {
  const calls: { url: string; body: any }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, body });
    if (url === `${OLLAMA_URL}/api/tags`) {
      return Response.json({ models: [{ name: "llama3.2:latest" }, { name: "nomic-embed-text:latest" }, { name: "gemma3:4b" }] });
    }
    if (url === `${OLLAMA_URL}/api/chat`) {
      if (body.model === "missing") return Response.json({ error: 'model "missing" not found, try pulling it first' }, { status: 404 });
      return Response.json({ model: body.model, message: { role: "assistant", content: reply(body) }, done: true });
    }
    return new Response("not found", { status: 404 });
  };
  return { fetchFn, calls };
}

describe("Ollama client", () => {
  it("lists chat models and skips embedding models", async () => {
    const { fetchFn } = fakeOllama(() => "");
    expect(await listModels(fetchFn)).toEqual(["gemma3:4b", "llama3.2:latest"]);
  });

  it("asks for an improved prompt and returns plain text", async () => {
    const { fetchFn, calls } = fakeOllama(() => "```\nAjoute un export CSV des factures.\n```");
    expect(await improvePrompt(fetchFn, "llama3.2:latest", "ajoute export csv facture")).toBe("Ajoute un export CSV des factures.");
    expect(calls[0].body).toMatchObject({ model: "llama3.2:latest", stream: false });
    expect(calls[0].body.messages.map((m: any) => m.role)).toEqual(["system", "user"]);
    expect(calls[0].body.messages[1].content).toBe("ajoute export csv facture");
  });

  it("reports Ollama's own error message", async () => {
    const { fetchFn } = fakeOllama(() => "");
    await expect(improvePrompt(fetchFn, "missing", "x")).rejects.toThrow(/not found/);
  });

  it("files prompts batch by batch and keeps project names consistent", async () => {
    const texts = ["facture TVA", "serveur nginx", "export des factures", "???", "certificat du serveur"];
    const { fetchFn, calls } = fakeOllama((body) => {
      const user: string = body.messages[1].content;
      const assignments = [...user.matchAll(/^\[(\d+)\] (.*)$/gm)].map(([, id, text]) => ({
        id: Number(id),
        project: /factur/.test(text) ? "facturation" : /serveur/.test(text) ? "Serveurs" : "inbox",
      }));
      return JSON.stringify({ assignments });
    });
    const progress: number[] = [];
    const groups = await groupWithOllama(fetchFn, "llama3.2:latest", texts, {
      existingProjects: [INBOX, "Facturation"],
      batchSize: 2,
      onProgress: (done) => progress.push(done),
    });
    expect(groups).toEqual([
      { name: "Facturation", items: [0, 2] }, // reused the existing project's spelling
      { name: "Serveurs", items: [1, 4] },
      { name: INBOX, items: [3] },
    ]);
    expect(progress).toEqual([2, 4, 5]);
    expect(calls).toHaveLength(3);
    expect(calls[0].body.format.required).toEqual(["assignments"]);
    expect(calls[1].body.messages[1].content).toContain('Known projects: ["Facturation","Serveurs"]');
  });

  it("leaves a batch in the Inbox when the model does not return JSON", async () => {
    const { fetchFn } = fakeOllama(() => "Sorry, I cannot do that.");
    expect(await groupWithOllama(fetchFn, "m", ["a", "b"])).toEqual([{ name: INBOX, items: [0, 1] }]);
  });
});
