import { useCallback, useEffect, useRef, useState } from "react";
import { listModels, type OllamaTask, type Thinking } from "./lib/ollama";
import { getSavedModel, getThinking, httpFetch, saveModel, saveThinking } from "./lib/platform";

/**
 * Detects a local Ollama server and remembers which model to use, and for which
 * tasks it may think before answering. `models === null` means "not running".
 */
export function useOllama() {
  const [models, setModels] = useState<string[] | null>(null);
  const [model, setModelState] = useState<string>(() => getSavedModel() ?? "");
  const [thinking, setThinkingState] = useState<Thinking>(getThinking);
  const lastCheck = useRef(0);

  const refresh = useCallback(async (force = false) => {
    if (!force && Date.now() - lastCheck.current < 15_000) return;
    lastCheck.current = Date.now();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1500);
    try {
      const found = await listModels(httpFetch, controller.signal);
      setModels(found);
      setModelState((current) => (found.includes(current) ? current : (found[0] ?? "")));
    } catch {
      setModels(null);
    } finally {
      window.clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    void refresh(true);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  const setModel = useCallback((name: string) => {
    setModelState(name);
    saveModel(name);
  }, []);

  const setThinking = (task: OllamaTask, allowed: boolean) => {
    const next = { ...thinking, [task]: allowed };
    setThinkingState(next);
    saveThinking(next);
  };

  return { models, model, setModel, thinking, setThinking, refresh, ready: !!models && models.length > 0 && model !== "" };
}

export type OllamaApi = ReturnType<typeof useOllama>;
