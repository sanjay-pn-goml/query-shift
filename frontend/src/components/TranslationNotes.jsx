import { useEffect, useMemo, useState } from 'react'

const HEADINGS = [
  { key: 'Semantic goal:', label: 'Goal' },
  { key: 'Join semantics:', label: 'Joins' },
  { key: 'NULL / strings:', label: 'NULL / strings' },
  { key: 'Dates:', label: 'Dates' },
  { key: 'Schema mapping:', label: 'Mapping' },
  { key: 'Risks addressed:', label: 'Risks' },
]

const STRATEGY_LABELS = {
  strict_oracle_equivalence: 'Strict Oracle Equivalence',
  ansi_standard: 'Standard ANSI PostgreSQL',
  defensive_explicit: 'Defensive Explicit SQL',
  join_on_filters: 'Join & filters',
  null_and_dates: 'NULL & dates',
  literal_mapping: 'Schema & literals',
}

function shouldHideSection(label, content) {
  if (label !== 'NULL / strings') return false
  const t = (content || '').trim().toLowerCase()
  return (
    !t
    || t.includes('not required')
    || t.includes('no specific handling')
    || t.includes('none critical')
    || t === 'none'
    || t === 'n/a'
  )
}

export function parseTranslationExplanation(raw) {
  if (!raw || !String(raw).trim()) {
    return { strategy: null, strategyLabel: null, sections: [], fallback: '' }
  }

  let text = String(raw).trim()
  let strategy = null
  const prefix = text.match(/^\[([^\]]+)\]\s*/)
  if (prefix) {
    strategy = prefix[1]
    text = text.slice(prefix[0].length).trim()
  }

  text = text.replace(/---SQL---[\s\S]*?---END---/gi, '').trim()
  text = text.replace(/---EXPLANATION---\s*/gi, '').replace(/---END---/g, '').trim()
  if (/^(SELECT|WITH)\s/im.test(text.split('\n')[0]?.trim() || '')) {
    text = ''
  }

  const pattern = /(Semantic goal:|Join semantics:|NULL \/ strings:|Dates:|Schema mapping:|Risks addressed:)/gi
  const parts = text.split(pattern).map((p) => p.trim()).filter(Boolean)

  const byKey = {}
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    const heading = HEADINGS.find((h) => h.key.toLowerCase() === part.toLowerCase())
    if (heading && i + 1 < parts.length) {
      byKey[heading.label] = parts[i + 1].trim()
      i += 1
    }
  }

  const sections = HEADINGS.map(({ label }) => ({
    label,
    content: byKey[label] || '',
  })).filter((s) => s.content && !shouldHideSection(s.label, s.content))

  const strategyLabel = strategy
    ? (STRATEGY_LABELS[strategy] || strategy.replace(/_/g, ' '))
    : null

  return {
    strategy,
    strategyLabel,
    sections,
    fallback: sections.length === 0 ? text : '',
  }
}

export default function TranslationNotes({ explanation, validationResult, decision }) {
  const parsed = useMemo(() => parseTranslationExplanation(explanation), [explanation])
  const passed = Boolean(validationResult?.passed ?? decision?.passed)
  const [expanded, setExpanded] = useState(!passed)

  useEffect(() => {
    setExpanded(!passed)
  }, [explanation, passed])

  const placeholder = 'Run modernization to see translation notes (what changed and why). Pass/fail comes from result comparison, not this text.'

  if (!explanation?.trim()) {
    return (
      <div
        style={{
          marginTop: '8px',
          fontSize: '11.5px',
          color: 'var(--fg-muted)',
          background: 'var(--bg-2)',
          border: '1px solid var(--hairline)',
          borderRadius: '4px',
          padding: '8px 10px',
          lineHeight: 1.45,
        }}
      >
        <strong style={{ color: 'var(--fg-soft)' }}>Translation notes</strong>
        <div style={{ marginTop: '4px' }}>{placeholder}</div>
      </div>
    )
  }

  const compactSections = parsed.sections.filter((s) =>
    ['Goal', 'Joins', 'Dates'].includes(s.label),
  )
  const showSections = expanded ? parsed.sections : compactSections.slice(0, 2)

  const verifiedLine = validationResult
    ? `Result comparison: ${validationResult.actual_rows ?? '—'} / ${validationResult.expected_rows ?? '—'} rows`
    : null

  return (
    <div
      style={{
        marginTop: '8px',
        fontSize: '11.5px',
        color: 'var(--fg-soft)',
        background: 'var(--bg-2)',
        border: '1px solid var(--hairline)',
        borderRadius: '4px',
        padding: '8px 10px',
        lineHeight: 1.45,
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
        <strong style={{ color: 'var(--fg)' }}>Translation notes</strong>
        {parsed.strategyLabel && (
          <span className="chip chip-info" style={{ fontSize: '10px', padding: '2px 8px' }}>
            Strategy: {parsed.strategyLabel}
          </span>
        )}
      </div>

      <div style={{ fontSize: '10.5px', color: 'var(--fg-muted)', marginBottom: '8px' }}>
        Pass/fail is from result comparison below, not this summary.
      </div>

      {parsed.fallback ? (
        <div style={{ whiteSpace: 'pre-wrap' }}>{parsed.fallback}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {showSections.map(({ label, content }) => (
            <div key={label}>
              <span style={{ color: 'var(--accent)', fontWeight: 600, fontSize: '10.5px' }}>{label}</span>
              <div style={{ marginTop: '2px', color: 'var(--fg-soft)' }}>{content}</div>
            </div>
          ))}
        </div>
      )}

      {parsed.sections.length > 2 && !parsed.fallback && (
        <button
          type="button"
          className="btn-ghost"
          onClick={() => setExpanded((e) => !e)}
          style={{ marginTop: '8px', padding: '2px 0', fontSize: '10.5px', color: 'var(--accent)' }}
        >
          {expanded ? 'Show less' : 'Show full notes'}
        </button>
      )}

      {(verifiedLine || decision?.attempts) && (
        <div
          style={{
            marginTop: '8px',
            paddingTop: '6px',
            borderTop: '1px solid var(--hairline)',
            fontSize: '10.5px',
            color: passed ? 'var(--ok)' : 'var(--fg-muted)',
          }}
        >
          {verifiedLine}
          {decision?.attempts ? ` · Attempt ${decision.attempts}` : ''}
        </div>
      )}
    </div>
  )
}
