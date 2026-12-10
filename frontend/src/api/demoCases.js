/** Demo cases from GET /api/cases — keep SQL/fixtures in sync with schemas/demo_cases.yaml. */

export const CUSTOM_DEMO_CASE = {
  id: 'custom',
  title: '✦ [Custom / New Query] — Type or paste any Oracle SQL',
  oracle_sql: '',
  reference_sql: '',
  business_intent:
    'Modernize and execute custom Oracle SQL in the DuckDB sandbox (2,467 records).',
  risk_hint: 'Custom Mode: SQLGlot + dialect scan, then LLM translate; proof in DuckDB.',
  require_steward_review: false,
}

export async function fetchDemoCases() {
  const res = await fetch('/api/cases')
  if (!res.ok) {
    throw new Error(`Failed to load demo cases (${res.status})`)
  }
  const data = await res.json()
  const fromApi = Array.isArray(data.cases) ? data.cases : []
  return [CUSTOM_DEMO_CASE, ...fromApi]
}

export function findDemoCase(cases, caseId) {
  return cases.find((c) => c.id === caseId) ?? null
}

/** AST Diff Studio: Postgres side is the trusted reference query. */
export function caseToAstPair(caseRow) {
  if (!caseRow) return { sourceSql: '', targetSql: '' }
  return {
    sourceSql: caseRow.oracle_sql || '',
    targetSql: caseRow.reference_sql || '',
  }
}