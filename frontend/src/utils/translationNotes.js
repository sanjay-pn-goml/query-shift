const VARIANT_LABELS = {
  strict_oracle_equivalence: 'Strict Oracle Equivalence (NULLIF & Joins)',
  ansi_standard: 'Standard ANSI PostgreSQL (COALESCE)',
  defensive_explicit: 'Defensive Explicit SQL (CASE WHEN)',
  join_on_filters: 'Join & filter placement',
  null_and_dates: 'NULL, empty string & dates',
  literal_mapping: 'Schema & function mapping',
}

/** Human-readable translation rationale for the approval modal (no raw SQL blobs). */
export function formatTranslationNotes(raw) {
  if (!raw || !String(raw).trim()) {
    return ''
  }
  let s = String(raw).trim()
  let strategy = ''
  const variantMatch = s.match(/^\[([a-z0-9_]+)\]\s*/i)
  if (variantMatch) {
    const key = variantMatch[1].toLowerCase()
    strategy = VARIANT_LABELS[key] || key.replace(/_/g, ' ')
    s = s.slice(variantMatch[0].length)
  }

  s = s.replace(/---SQL---[\s\S]*?---END---/gi, '')
  s = s.replace(/---EXPLANATION---\s*/gi, '')
  s = s.replace(/---END---/g, '')
  s = s.replace(/\n{3,}/g, '\n\n').trim()

  if (/^(SELECT|WITH)\s/im.test(s.split('\n')[0]?.trim() || '')) {
    s = ''
  }

  if (!s && strategy) {
    return `This variant emphasizes ${strategy.toLowerCase()}. Compare the generated SQL to Oracle scan risks before you approve.`
  }
  if (strategy && s) {
    return `${strategy}: ${s}`
  }
  return s
}

export function variantLabelFromExplanation(raw) {
  const m = String(raw || '').match(/^\[([a-z0-9_]+)\]/i)
  if (!m) return null
  const key = m[1].toLowerCase()
  return VARIANT_LABELS[key] || key.replace(/_/g, ' ')
}
