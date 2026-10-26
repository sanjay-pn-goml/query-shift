import React, { useEffect, useRef } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { sql } from '@codemirror/lang-sql'
import { sqlEditorExtensions } from './sqlEditorTheme'

export default function SqlEditor({
  value,
  onChange,
  readOnly = false,
  height = '280px',
  panel = 'neutral',
}) {
  const containerRef = useRef(null)
  const viewRef = useRef(null)
  const isUpdatingFromProp = useRef(false)

  useEffect(() => {
    if (!containerRef.current) return

    const startState = EditorState.create({
      doc: value || '',
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        sql(),
        EditorState.readOnly.of(readOnly),
        ...sqlEditorExtensions({ readOnly, height, panel }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && onChange && !isUpdatingFromProp.current) {
            onChange(update.state.doc.toString())
          }
        }),
      ],
    })

    const view = new EditorView({
      state: startState,
      parent: containerRef.current,
    })

    viewRef.current = view

    return () => {
      view.destroy()
    }
  }, [readOnly, height, panel])

  useEffect(() => {
    if (viewRef.current) {
      const currentDoc = viewRef.current.state.doc.toString()
      if (value !== currentDoc) {
        isUpdatingFromProp.current = true
        viewRef.current.dispatch({
          changes: { from: 0, to: currentDoc.length, insert: value || '' },
        })
        isUpdatingFromProp.current = false
      }
    }
  }, [value])

  const panelClass =
    panel === 'oracle' ? 'wb-sql-editor wb-sql-editor--oracle' : panel === 'postgres' ? 'wb-sql-editor wb-sql-editor--postgres' : 'wb-sql-editor'

  return <div ref={containerRef} className={panelClass} />
}
