import { describe, expect, it } from "vitest";
import {
  challengePrompt,
  groupWithOllama,
  improvePrompt,
  listModels,
  OLLAMA_URL,
  reviewPrompt,
  tidyPattern,
  withChallenge,
  withQuestions,
  type FetchLike,
} from "../src/lib/ollama";
import { INBOX } from "../src/lib/types";

/**
 * A stand-in for Ollama that answers with the response shapes of its API reference.
 * `refusal` is what it answers, when given, to a request that carries the `think` field.
 */
function fakeOllama(reply: (body: any) => string, refusal?: { status: number; error?: string }) {
  const calls: { url: string; body: any }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, body });
    if (url === `${OLLAMA_URL}/api/tags`) {
      return Response.json({ models: [{ name: "llama3.2:latest" }, { name: "nomic-embed-text:latest" }, { name: "gemma3:4b" }] });
    }
    if (url === `${OLLAMA_URL}/api/chat`) {
      if (body.model === "missing") return Response.json({ error: 'model "missing" not found, try pulling it first' }, { status: 404 });
      if (refusal && "think" in body) {
        return refusal.error ? Response.json({ error: refusal.error }, { status: refusal.status }) : new Response("", { status: refusal.status });
      }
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
    const { fetchFn, calls } = fakeOllama(() => "");
    await expect(improvePrompt(fetchFn, "missing", "x")).rejects.toThrow(/not found/);
    expect(calls).toHaveLength(1); // nothing to do with thinking: not asked twice
  });

  it("asks the model not to think first, unless thinking is allowed", async () => {
    const { fetchFn, calls } = fakeOllama(() => '{"questions": []}');
    await improvePrompt(fetchFn, "m", "x");
    await reviewPrompt(fetchFn, "m", "x");
    await groupWithOllama(fetchFn, "m", ["a"]);
    expect(calls.map((c) => c.body.think)).toEqual([false, false, false]);
    await tidyPattern(fakeOllama(() => "x").fetchFn, "m", "x", []);

    calls.length = 0;
    await improvePrompt(fetchFn, "m", "x", { think: true });
    await reviewPrompt(fetchFn, "m", "x", { think: true });
    await groupWithOllama(fetchFn, "m", ["a"], { think: true });
    expect(calls.map((c) => "think" in c.body)).toEqual([false, false, false]); // left to the model, which thinks if it can
  });

  it("asks once more, without that field, when Ollama refuses it", async () => {
    const refusals = [
      { status: 400, error: '"llama3.2:latest" does not support thinking' },
      { status: 400 }, // refused as invalid, with no reason given
      { status: 500, error: "unknown field: think" },
    ];
    for (const refusal of refusals) {
      const { fetchFn, calls } = fakeOllama(() => "Bonjour.", refusal);
      expect(await improvePrompt(fetchFn, "llama3.2:latest", "bonjour")).toBe("Bonjour.");
      expect(calls.map((c) => "think" in c.body)).toEqual([true, false]);
      expect({ ...calls[0].body, think: undefined }).toEqual({ ...calls[1].body, think: undefined }); // the same request otherwise
    }
  });

  it("reports the error of the second request when that one fails too", async () => {
    const fetchFn: FetchLike = async (_url, init) =>
      "think" in JSON.parse(String(init?.body))
        ? Response.json({ error: "think is not supported" }, { status: 400 })
        : Response.json({ error: "out of memory" }, { status: 500 });
    await expect(improvePrompt(fetchFn, "m", "x")).rejects.toThrow("out of memory");
  });

  it("does not ask twice for a failure that has another cause", async () => {
    const { fetchFn, calls } = fakeOllama(() => "", { status: 500, error: "out of memory" });
    await expect(improvePrompt(fetchFn, "m", "x")).rejects.toThrow("out of memory");
    expect(calls).toHaveLength(1);

    // With thinking allowed, the field was not sent: there is nothing to take out of the request.
    const invalid: FetchLike = async () => Response.json({ error: "invalid format schema" }, { status: 400 });
    let asked = 0;
    await expect(reviewPrompt((url, init) => (asked++, invalid(url, init)), "m", "x", { think: true })).rejects.toThrow("invalid format schema");
    expect(asked).toBe(1);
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

  it("challenges the idea of a prompt: its premises, a position and what to do first", async () => {
    const { fetchFn, calls } = fakeOllama(() =>
      JSON.stringify({
        premises: [
          { premise: "La synchronisation actuelle gêne les utilisateurs.", push: "  Rien ne le montre.\nQui s'en est plaint ?  " },
          { premise: "", push: "- Pourquoi des CRDT ?" },
        ],
        verdict: "Prématuré, sauf si des conflits sont constatés.",
        next: "1. Relever les conflits d'une semaine.",
      }),
    );
    expect(await challengePrompt(fetchFn, "llama3.2:latest", "ajoute une synchro temps réel avec CRDT")).toEqual({
      premises: [
        { premise: "La synchronisation actuelle gêne les utilisateurs.", push: "Rien ne le montre. Qui s'en est plaint ?" },
        { premise: "", push: "Pourquoi des CRDT ?" },
      ],
      verdict: "Prématuré, sauf si des conflits sont constatés.",
      next: "Relever les conflits d'une semaine.",
    });
    expect(calls[0].body).toMatchObject({ model: "llama3.2:latest", stream: false, think: false });
    expect(calls[0].body.format.required).toEqual(["premises", "verdict", "next"]);
    expect(calls[0].body.messages[0].content).toMatch(/language the prompt is written in/);
    expect(calls[0].body.messages[1].content).toBe("ajoute une synchro temps réel avec CRDT"); // the prompt, as written
  });

  it("has nothing to say against a prompt that leaves nothing to challenge", async () => {
    const nothing = { premises: [], verdict: "", next: "" };
    const { fetchFn } = fakeOllama(() => JSON.stringify(nothing));
    expect(await challengePrompt(fetchFn, "m", "Fix the typo in the README.")).toEqual(nothing);
    // A position with no premise under it is not shown either.
    const opinion = fakeOllama(() => JSON.stringify({ premises: [], verdict: "Fine.", next: "Send it." }));
    expect(await challengePrompt(opinion.fetchFn, "m", "x")).toEqual(nothing);
  });

  it("puts each premise before what is said against it, under the prompt", () => {
    const challenge = {
      premises: [
        { premise: "La synchronisation actuelle gêne les utilisateurs.", push: "Rien ne le montre. Qui s'en est plaint ?" },
        { premise: "", push: "Pourquoi des CRDT ?" },
      ],
      verdict: "Prématuré.",
      next: "Relever les conflits.",
    };
    expect(withChallenge("Ajoute une synchro.\n", challenge)).toBe(
      "Ajoute une synchro.\n\n- La synchronisation actuelle gêne les utilisateurs. Rien ne le montre. Qui s'en est plaint ?\n- Pourquoi des CRDT ?",
    );
    expect(withChallenge("Corrige la faute.", { premises: [], verdict: "", next: "" })).toBe("Corrige la faute.");
  });

  it("keeps four premises at most, without repeats or entries that are not premises", async () => {
    const push = (n: number) => ({ premise: `P${n}`, push: `Why ${n}?` });
    const { fetchFn } = fakeOllama(() => JSON.stringify({ premises: [push(1), "two", null, push(1), push(2), push(3), push(4), push(5)], verdict: 3 }));
    expect(await challengePrompt(fetchFn, "m", "x")).toEqual({ premises: [push(1), push(2), push(3), push(4)], verdict: "", next: "" });
  });

  it("fails, rather than saying there is nothing to challenge, when the answer is not a list of premises", async () => {
    const answers = [
      "Sorry, I cannot do that.",
      "",
      "null",
      '{"premises": "None"}',
      '{"verdict": "Fine."}',
      // Objections were made, in a shape that cannot be shown: not "nothing to challenge".
      '{"premises": ["The pain is assumed.", "Users is not a person."], "verdict": "Premature.", "next": "Ask one user."}',
      '{"premises": [{"premise": "It is a typo.", "push": ""}], "verdict": "Fine.", "next": "Send it."}',
    ];
    for (const answer of answers) {
      const { fetchFn } = fakeOllama(() => answer);
      await expect(challengePrompt(fetchFn, "m", "x"), answer).rejects.toThrow(/list of premises/);
    }
    const { fetchFn } = fakeOllama(() => "");
    await expect(challengePrompt(fetchFn, "missing", "x")).rejects.toThrow(/not found/);
  });

  it("adds the questions under the prompt as a list", () => {
    expect(withQuestions("ajoute export csv facture\n\n", ["Quelles colonnes ?", "Quel séparateur ?"])).toBe(
      "ajoute export csv facture\n\n- Quelles colonnes ?\n- Quel séparateur ?",
    );
    expect(withQuestions("  \n", ["Which columns?"])).toBe("- Which columns?");
    expect(withQuestions("as written \n", [])).toBe("as written \n");
  });

  it("asks for a tidier wording, with some of the prompts it was found in, and keeps the … of the answer", async () => {
    const wording = "… une code review de cette pr …";
    const examples = Array.from({ length: 7 }, (_, i) => `Fais une code review de cette PR :\nhttps://github.com/moi/facturo/pull/${i + 1}`);
    const { fetchFn, calls } = fakeOllama(() => "```\nFais une code review de cette PR : ...\n```");
    expect(await tidyPattern(fetchFn, "llama3.2:latest", wording, examples)).toBe("Fais une code review de cette PR : …");
    expect(calls[0].body).toMatchObject({ model: "llama3.2:latest", stream: false, think: false });
    const asked: string = calls[0].body.messages[1].content;
    expect(asked).toContain(`Template:\n${wording}`);
    expect(asked).toContain("[1] Fais une code review de cette PR : https://github.com/moi/facturo/pull/1"); // on one line
    expect(asked).toContain("[5] ");
    expect(asked).not.toContain("[6] "); // enough to see what changes

    calls.length = 0;
    await tidyPattern(fetchFn, "m", "Traite cette issue : …", [], { think: true });
    expect("think" in calls[0].body).toBe(false);
  });

  it("refuses a tidied wording that lost all its …, or got more of them, or that is empty", async () => {
    const filled = fakeOllama(() => "Fais une code review de cette PR : https://github.com/moi/facturo/pull/1");
    await expect(tidyPattern(filled.fetchFn, "m", "… une code review de cette pr …", [])).rejects.toThrow(/did not keep/);
    const more = fakeOllama(() => "Fais une code review de … : …");
    await expect(tidyPattern(more.fetchFn, "m", "Fais une code review de cette PR : …", [])).rejects.toThrow(/did not keep/);
    await expect(tidyPattern(more.fetchFn, "m", "Relis ton dernier message.", [])).rejects.toThrow(/did not keep/);
    await expect(tidyPattern(fakeOllama(() => "  ").fetchFn, "m", "Traite cette issue : …", [])).rejects.toThrow(/returned nothing/);
    await expect(tidyPattern(fakeOllama(() => "").fetchFn, "missing", "Traite cette issue : …", [])).rejects.toThrow(/not found/);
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
