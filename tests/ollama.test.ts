import { describe, expect, it } from "vitest";
import {
  groupWithOllama,
  improvePrompt,
  listModels,
  OLLAMA_URL,
  reviewPrompt,
  withQuestions,
  type FetchLike,
} from "../src/lib/ollama";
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

  it("asks what is missing from a prompt and returns the questions", async () => {
    const { fetchFn, calls } = fakeOllama(() =>
      JSON.stringify({ questions: ["Quelles colonnes faut-il exporter ?", "  Quel séparateur :\nvirgule ou point-virgule ?  "] }),
    );
    expect(await reviewPrompt(fetchFn, "llama3.2:latest", "ajoute export csv facture")).toEqual([
      "Quelles colonnes faut-il exporter ?",
      "Quel séparateur : virgule ou point-virgule ?",
    ]);
    expect(calls[0].body).toMatchObject({ model: "llama3.2:latest", stream: false });
    expect(calls[0].body.format.properties.questions).toEqual({ type: "array", items: { type: "string" } });
    expect(calls[0].body.messages[0].content).toMatch(/same language/);
    expect(calls[0].body.messages[1].content).toBe("ajoute export csv facture"); // the prompt, as written
  });

  it("returns no question for a prompt that is already clear", async () => {
    const { fetchFn } = fakeOllama(() => '{"questions": []}');
    expect(await reviewPrompt(fetchFn, "m", "Add a CSV export of the invoices, one line per invoice.")).toEqual([]);
  });

  it("keeps five questions at most, without list markers, blanks or repeats", async () => {
    const { fetchFn } = fakeOllama(() =>
      JSON.stringify({ questions: ["1. One?", "- Two?", "", "Two?", 3, "* Three?", "2) Four?", "• Five?", "Six?"] }),
    );
    expect(await reviewPrompt(fetchFn, "m", "x")).toEqual(["One?", "Two?", "Three?", "Four?", "Five?"]);
  });

  it("fails, rather than saying nothing is missing, when the review is not a list of questions", async () => {
    for (const answer of ["Sorry, I cannot do that.", "", "null", '{"questions": "Which columns?"}', '{"answer": 42}']) {
      const { fetchFn } = fakeOllama(() => answer);
      await expect(reviewPrompt(fetchFn, "m", "x"), answer).rejects.toThrow(/list of questions/);
    }
    const { fetchFn } = fakeOllama(() => "");
    await expect(reviewPrompt(fetchFn, "missing", "x")).rejects.toThrow(/not found/);
  });

  it("adds the questions under the prompt as a list", () => {
    expect(withQuestions("ajoute export csv facture\n\n", ["Quelles colonnes ?", "Quel séparateur ?"])).toBe(
      "ajoute export csv facture\n\n- Quelles colonnes ?\n- Quel séparateur ?",
    );
    expect(withQuestions("  \n", ["Which columns?"])).toBe("- Which columns?");
    expect(withQuestions("as written \n", [])).toBe("as written \n");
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
