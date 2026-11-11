import { useCallback, useEffect, useRef, useState } from "react";
import { listModels } from "./lib/ollama";
import { getSavedModel, httpFetch, saveModel } from "./lib/platform";

/** Detects a local Ollama server and remembers which model to use. `models === null` means "not running". */
export function useOllama() {
  const [models, setModels] = useState<string[] | null>(null);
  const [model, setModelState] = useState<string>(() => getSavedModel() ?? "");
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

  return { models, model, setModel, refresh, ready: !!models && models.length > 0 && model !== "" };
}

export type OllamaApi = ReturnType<typeof useOllama>;
