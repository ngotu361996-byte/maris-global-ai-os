'use client';

import { useEffect, useRef } from 'react';
import { basicSetup } from 'codemirror';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';

/** The language of a file from its name; plain text when MARIS has none for it. */
function languageOf(path: string): Extension[] {
  const ext = path.toLowerCase().split('.').pop() ?? '';
  if (['ts', 'mts', 'cts'].includes(ext)) return [javascript({ typescript: true })];
  if (ext === 'tsx') return [javascript({ typescript: true, jsx: true })];
  if (['js', 'mjs', 'cjs'].includes(ext)) return [javascript()];
  if (ext === 'jsx') return [javascript({ jsx: true })];
  if (ext === 'json') return [json()];
  if (['css', 'scss'].includes(ext)) return [css()];
  if (['html', 'htm'].includes(ext)) return [html()];
  if (['md', 'markdown'].includes(ext)) return [markdown()];
  if (ext === 'py') return [python()];
  return [];
}

// Colours from the app's own palette, so the editor reads in light and dark themes.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--series-1)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--series-3)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--series-2)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--accent)' },
  { tag: [t.typeName, t.className, t.tagName], color: 'var(--series-2)' },
  { tag: [t.heading], fontWeight: 'bold', color: 'var(--accent)' },
  { tag: [t.link, t.url], textDecoration: 'underline' },
  { tag: [t.invalid], color: 'var(--danger)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'var(--bg)', color: 'var(--text)' },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', lineHeight: '1.5' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--muted)', borderRight: '1px solid var(--border)' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--accent) 8%, transparent)' },
  '.cm-cursor': { borderLeftColor: 'var(--text)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--series-1) 30%, transparent) !important',
  },
  '.cm-panels': { backgroundColor: 'var(--panel)', color: 'var(--text)' },
});

/**
 * The code editor of the AI Development Studio (CodeMirror 6): line numbers, syntax colours,
 * search (Ctrl+F), undo, and Ctrl+S to save. A new `path` starts a fresh editor.
 */
export function CodeEditor({
  path,
  value,
  readOnly,
  onChange,
  onSave,
}: {
  path: string;
  value: string;
  readOnly?: boolean;
  onChange: (v: string) => void;
  onSave: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const handlers = useRef({ onChange, onSave });
  handlers.current = { onChange, onSave };

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          keymap.of([
            {
              key: 'Mod-s',
              preventDefault: true,
              run: () => {
                handlers.current.onSave();
                return true;
              },
            },
          ]),
          basicSetup,
          syntaxHighlighting(highlight),
          theme,
          ...languageOf(path),
          EditorState.readOnly.of(!!readOnly),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) handlers.current.onChange(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // The editor is made once per file; `value` changes come from typing in it.
  }, [path, readOnly]);

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
}
