import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory } from "@codemirror/commands";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Annotation, EditorState } from "@codemirror/state";
import { crosshairCursor, drawSelection, EditorView, keymap, placeholder, rectangularSelection } from "@codemirror/view";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";

/** What a parent can ask of the editor. */
export interface TextEditorHandle {
  focus: () => void;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  ref?: Ref<TextEditorHandle>;
}

/** Marks a change that came from outside (file changed on disk, suggestion accepted), not from typing. */
const fromOutside = Annotation.define<boolean>();

/**
 * A plain text editor: soft wrap, undo history, find (⌘F), multiple cursors.
 * No syntax highlighting – prompts are plain text.
 */
export function TextEditor({ value, onChange, autoFocus, ref }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  useImperativeHandle(ref, () => ({ focus: () => viewRef.current?.focus() }), []);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          drawSelection(),
          EditorState.allowMultipleSelections.of(true),
          rectangularSelection(),
          crosshairCursor(),
          EditorView.lineWrapping,
          highlightSelectionMatches(),
          search({ top: true }),
          placeholder("Write your prompt…"),
          keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
          EditorView.contentAttributes.of({ "aria-label": "Prompt text" }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((t) => t.annotation(fromOutside))) {
              onChangeRef.current(update.state.doc.toString());
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    if (autoFocus) view.focus();
    return () => view.destroy();
    // The editor is created once per prompt (the parent gives it a key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (view && value !== view.state.doc.toString()) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
        // Its own step in the undo history, never merged with what was typed just before.
        annotations: [fromOutside.of(true), isolateHistory.of("full")],
      });
    }
  }, [value]);

  return <div className="text-editor" ref={host} />;
}
