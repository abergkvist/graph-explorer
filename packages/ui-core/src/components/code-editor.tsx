import { useEffect, useRef } from "react";
import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { bracketMatching, HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { cypher } from "@codemirror/legacy-modes/mode/cypher";
import { EditorState, Prec } from "@codemirror/state";
import { drawSelection, EditorView, keymap, lineNumbers } from "@codemirror/view";
import type { SchemaNames } from "@graph-explorer/normalizer";
import { tags } from "@lezer/highlight";
import { completeCallable, completeKeyword, completeNames } from "../completion.ts";

// Colours are CSS variables, so the editor follows the theme by itself.
const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--syntax-keyword)", fontWeight: "600" },
  { tag: [tags.string, tags.atom], color: "var(--syntax-string)" },
  { tag: [tags.standard(tags.variableName), tags.definition(tags.variableName)], color: "var(--syntax-builtin)" },
  { tag: tags.comment, color: "var(--muted-foreground)", fontStyle: "italic" },
]);

const chrome = EditorView.theme({
  "&": { fontSize: "12px", border: "1px solid var(--input)", borderRadius: "var(--radius)" },
  "&.cm-focused": { outline: "2px solid var(--ring)", outlineOffset: "-1px" },
  ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" },
  ".cm-content": { caretColor: "var(--foreground)" },
  ".cm-cursor": { borderLeftColor: "var(--foreground)" },
  ".cm-tooltip": { backgroundColor: "var(--background)", color: "var(--foreground)", border: "1px solid var(--border)" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--accent)", color: "var(--accent-foreground)" },
  ".cm-gutters": { backgroundColor: "var(--muted)", color: "var(--muted-foreground)", borderRight: "1px solid var(--border)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "var(--selection)" },
});

interface Props {
  value: string;
  onChange(value: string): void;
  /** Mod-Enter */
  onRun(): void;
  /** Shift-Mod-Enter, with the main selection's text, or the whole document when nothing is selected. */
  onRunSelection?(text: string): void;
  label: string;
  /** Database names to complete; none until they are read. */
  names?: SchemaNames;
  /** The main selection's text, "" when nothing is selected. Called only when it changes. */
  onSelectionChange?(text: string): void;
}

export function CodeEditor({ value, onChange, onRun, onRunSelection, label, names, onSelectionChange }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  // The editor is created once; it calls whatever handlers are current.
  const handlers = useRef({ onChange, onRun, onRunSelection, names, onSelectionChange });
  handlers.current = { onChange, onRun, onRunSelection, names, onSelectionChange };
  const selected = useRef("");

  useEffect(() => {
    editor.current = new EditorView({
      parent: element.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          // Before the default keymap, which uses Mod-Enter to insert a line.
          Prec.highest(
            keymap.of([
              { key: "Mod-Enter", run: () => (handlers.current.onRun(), true) },
              {
                key: "Shift-Mod-Enter",
                run: ({ state }) => {
                  const run = handlers.current.onRunSelection;
                  if (!run) return false;
                  const { from, to } = state.selection.main;
                  run(from === to ? state.doc.toString() : state.sliceDoc(from, to));
                  return true;
                },
              },
            ]),
          ),
          // closeBracketsKeymap first: its Backspace removes an empty pair.
          keymap.of([{ key: "Tab", run: acceptCompletion }, ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap]),
          closeBrackets(),
          autocompletion({
            override: [
              completeKeyword,
              (context) => completeNames(context, handlers.current.names),
              (context) => completeCallable(context, handlers.current.names),
            ],
            icons: false,
          }),
          bracketMatching(),
          lineNumbers(),
          history(),
          drawSelection(),
          EditorView.lineWrapping,
          StreamLanguage.define(cypher),
          syntaxHighlighting(highlight),
          chrome,
          EditorView.contentAttributes.of({ "aria-label": label }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) handlers.current.onChange(update.state.doc.toString());
            if (!update.docChanged && !update.selectionSet) return;
            const { from, to } = update.state.selection.main;
            const text = update.state.sliceDoc(from, to);
            if (text === selected.current) return;
            selected.current = text;
            handlers.current.onSelectionChange?.(text);
          }),
        ],
      }),
    });
    return () => editor.current?.destroy();
  }, []);

  useEffect(() => {
    const view = editor.current!;
    const current = view.state.doc.toString();
    if (value !== current) view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
  }, [value]);

  return <div ref={element} />;
}
