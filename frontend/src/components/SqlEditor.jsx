import React, { useEffect, useRef } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { sql } from '@codemirror/lang-sql'
import { oneDark } from '@codemirror/theme-one-dark'

export default function SqlEditor({ value, onChange, readOnly = false, height = '280px' }) {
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
        oneDark,
        EditorState.readOnly.of(readOnly),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && onChange && !isUpdatingFromProp.current) {
            onChange(update.state.doc.toString())
          }
        }),
        EditorView.theme({
          '&': {
            height: height,
            fontSize: '12.5px',
          },
          '.cm-scroller': {
            overflow: 'auto',
          },
          '.cm-content': {
            fontFamily: 'var(--font-mono)',
          }
        })
      ]
    })

    const view = new EditorView({
      state: startState,
      parent: containerRef.current
    })

    viewRef.current = view

    return () => {
      view.destroy()
    }
  }, [readOnly, height])

  useEffect(() => {
    if (viewRef.current) {
      const currentDoc = viewRef.current.state.doc.toString()
      if (value !== currentDoc) {
        isUpdatingFromProp.current = true
        viewRef.current.dispatch({
          changes: { from: 0, to: currentDoc.length, insert: value || '' }
        })
        isUpdatingFromProp.current = false
      }
    }
  }, [value])

  return (
    <div 
      ref={containerRef} 
      style={{ 
        width: '100%', 
        borderRadius: '6px', 
        overflow: 'hidden',
        border: '1px solid var(--hairline)',
        background: 'var(--bg-2)' 
      }} 
    />
  )
}
