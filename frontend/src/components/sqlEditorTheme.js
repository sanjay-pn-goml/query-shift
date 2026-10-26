import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { EditorView } from '@codemirror/view'

const sqlLight = HighlightStyle.define([
  { tag: tags.keyword, color: '#1e40af', fontWeight: '500' },
  { tag: tags.string, color: '#047857' },
  { tag: tags.comment, color: '#94a3b8', fontStyle: 'italic' },
  { tag: tags.number, color: '#b45309' },
  { tag: tags.operator, color: '#64748b' },
  { tag: tags.punctuation, color: '#64748b' },
  { tag: tags.special(tags.string), color: '#0f766e' },
  { tag: tags.variableName, color: '#334155' },
  { tag: tags.typeName, color: '#6d28d9' },
])

const PANEL_BG = {
  oracle: '#fffdf8',
  postgres: '#f8fafc',
  neutral: '#fafafa',
}

export function sqlEditorExtensions({ readOnly, height, panel = 'neutral' }) {
  const bg = PANEL_BG[panel] || PANEL_BG.neutral

  return [
    syntaxHighlighting(sqlLight),
    EditorView.theme({
      '&': {
        height,
        fontSize: '12.5px',
        backgroundColor: bg,
      },
      '.cm-scroller': { overflow: 'auto' },
      '.cm-content': { fontFamily: 'var(--font-mono)' },
      '.cm-gutters': {
        backgroundColor: bg,
        color: '#94a3b8',
        borderRight: '1px solid rgba(0,0,0,0.08)',
      },
      '.cm-activeLine': { backgroundColor: 'rgba(0,0,0,0.03)' },
      '.cm-activeLineGutter': { backgroundColor: 'rgba(0,0,0,0.04)' },
    }),
  ]
}
