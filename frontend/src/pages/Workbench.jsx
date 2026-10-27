import React, { useState, useEffect, useRef, useMemo } from 'react'
import { Link } from 'react-router-dom'
import SqlEditor from '../components/SqlEditor'
import TranslationNotes from '../components/TranslationNotes'
import AstDiffInspector from '../components/AstDiffInspector'
import HumanReviewDossier from '../components/HumanReviewDossier'
import { formatTranslationNotes } from '../utils/translationNotes'
import { parseTranslationExplanation } from '../components/TranslationNotes'

const PIPELINE_INDEX = { idle: -1, plan: 0, act: 1, review: 2, measure: 3, heal: 4, done: 5, escalated: 5 }

function pipelineStepClass(stepKey, currentStep) {
  const cur = PIPELINE_INDEX[currentStep] ?? -1
  if (stepKey === 'finish') {
    if (currentStep === 'done') return 'wb-pipeline-step is-complete'
    if (currentStep === 'escalated') return 'wb-pipeline-step is-failed'
    return 'wb-pipeline-step'
  }
  const i = PIPELINE_INDEX[stepKey]
  if (cur === i) return 'wb-pipeline-step is-active'
  if (cur > i) return 'wb-pipeline-step is-complete'
  return 'wb-pipeline-step'
}

function logTagClassName(tag) {
  const t = String(tag || '').toUpperCase()
  if (t === 'SCAN') return 'wb-log-tag wb-log-tag--scan'
  if (t === 'LLM') return 'wb-log-tag wb-log-tag--llm'
  if (t === 'PROOF') return 'wb-log-tag wb-log-tag--proof'
  if (['DIAGNOSE', 'PAUSE', 'PREFLIGHT', 'HUMAN', 'APPROVE'].includes(t)) return 'wb-log-tag wb-log-tag--warn'
  if (t === 'FATAL') return 'wb-log-tag wb-log-tag--bad'
  if (t === 'DONE') return 'wb-log-tag wb-log-tag--ok'
  return 'wb-log-tag'
}

const DEFAULT_CASES = [
  {
    id: 'custom',
    title: '✦ [Custom / New Query] — Type or paste any Oracle SQL',
    oracle_sql: '',
    reference_sql: '',
    business_intent: "Modernize and execute custom Oracle SQL in the DuckDB sandbox (2,467 records).",
    risk_hint: "Custom Mode: SQLGlot + dialect scan, then LLM translate; proof in DuckDB."
  },
  {
    id: 'case1',
    title: 'Case 1 — Inactive Customer Audit (Join Semantics)',
    oracle_sql: `SELECT c.CUSTOMER_ID,
       c.FULL_NAME,
       COUNT(o.ORDER_ID) AS total_orders
FROM   CUSTOMERS c, ORDERS o
WHERE  c.CUSTOMER_ID = o.CUSTOMER_ID(+)
AND    o.ORDER_TMS(+) >= TO_DATE('2021-06-01', 'YYYY-MM-DD')
GROUP BY c.CUSTOMER_ID, c.FULL_NAME
ORDER BY c.CUSTOMER_ID;`,
    reference_sql: `SELECT c.customer_id,
       c.full_name,
       COUNT(o.order_id) AS total_orders
FROM   customers c
LEFT JOIN orders o
  ON   c.customer_id = o.customer_id
 AND   o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'
GROUP BY c.customer_id, c.full_name
ORDER BY c.customer_id;`,
    business_intent: "List ALL customers (including those with zero recent orders) and count orders placed on or after 2021-06-01. Customers with no qualifying orders must appear with a count of 0 — not be silently excluded.",
    risk_hint: "Oracle (+) outer join in WHERE drops 13 dormant customers (170→157 rows)."
  },
  {
    id: 'case2',
    title: 'Case 2 — Monthly Surcharge Aggregation (NULL Semantics)',
    oracle_sql: `SELECT NVL(o.ORDER_STATUS, 'STANDARD') AS status_group,
       COUNT(DISTINCT o.ORDER_ID)        AS order_count,
       ROUND(SUM(NVL(oi.SURCHARGE_AMT, 0)), 2) AS total_surcharges
FROM   ORDERS o
JOIN   ORDER_ITEMS oi ON o.ORDER_ID = oi.ORDER_ID
GROUP BY NVL(o.ORDER_STATUS, 'STANDARD')
ORDER BY status_group;`,
    reference_sql: `SELECT COALESCE(NULLIF(o.order_status, ''), 'STANDARD') AS status_group,
       COUNT(DISTINCT o.order_id)                        AS order_count,
       ROUND(SUM(COALESCE(oi.surcharge_amount, 0)), 2)  AS total_surcharges
FROM   orders o
JOIN   order_items oi ON o.order_id = oi.order_id
GROUP BY COALESCE(NULLIF(o.order_status, ''), 'STANDARD')
ORDER BY status_group;`,
    business_intent: "Group order surcharges by status. Treat both NULL and empty-string '' statuses as 'STANDARD'. Expect exactly 4 groups: CANCELLED, COMPLETE, REFUNDED, STANDARD.",
    risk_hint: "Oracle '' = NULL. Bare COALESCE in Postgres treats '' as non-null, creating spurious group."
  },
  {
    id: 'case3',
    title: 'Case 3 — Quarter-End Revenue Report (Date Boundary)',
    oracle_sql: `SELECT o.STORE_ID,
       TRUNC(o.ORDER_TMS, 'Q') AS fiscal_quarter,
       COUNT(DISTINCT o.ORDER_ID) AS total_orders,
       ROUND(SUM(oi.UNIT_PRICE * oi.QUANTITY), 2) AS total_revenue
FROM   ORDERS o
JOIN   ORDER_ITEMS oi ON o.ORDER_ID = oi.ORDER_ID
WHERE  o.ORDER_TMS <= TO_DATE('2021-06-30', 'YYYY-MM-DD')
GROUP BY o.STORE_ID, TRUNC(o.ORDER_TMS, 'Q')
ORDER BY o.STORE_ID, fiscal_quarter;`,
    reference_sql: `SELECT o.store_id,
       date_trunc('quarter', o.ordered_at) AS fiscal_quarter,
       COUNT(DISTINCT o.order_id)           AS total_orders,
       ROUND(SUM(oi.unit_price * oi.quantity), 2) AS total_revenue
FROM   orders o
JOIN   order_items oi ON o.order_id = oi.order_id
WHERE  o.ordered_at < DATE '2021-07-01'
GROUP BY o.store_id, date_trunc('quarter', o.ordered_at)
ORDER BY o.store_id, fiscal_quarter;`,
    business_intent: "Aggregate quarterly revenue by store up to end-of-Q2 2021. Must include ALL orders placed on June 30 (including 23:59:59). Revenue invariant: total must match reference sum to within $0.01.",
    risk_hint: "<= TO_DATE('2021-06-30') truncates at midnight -> $66.68 revenue drift."
  },
  {
    id: 'case4',
    title: 'Case 4 — Churn Risk Customer Retention (Steward Policy Escalation)',
    oracle_sql: `SELECT c.CUSTOMER_ID,
       c.FULL_NAME,
       COUNT(o.ORDER_ID) AS total_orders
FROM   CUSTOMERS c, ORDERS o
WHERE  c.CUSTOMER_ID = o.CUSTOMER_ID(+)
  AND  o.ORDER_TMS(+) >= TO_DATE('2021-06-01', 'YYYY-MM-DD')
GROUP BY c.CUSTOMER_ID, c.FULL_NAME
ORDER BY c.CUSTOMER_ID;`,
    reference_sql: `SELECT c.customer_id,
       c.full_name,
       COUNT(o.order_id) AS total_orders
FROM   customers c
LEFT JOIN orders o
  ON   c.customer_id = o.customer_id
 AND   o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'
GROUP BY c.customer_id, c.full_name
ORDER BY c.customer_id;`,
    business_intent: "Audit customer activity and count orders placed on or after 2021-06-01. When outer join filter displacement risks silent customer drops, escalate to DBA steward for policy resolution.",
    risk_hint: "Oracle (+) outer join in WHERE drops 13 dormant customers -> Escalate to Steward Decision Gate"
  },
]

export default function Workbench() {
  const [selectedCaseId, setSelectedCaseId] = useState('custom')
  const [oracleSql, setOracleSql] = useState('')
  const [referenceSql, setReferenceSql] = useState('')
  const [businessIntent, setBusinessIntent] = useState(DEFAULT_CASES[0].business_intent)
  const [riskHint, setRiskHint] = useState(DEFAULT_CASES[0].risk_hint)
  
  // Target display tab: candidate vs reference
  const [targetViewMode, setTargetViewMode] = useState('candidate') // 'candidate' | 'reference'

  // Terminal log state
  const [logs, setLogs] = useState([])
  const [isRunning, setIsRunning] = useState(false)
  const logContainerRef = useRef(null)

  // Agent State Pipeline visual indicator
  const [currentStep, setCurrentStep] = useState('idle') // 'idle' | 'plan' | 'act' | 'measure' | 'heal' | 'done' | 'escalated'

  // Evidence state
  const [activeEvidenceTab, setActiveEvidenceTab] = useState('proof') // 'proof' | 'risks' | 'dossier'
  const [astDiff, setAstDiff] = useState(null)
  const [isRefreshingAstDiff, setIsRefreshingAstDiff] = useState(false)
  const [isEditingIntent, setIsEditingIntent] = useState(false)
  const [isDetectingIntent, setIsDetectingIntent] = useState(false)
  const [isPreseededIntent, setIsPreseededIntent] = useState(true)
  const [riskFlags, setRiskFlags] = useState([])
  const [candidateSql, setCandidateSql] = useState('')
  const [candidateExplanation, setCandidateExplanation] = useState('')
  const [validationResult, setValidationResult] = useState(null)
  const [cellDiffs, setCellDiffs] = useState([])
  const [columnSummaries, setColumnSummaries] = useState([])
  const [resultColumns, setResultColumns] = useState([])
  const [extraRowsSample, setExtraRowsSample] = useState([])
  const [targetRowsPreview, setTargetRowsPreview] = useState([])
  const [sourceRowsPreview, setSourceRowsPreview] = useState([])
  const [previewTab, setPreviewTab] = useState('target')
  const [decision, setDecision] = useState(null)
  const [validationSummary, setValidationSummary] = useState('')
  const [dossier, setDossier] = useState(null)
  const [humanHint, setHumanHint] = useState('')
  const [attemptCount, setAttemptCount] = useState(0)
  const [attemptHistory, setAttemptHistory] = useState([])
  const [invariantCount, setInvariantCount] = useState(5)
  const [editedCandidateSql, setEditedCandidateSql] = useState('')
  const [runId, setRunId] = useState(null)
  const [preflightOpen, setPreflightOpen] = useState(false)
  const [preflightQuestions, setPreflightQuestions] = useState([])
  const [preflightAnswers, setPreflightAnswers] = useState({})
  const [approvalOpen, setApprovalOpen] = useState(false)
  const [approvalDraftSql, setApprovalDraftSql] = useState('')
  const [approvalExplanation, setApprovalExplanation] = useState('')
  const [approvalAttempt, setApprovalAttempt] = useState(1)
  const [approvalRiskHighlights, setApprovalRiskHighlights] = useState([])
  const [approvalOptions, setApprovalOptions] = useState([])
  const [selectedApprovalOptionIndex, setSelectedApprovalOptionIndex] = useState(0)
  const [candidateMeasurements, setCandidateMeasurements] = useState([])
  const [multiCandidateMode, setMultiCandidateMode] = useState(true)

  const approvalNotesFormatted = useMemo(
    () => formatTranslationNotes(approvalExplanation),
    [approvalExplanation],
  )
  const approvalNotesParsed = useMemo(
    () => parseTranslationExplanation(approvalExplanation),
    [approvalExplanation],
  )

  // Auto-scroll logs
  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight
    }
  }, [logs])

  useEffect(() => {
    fetch('/api/invariants')
      .then((r) => r.ok ? r.json() : null)
      .then((data) => {
        if (data?.count != null) setInvariantCount(data.count)
      })
      .catch(() => {})
  }, [])

  const handleAutoDetectIntent = async () => {
    if (!oracleSql.trim() || isDetectingIntent) return
    setIsDetectingIntent(true)
    try {
      const res = await fetch('/api/modernize/detect-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql: oracleSql, dialect: 'oracle' }),
      })
      if (res.ok) {
        const data = await res.json()
        if (data.intent) {
          setBusinessIntent(data.intent)
          setIsPreseededIntent(false)
        }
      }
    } catch (err) {
      console.error('Failed to auto-detect intent', err)
    } finally {
      setIsDetectingIntent(false)
    }
  }

  const handleSelectCase = (e) => {
    const caseId = e.target.value
    setSelectedCaseId(caseId)
    const found = DEFAULT_CASES.find(c => c.id === caseId)
    if (found) {
      setOracleSql(found.oracle_sql)
      setReferenceSql(found.reference_sql)
      setBusinessIntent(found.business_intent)
      setIsPreseededIntent(caseId !== 'custom')
      setIsEditingIntent(false)
      setRiskHint(found.risk_hint)
      resetState()
    }
  }

  const handleOracleSqlChange = (val) => {
    setOracleSql(val)
    const matched = DEFAULT_CASES.find(c => c.id !== 'custom' && c.oracle_sql.trim() === val.trim())
    if (matched) {
      setSelectedCaseId(matched.id)
      setReferenceSql(matched.reference_sql)
      setBusinessIntent(matched.business_intent)
      setIsPreseededIntent(true)
      setIsEditingIntent(false)
      setRiskHint(matched.risk_hint)
    } else if (selectedCaseId !== 'custom') {
      setSelectedCaseId('custom')
      setReferenceSql('')
      setBusinessIntent('Modernize and execute custom Oracle SQL in the DuckDB sandbox (2,467 records).')
      setIsPreseededIntent(false)
      setIsEditingIntent(false)
      setRiskHint('Custom Mode: SQLGlot + dialect scan, then LLM translate; proof in DuckDB.')
    }
  }

  const selectedCaseTitle = () =>
    DEFAULT_CASES.find((c) => c.id === selectedCaseId)?.title || selectedCaseId

  const downloadParityReport = async () => {
    if (!oracleSql.trim()) return
    try {
      const response = await fetch('/api/modernize/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          run_id: runId,
          case_id: selectedCaseId,
          case_title: selectedCaseTitle(),
          oracle_sql: oracleSql,
          reference_sql: referenceSql,
          target_sql: candidateSql || editedCandidateSql,
          candidate_sql: candidateSql || editedCandidateSql,
          business_intent: businessIntent,
          explanation: candidateExplanation,
          outcome: decision?.outcome || (validationResult?.passed ? 'PASS' : 'UNKNOWN'),
          passed: Boolean(decision?.passed ?? validationResult?.passed),
          proof_gap: Boolean(validationResult?.proof_gap || dossier?.proof_gap),
          needs_human_review: Boolean(decision && !decision.passed),
          attempts: decision?.attempts || attemptCount || 1,
          validation_summary: validationSummary,
          summary: validationSummary,
          risk_flags: riskFlags,
          validation: validationResult,
          dossier,
          attempt_history: attemptHistory,
          candidate_measurements: candidateMeasurements,
        }),
      })
      if (!response.ok) throw new Error(await response.text())
      const data = await response.json()
      const blob = new Blob([data.markdown], { type: 'text/markdown;charset=utf-8' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = data.filename || 'parity-report.md'
      link.click()
      URL.revokeObjectURL(link.href)
      appendLog('DONE', 'Comprehensive parity report downloaded.', 'ok')
    } catch (err) {
      appendLog('FATAL', `Report export failed: ${err.message}`, 'bad')
    }
  }

  const resetState = () => {
    setLogs([])
    setRiskFlags([])
    setCandidateSql('')
    setCandidateExplanation('')
    setValidationResult(null)
    setCellDiffs([])
    setColumnSummaries([])
    setResultColumns([])
    setExtraRowsSample([])
    setTargetRowsPreview([])
    setSourceRowsPreview([])
    setPreviewTab('target')
    setDecision(null)
    setValidationSummary('')
    setDossier(null)
    setHumanHint('')
    setAttemptCount(0)
    setAttemptHistory([])
    setEditedCandidateSql('')
    setRunId(null)
    setPreflightOpen(false)
    setPreflightQuestions([])
    setPreflightAnswers({})
    setApprovalOpen(false)
    setApprovalDraftSql('')
    setApprovalExplanation('')
    setApprovalRiskHighlights([])
    setApprovalOptions([])
    setCandidateMeasurements([])
    setTargetViewMode('candidate')
    setActiveEvidenceTab('proof')
    setAstDiff(null)
    setCurrentStep('idle')
  }

  const appendLog = (tag, message, type = 'info') => {
    const time = new Date().toLocaleTimeString('en-US', { hour12: false, minute: '2-digit', second: '2-digit' })
    setLogs(prev => [...prev, { time, tag, message, type }])
  }

  const consumeSseStream = async (response) => {
    if (!response.ok) {
      throw new Error(`HTTP Error: ${response.statusText}`)
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const dataStr = line.slice(6).trim()
          if (!dataStr) continue
          try {
            handleStreamEvent(JSON.parse(dataStr))
          } catch (err) {
            console.error('SSE JSON parse error:', err, dataStr)
          }
        }
      }
    }
  }

  const executeModernize = async (preflightAck = false, answers = {}) => {
    setIsRunning(true)
    setCurrentStep('plan')
    appendLog('INIT', 'Parity pipeline ready (LangGraph)', 'info')
    appendLog('SANDBOX', 'DuckDB test database loaded (2,467 rows) — proof runs here, not on Oracle prod', 'info')
    try {
      const response = await fetch('/api/modernize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          oracle_sql: oracleSql,
          reference_sql: referenceSql,
          business_intent: businessIntent,
          source_dialect: 'oracle',
          target_dialect: 'postgres',
          preflight_acknowledged: preflightAck,
          preflight_answers: answers,
          multi_candidate: multiCandidateMode,
          require_steward_review: selectedCaseId === 'case4',
        }),
      })
      await consumeSseStream(response)
    } catch (err) {
      appendLog('FATAL', err.message, 'bad')
      setCurrentStep('idle')
    } finally {
      setIsRunning(false)
    }
  }

  const runModernization = async () => {
    if (isRunning || !oracleSql.trim()) return
    resetState()
    try {
      const pfRes = await fetch('/api/modernize/preflight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oracle_sql: oracleSql, business_intent: businessIntent }),
      })
      if (pfRes.ok) {
        const pf = await pfRes.json()
        if (pf.required && pf.questions?.length) {
          setPreflightQuestions(pf.questions)
          const defaults = {}
          pf.questions.forEach((q) => { defaults[q.id] = q.default || '' })
          setPreflightAnswers(defaults)
          setPreflightOpen(true)
          appendLog('PREFLIGHT', 'Confirmation required before translation.', 'warn')
          return
        }
      }
    } catch {
      /* proceed without preflight API */
    }
    await executeModernize(true, {})
  }

  const confirmPreflightAndRun = async () => {
    setPreflightOpen(false)
    await executeModernize(true, preflightAnswers)
  }

  const runHumanGuidedRetry = async (overrideHint = null) => {
    const hintToUse = (typeof overrideHint === 'string' ? overrideHint : humanHint).trim()
    if (isRunning || !hintToUse) return
    setIsRunning(true)
    setHumanHint(hintToUse)

    appendLog('HUMAN', `Human reviewer injected guidance: "${hintToUse}"`, 'warn')
    appendLog('LLM', `Guided retry translate (attempt ${attemptCount + 1})…`, 'info')
    setCurrentStep('act')

    try {
      const url = runId
        ? `/api/modernize/${runId}/steer`
        : '/api/modernize/retry'
      const body = runId
        ? { human_hint: hintToUse }
        : {
            oracle_sql: oracleSql,
            reference_sql: referenceSql,
            business_intent: businessIntent,
            human_hint: hintToUse,
            history_count: attemptCount || 3,
            attempt_history: attemptHistory,
          }
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      await consumeSseStream(response)
    } catch (err) {
      appendLog('FATAL', err.message, 'bad')
      setCurrentStep('idle')
    } finally {
      setIsRunning(false)
    }
  }

  const runValidateOnly = async () => {
    const sql = (editedCandidateSql || candidateSql).trim()
    if (isRunning || !sql || !oracleSql.trim()) return
    setIsRunning(true)
    appendLog('PROOF', 'Re-running your edited SQL in DuckDB (compare only, no LLM)...', 'warn')
    try {
      const response = await fetch('/api/modernize/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          oracle_sql: oracleSql,
          reference_sql: referenceSql,
          business_intent: businessIntent,
          candidate_sql: sql,
        }),
      })
      if (!response.ok) throw new Error(response.statusText)
      const data = await response.json()
      setCandidateSql(sql)
      setValidationResult({
        passed: data.passed,
        expected_rows: data.expected_rows,
        actual_rows: data.actual_rows,
        total_missing: data.total_missing,
        total_extra: data.total_extra,
        message: data.error || data.validation?.message,
        proof_gap: data.proof_gap,
        invariant_results: data.invariant_results,
      })
      if (data.target_rows_preview?.length) setTargetRowsPreview(data.target_rows_preview)
      if (data.source_rows_preview?.length) setSourceRowsPreview(data.source_rows_preview)
      if (data.cell_diffs?.length) setCellDiffs(data.cell_diffs)
      if (data.column_summaries?.length) setColumnSummaries(data.column_summaries)
      if (data.result_columns?.length) setResultColumns(data.result_columns)
      if (data.extra_rows_sample?.length) setExtraRowsSample(data.extra_rows_sample)
      if (data.ast_diff) {
        setAstDiff(data.ast_diff)
      }
      if (data.passed) {
        setCurrentStep('done')
        setDecision({ passed: true, attempts: attemptCount || 1, outcome: data.outcome })
        appendLog('PROOF', `Your edit verified: ${data.actual_rows} rows match reference.`, 'ok')
      } else {
        setCurrentStep('escalated')
        appendLog('PROOF', data.error || 'Validation failed after your edit.', 'bad')
      }
    } catch (err) {
      appendLog('FATAL', err.message, 'bad')
    } finally {
      setIsRunning(false)
    }
  }

  const handleRefreshAstDiff = async (srcSql, tgtSql) => {
    const src = (srcSql ?? oracleSql)?.trim()
    const tgt = (tgtSql ?? editedCandidateSql ?? candidateSql)?.trim()
    if (!src || !tgt) return
    setIsRefreshingAstDiff(true)
    try {
      const res = await fetch('/api/modernize/ast-diff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source_sql: src, target_sql: tgt }),
      })
      if (res.ok) {
        const data = await res.json()
        setAstDiff(data)
      }
    } catch (err) {
      console.error('Failed to compute AST diff', err)
    } finally {
      setIsRefreshingAstDiff(false)
    }
  }

  const openApprovalFromPayload = (payload) => {
    if (payload.run_id) setRunId(payload.run_id)
    const sql = payload.candidate_sql || ''
    setApprovalDraftSql(sql)
    setApprovalExplanation(payload.explanation || '')
    setApprovalAttempt(payload.attempt_number ?? payload.attempt ?? attemptCount ?? 1)
    setApprovalRiskHighlights(payload.risk_flags || [])
    setApprovalOptions(payload.candidate_options || [])
    setSelectedApprovalOptionIndex(0)
    setCandidateSql(sql)
    setEditedCandidateSql(sql)
    if (payload.explanation) setCandidateExplanation(payload.explanation)
    setCurrentStep('review')
    setApprovalOpen(true)
  }

  const cancelApproval = () => {
    setApprovalOpen(false)
    setCurrentStep('idle')
    appendLog('APPROVE', 'Approval cancelled — sandbox proof was not run.', 'warn')
  }

  const approveAndRunProof = async () => {
    const sql = approvalDraftSql.trim()
    if (!runId || !sql) return
    setApprovalOpen(false)
    setCandidateSql(sql)
    setEditedCandidateSql(sql)
    setIsRunning(true)
    setCurrentStep('measure')
    appendLog('APPROVE', `Approved candidate SQL (attempt ${approvalAttempt}) — running read-only proof…`, 'ok')
    try {
      const response = await fetch(`/api/modernize/${runId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ candidate_sql: sql }),
      })
      await consumeSseStream(response)
    } catch (err) {
      appendLog('FATAL', err.message, 'bad')
      setCurrentStep('review')
      setApprovalOpen(true)
    } finally {
      setIsRunning(false)
    }
  }

  const selectCandidate = async (index) => {
    if (!runId || isRunning) return
    setIsRunning(true)
    appendLog('APPROVE', `Selected translation candidate #${index + 1} for re-measure...`, 'warn')
    try {
      const response = await fetch(`/api/modernize/${runId}/select-candidate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ candidate_index: index }),
      })
      await consumeSseStream(response)
    } catch (err) {
      appendLog('FATAL', err.message, 'bad')
    } finally {
      setIsRunning(false)
    }
  }

  const handleStreamEvent = (event) => {
    const { type, payload } = event

    switch (type) {
      case 'run_started':
        if (payload.run_id) setRunId(payload.run_id)
        break

      case 'run_paused':
        if (payload.reason === 'awaiting_steward_approval') {
          appendLog('PAUSE', 'Pipeline paused — review proposed PostgreSQL before sandbox execution.', 'warn')
        } else {
          appendLog('PAUSE', `Run ${payload.run_id} paused — awaiting approval.`, 'warn')
        }
        break

      case 'awaiting_steward_approval':
        openApprovalFromPayload(payload)
        appendLog(
          'APPROVE',
          `Attempt ${payload.attempt_number || attemptCount}: proposed SQL ready (not executed until you approve).`,
          'warn',
        )
        break

      case 'run_awaiting_approval':
        break

      case 'run_resumed':
        if (payload.steward_approved) {
          appendLog('PROOF', 'Executing approved SQL in DuckDB sandbox…', 'info')
        }
        break

      case 'preflight_required':
        setPreflightQuestions(payload.questions || [])
        setPreflightOpen(true)
        break

      case 'preflight_halt':
        setCurrentStep('escalated')
        setDecision({ passed: false, outcome: 'PREFLIGHT_REQUIRED' })
        appendLog('PREFLIGHT', 'Pipeline halted until business intent is confirmed.', 'warn')
        break

      case 'candidate_comparison':
        setCandidateMeasurements(payload.candidates || [])
        setActiveEvidenceTab('dossier')
        appendLog('MULTI', `Compared ${payload.candidates?.length || 0} translation candidates.`, 'info')
        break

      case 'plan_start':
        setCurrentStep('plan')
        appendLog('SCAN', 'Starting static analysis…', 'info')
        break

      case 'plan_risks':
      case 'plan':
        setCurrentStep('act')
        setRiskFlags(payload.risk_flags || [])
        appendLog(
          'SCAN',
          payload.scan_engine || 'Static analysis (SQLGlot + dialect rules) — no LLM',
          'info',
        )
        {
          const src = payload.flag_sources
          if (src && (src.rules > 0 || src.sqlglot > 0)) {
            appendLog(
              'SCAN',
              `Flag sources: ${src.rules} dialect rule(s), ${src.sqlglot} SQLGlot`,
              'info',
            )
          }
          if (payload.has_transpile_preview) {
            appendLog('SCAN', 'SQLGlot naive transpile preview available for LLM context', 'info')
          }
        }
        const titles = payload.risk_titles || payload.risks || []
        if (titles.length > 0) {
          appendLog('SCAN', `Migration risks (${titles.length}): ${titles.join(', ')}`, 'warn')
        } else {
          appendLog('SCAN', 'No migration risks flagged in source SQL.', 'ok')
        }
        break

      case 'act_start':
      case 'act':
        setCurrentStep('act')
        const att = payload.attempt_number ?? payload.attempt ?? attemptCount
        setAttemptCount(att)
        if (payload.candidate_sql) {
          setCandidateSql(payload.candidate_sql)
          setEditedCandidateSql(payload.candidate_sql)
        }
        if (payload.explanation) setCandidateExplanation(payload.explanation)
        if (payload.multi_candidate) {
          appendLog('LLM', `Generating ${payload.candidate_options?.length || 3} candidates (attempt ${att}) — model step`, 'info')
        } else {
          appendLog('LLM', `Generating PostgreSQL SQL (attempt ${att}) — model step, guided by scan`, 'info')
        }
        break

      case 'measure_completed':
      case 'measure': {
        const validation = payload.validation || {
          passed: payload.passed,
          expected_rows: payload.expected_rows,
          actual_rows: payload.actual_rows,
          total_missing: payload.total_missing,
          total_extra: payload.total_extra,
          message: payload.validation_message || payload.error,
          proof_gap: payload.proof_gap,
          invariant_results: payload.invariant_results,
          missing_rows_sample: payload.missing_rows_sample || [],
          extra_rows_sample: payload.extra_rows_sample || [],
        }
        setValidationResult(validation)
        if (payload.cell_diffs?.length) setCellDiffs(payload.cell_diffs)
        if (payload.column_summaries?.length) setColumnSummaries(payload.column_summaries)
        if (payload.result_columns?.length) setResultColumns(payload.result_columns)
        if (payload.extra_rows_sample?.length) setExtraRowsSample(payload.extra_rows_sample)
        const tgtPreview = payload.target_rows_preview || validation.target_rows_preview
        if (tgtPreview?.length) setTargetRowsPreview(tgtPreview)
        const srcPreview = payload.source_rows_preview || validation.source_rows_preview
        if (srcPreview?.length) setSourceRowsPreview(srcPreview)
        if (payload.ast_diff) {
          setAstDiff(payload.ast_diff)
        }
        if (payload.candidate_risk_flags?.length) {
          setRiskFlags((prev) => {
            const merged = [...prev]
            for (const f of payload.candidate_risk_flags) {
              if (!merged.some((m) => m.title === f.title)) merged.push(f)
            }
            return merged
          })
        }
        const attN = payload.attempt_number ?? attemptCount
        if (!validation.passed && payload.candidate_sql) {
          setAttemptHistory((prev) => [
            ...prev,
            {
              attempt_number: attN,
              candidate_sql: payload.candidate_sql,
              error: payload.error || validation.message || 'Validation mismatch',
              total_missing: payload.total_missing ?? 0,
              total_extra: payload.total_extra ?? 0,
              missing_rows: payload.missing_rows_sample || [],
              extra_rows: payload.extra_rows_sample || [],
            },
          ])
        }
        appendLog('PROOF', payload.proof_engine || 'DuckDB execute + row comparison — no LLM', 'info')
        if (payload.candidate_risk_flags?.length) {
          appendLog(
            'SCAN',
            `Candidate SQL lint (SQLGlot): ${payload.candidate_risk_flags.length} issue(s) flagged`,
            'warn',
          )
        }
        if (validation.passed) {
          setCurrentStep('done')
          appendLog(
            'PROOF',
            `Passed attempt ${attN}: ${validation.actual_rows}/${validation.expected_rows} rows match`,
            'ok',
          )
        } else if (validation.proof_gap) {
          setCurrentStep('escalated')
          appendLog('PROOF', 'Proof gap: need reference SQL or proof rules on Contracts.', 'bad')
        } else {
          setCurrentStep('heal')
          appendLog(
            'PROOF',
            `Drift attempt ${attN}: -${validation.total_missing ?? payload.total_missing} missing, +${validation.total_extra ?? payload.total_extra} extra`,
            'bad',
          )
        }
        break
      }

      case 'diagnose_healing':
      case 'diagnose':
        appendLog('DIAGNOSE', payload.message || 'Recording execution failure for retry (rules, not a second planner model)...', 'warn')
        appendLog('HEAL', `Retry → LLM translate (attempt ${payload.next_attempt || attemptCount + 1})`, 'info')
        break

      case 'escalate_human_review':
      case 'escalate':
        setCurrentStep('escalated')
        setDecision({ passed: false, attempts: payload.total_attempts, outcome: 'HUMAN_REVIEW' })
        setDossier(payload.dossier)
        if (payload.dossier?.proof_gap || payload.dossier?.classification === 'PROOF_GAP') {
          appendLog('ESCALATE', 'Proof gap — add reference SQL or proof rules on Contracts (see Human Review).', 'bad')
        } else if (payload.dossier?.classification === 'MULTI_CANDIDATE_SELECTION') {
          appendLog('ESCALATE', 'Multi-candidate proof failed — select a candidate or add human guidance.', 'bad')
        } else {
          appendLog(
            'ESCALATE',
            `Verification failed (${payload.total_attempts || attemptCount} attempt(s)). Human review summary ready.`,
            'bad',
          )
        }
        setActiveEvidenceTab('dossier')
        break

      case 'passed':
        if (payload.outcome === 'PASS_STEWARD_ASSISTED') {
          appendLog('DONE', 'Proof passed with human-assisted translation.', 'ok')
        }
        break

      case 'finished':
        if (payload.outcome === 'AWAITING_STEWARD_APPROVAL') break
        if (payload.run_id) setRunId(payload.run_id)
        setCurrentStep(payload.passed ? 'done' : 'escalated')
        setDecision({
          passed: payload.passed,
          attempts: payload.attempts,
          outcome: payload.outcome,
        })
        if (payload.summary) setValidationSummary(payload.summary)
        if (payload.outcome === 'PREFLIGHT_REQUIRED') {
          setPreflightOpen(true)
        }
        if (payload.target_sql) {
          setCandidateSql(payload.target_sql)
          setEditedCandidateSql(payload.target_sql)
        }
        if (payload.dossier) {
          setDossier(payload.dossier)
          if (!payload.passed) setActiveEvidenceTab('dossier')
        }
        if (payload.ast_diff) {
          setAstDiff(payload.ast_diff)
        }
        if (payload.passed) {
          const label = payload.outcome === 'PASS_STEWARD_ASSISTED'
            ? 'Deterministic proof passed (human-assisted).'
            : 'Deterministic proof passed.'
          appendLog('DONE', label, 'ok')
        } else if (payload.outcome === 'PREFLIGHT_REQUIRED') {
          appendLog('DONE', 'Pre-flight required — confirm business intent before translation.', 'warn')
        } else {
          appendLog('DONE', 'Human review outcome — see Human Review tab.', 'warn')
        }
        break

      default:
        break
    }
  }

  return (
    <div className="workbench-page" style={{ minHeight: 'calc(100vh - 56px)', padding: '16px 24px 32px 24px', background: 'var(--bg)', boxSizing: 'border-box' }}>
      
      {/* ── TOP COMMAND BAR ─────────────────────────────────────────── */}
      <div style={{ 
        display: 'flex', 
        justifyContent: 'space-between', 
        alignItems: 'center', 
        marginBottom: '14px', 
        padding: '10px 16px',
        background: 'var(--surface)',
        border: '1px solid var(--hairline)',
        borderRadius: '8px',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        {/* Left: Case Selector & Dialect */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          <span className="mono-label" style={{ color: 'var(--fg)', fontSize: '12px', letterSpacing: '0.08em' }}>
            WORKBENCH
          </span>

          <div style={{ width: '1px', height: '20px', background: 'var(--hairline-2)' }}></div>

          <select 
            value={selectedCaseId} 
            onChange={handleSelectCase}
            disabled={isRunning}
            style={{
              background: 'var(--bg-2)',
              color: 'var(--fg)',
              border: '1px solid var(--hairline-2)',
              borderRadius: '6px',
              padding: '6px 12px',
              fontFamily: 'var(--font-mono)',
              fontSize: '12px',
              cursor: 'pointer',
              outline: 'none',
              minWidth: '360px'
            }}
          >
            {DEFAULT_CASES.map(c => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>

          <span className="chip wb-dialect-oracle" style={{ fontSize: '11px' }}>
            Oracle 19c
          </span>
          <span className="wb-dialect-arrow" aria-hidden="true">
            →
          </span>
          <span className="chip wb-dialect-postgres" style={{ fontSize: '11px' }}>
            PostgreSQL 16
          </span>

          <Link to="/contracts" className="wb-contract-link">
            Contracts: {invariantCount} proof rule{invariantCount === 1 ? '' : 's'} ↗
          </Link>
        </div>

        {/* Right: Pipeline Status & Run Action */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {decision ? (
            decision.passed ? (
              <span className="chip chip-ok" style={{ fontSize: '11px', padding: '4px 10px' }}>
                <span className="chip-pip"></span>
                {decision.outcome === 'PASS_STEWARD_ASSISTED' ? 'VERIFIED (ASSISTED)' : `VERIFIED (ATTEMPT ${decision.attempts})`}
              </span>
            ) : decision.outcome === 'PREFLIGHT_REQUIRED' ? (
              <span className="chip chip-warn" style={{ fontSize: '11px', padding: '4px 10px' }}>
                <span className="chip-pip"></span>
                PRE-FLIGHT REQUIRED
              </span>
            ) : (
              <span className="chip chip-warn" style={{ fontSize: '11px', padding: '4px 10px' }}>
                <span className="chip-pip"></span>
                {validationResult?.proof_gap || dossier?.proof_gap ? 'PROOF GAP' : 'ESCALATION / REVIEW'}
              </span>
            )
          ) : isRunning ? (
            <span className="chip chip-info" style={{ fontSize: '11px', padding: '4px 10px' }}>
              <span className="chip-pip"></span>
              LANGGRAPH EXECUTING...
            </span>
          ) : (
            <span className="chip" style={{ fontSize: '11px', padding: '4px 10px', color: 'var(--fg-muted)' }}>
              STANDBY
            </span>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10.5px', color: 'var(--fg-muted)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={multiCandidateMode}
              onChange={(e) => setMultiCandidateMode(e.target.checked)}
              disabled={isRunning}
            />
            3 candidates (attempt 1)
          </label>

          <button
            type="button"
            onClick={downloadParityReport}
            disabled={isRunning || !oracleSql.trim() || (!decision && !validationResult)}
            className="btn-ghost"
            style={{
              padding: '7px 14px',
              fontSize: '12px',
              opacity: isRunning || !oracleSql.trim() || (!decision && !validationResult) ? 0.5 : 1,
            }}
            title="Download Markdown parity report (proof, risks, SQL, HITL)"
          >
            ↓ Parity report
          </button>

          <Link
            to="/ast-diff"
            state={{
              source_sql: oracleSql,
              target_sql: candidateSql || editedCandidateSql || referenceSql,
              case_id: selectedCaseId,
              case_title: selectedCaseTitle(),
              ast_diff: astDiff
            }}
            className="btn"
            style={{
              padding: '7px 14px',
              fontSize: '12px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: 'var(--surface-2)',
              border: '1px solid var(--hairline-2)',
              borderRadius: '6px',
              color: 'var(--fg)',
              textDecoration: 'none',
              fontWeight: 500
            }}
            title="Open full dedicated page for AST Semantic Diff & Compiler trees"
          >
            <span>AST Semantic Diff</span>
            {astDiff?.summary?.total_changes != null && (
              <span style={{
                fontSize: '10px',
                padding: '1px 6px',
                borderRadius: '10px',
                background: 'rgba(59, 130, 246, 0.15)',
                color: '#3b82f6',
                fontWeight: 600
              }}>
                {astDiff.summary.total_changes}
              </span>
            )}
            <span style={{ color: 'var(--fg-muted)' }}>&rarr;</span>
          </Link>

          <button 
            onClick={runModernization} 
            disabled={isRunning || !oracleSql.trim()}
            className="btn-primary"
            style={{ 
              padding: '7px 18px', 
              fontSize: '12.5px',
              opacity: (isRunning || !oracleSql.trim()) ? 0.6 : 1,
              fontWeight: 600,
            }}
          >
            {isRunning ? 'Running Pipeline...' : '▶ Run Modernization'}
          </button>
        </div>
      </div>

      {/* ── DUAL SQL WORKBENCH (FULL WIDTH 50% / 50% SPLIT) ───────────── */}
      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: '1fr 1fr', 
        gap: '14px', 
        marginBottom: '14px' 
      }}>
        
        {/* LEFT: SOURCE SQL (ORACLE) */}
        <div className="card wb-sql-panel wb-sql-panel--oracle" style={{ padding: '14px', background: 'var(--surface)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="mono-label wb-panel-label" style={{ color: 'var(--fg)' }}>// 1. SOURCE (ORACLE SQL)</span>
              <span className="mono" style={{ fontSize: '10.5px', color: 'var(--fg-muted)' }}>[Read-Only Ground]</span>
            </div>
            {riskHint && (
              <span className="chip chip-warn" style={{ fontSize: '10px' }}>
                {riskHint.length > 50 ? riskHint.slice(0, 50) + '...' : riskHint}
              </span>
            )}
          </div>

          <SqlEditor
            value={oracleSql}
            onChange={handleOracleSqlChange}
            readOnly={isRunning}
            height="270px"
            panel="oracle"
          />

          {/* Business Intent Description & Editor */}
          <div style={{
            marginTop: '8px',
            background: 'var(--bg-2)',
            border: '1px solid var(--hairline)',
            borderRadius: '6px',
            padding: '8px 10px',
            fontSize: '11.5px',
          }}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '6px',
              gap: '8px',
              flexWrap: 'wrap'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="mono-label" style={{ fontSize: '10px', color: 'var(--fg)', letterSpacing: '0.04em' }}>
                  BUSINESS INTENT
                </span>
                <span style={{
                  fontSize: '9.5px',
                  padding: '1px 6px',
                  borderRadius: '4px',
                  background: isPreseededIntent ? 'rgba(59, 130, 246, 0.1)' : 'rgba(168, 85, 247, 0.1)',
                  color: isPreseededIntent ? '#3b82f6' : '#a855f7',
                  border: `1px solid ${isPreseededIntent ? 'rgba(59, 130, 246, 0.25)' : 'rgba(168, 85, 247, 0.25)'}`,
                  fontWeight: 600
                }}>
                  {isPreseededIntent ? 'Pre-seeded Domain Intent' : 'Custom Intent'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  type="button"
                  onClick={handleAutoDetectIntent}
                  disabled={isDetectingIntent || isRunning || !oracleSql.trim()}
                  className="btn-ghost"
                  style={{
                    padding: '2px 7px',
                    fontSize: '10.5px',
                    height: '22px',
                    lineHeight: 1,
                    color: 'var(--fg)',
                    opacity: isDetectingIntent || !oracleSql.trim() ? 0.6 : 1
                  }}
                  title="Analyze query structure and auto-detect business goals & preservation requirements"
                >
                  {isDetectingIntent ? 'Detecting...' : 'Auto-Detect Intent'}
                </button>

                <button
                  type="button"
                  onClick={() => setIsEditingIntent(!isEditingIntent)}
                  className="btn-ghost"
                  style={{
                    padding: '2px 7px',
                    fontSize: '10.5px',
                    height: '22px',
                    lineHeight: 1,
                    color: isEditingIntent ? 'var(--ok)' : 'var(--fg-muted)',
                    fontWeight: isEditingIntent ? 600 : 400
                  }}
                >
                  {isEditingIntent ? 'Done' : 'Edit'}
                </button>
              </div>
            </div>

            {isEditingIntent ? (
              <textarea
                value={businessIntent}
                onChange={(e) => {
                  setBusinessIntent(e.target.value)
                  setIsPreseededIntent(false)
                }}
                placeholder="Specify custom business semantics, filter rules, or data preservation requirements..."
                rows={3}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  background: 'var(--surface)',
                  color: 'var(--fg)',
                  border: '1px solid var(--hairline-2)',
                  borderRadius: '4px',
                  padding: '6px 8px',
                  fontSize: '11.5px',
                  fontFamily: 'inherit',
                  lineHeight: 1.45,
                  resize: 'vertical',
                  outline: 'none'
                }}
              />
            ) : (
              <div style={{ color: 'var(--fg-soft)', lineHeight: 1.45, wordBreak: 'break-word' }}>
                {businessIntent || (
                  <span style={{ color: 'var(--fg-muted)', fontStyle: 'italic' }}>
                    No intent specified. Click Auto-Detect or Edit to define business preservation rules.
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: TARGET SQL (POSTGRESQL SYNTHESIZED / REFERENCE) */}
        <div className="card wb-sql-panel wb-sql-panel--postgres" style={{ padding: '14px', background: 'var(--surface)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="mono-label wb-panel-label" style={{ color: 'var(--fg)' }}>// 2. TARGET (POSTGRESQL 16)</span>
              <span className="mono" style={{ fontSize: '10.5px', color: decision?.passed ? 'var(--ok)' : 'var(--accent-2)' }}>
                [{decision?.passed ? 'Deterministic Parity Proven' : 'Sandbox Candidate'}]
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div className="segctl" style={{ padding: '2px' }}>
                <button 
                  className={`seg ${targetViewMode === 'candidate' ? 'on' : ''}`}
                  onClick={() => setTargetViewMode('candidate')}
                  style={{ height: '24px', padding: '0 10px', fontSize: '11px' }}
                >
                  Synthesized
                </button>
                <button 
                  className={`seg ${targetViewMode === 'reference' ? 'on' : ''}`}
                  onClick={() => setTargetViewMode('reference')}
                  style={{ height: '24px', padding: '0 10px', fontSize: '11px' }}
                >
                  Baseline
                </button>
              </div>

              <button 
                onClick={() => {
                  const text = targetViewMode === 'candidate' ? candidateSql : referenceSql
                  if (text) navigator.clipboard.writeText(text)
                }}
                className="btn-ghost"
                style={{ height: '24px', padding: '0 10px', fontSize: '11px' }}
                title="Copy Target SQL"
              >
                Copy
              </button>
            </div>
          </div>

          <SqlEditor
            value={targetViewMode === 'candidate' ? (candidateSql || '-- Target PostgreSQL query will synthesize here...') : referenceSql}
            readOnly={true}
            height="270px"
            panel="postgres"
          />

          <TranslationNotes
            explanation={candidateExplanation}
            validationResult={validationResult}
            decision={decision}
          />
        </div>

      </div>

      {/* ── VISUAL AGENT PIPELINE STEPPER ─────────────────────────────── */}
      <div className="card wb-pipeline-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="mono-label" style={{ fontSize: '11px', color: 'var(--fg)' }}>
            LANGGRAPH AGENT EXECUTION PIPELINE:
          </span>
        </div>

        <div className="wb-pipeline-steps">
          <span className={pipelineStepClass('plan', currentStep)} title="SQLGlot + dialect rules (no LLM)">
            1. Scan risks
          </span>
          <span className="wb-pipeline-arrow" aria-hidden="true">→</span>
          <span className={pipelineStepClass('act', currentStep)} title="OpenAI translate">
            2. Translate (LLM) {attemptCount > 1 ? `#${attemptCount}` : ''}
          </span>
          <span className="wb-pipeline-arrow" aria-hidden="true">→</span>
          <span className={pipelineStepClass('review', currentStep)} title="Approve before proof">
            3. Approve
          </span>
          <span className="wb-pipeline-arrow" aria-hidden="true">→</span>
          <span className={pipelineStepClass('measure', currentStep)} title="Local DuckDB">
            4. Run in test DB
          </span>
          <span className="wb-pipeline-arrow" aria-hidden="true">→</span>
          <span className={pipelineStepClass('heal', currentStep)}>
            5. Compare results
          </span>
          <span className="wb-pipeline-arrow" aria-hidden="true">→</span>
          <span className={pipelineStepClass('finish', currentStep)}>
            6. {currentStep === 'done' ? '✓ Results match' : currentStep === 'escalated' ? 'Needs review' : 'Finish'}
          </span>
        </div>
      </div>

      {/* ── BOTTOM DUAL DOCK: TERMINAL (LEFT) + EVIDENCE MATRIX (RIGHT) ─ */}
      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: '1fr 1fr', 
        gap: '14px' 
      }}>
        
        {/* LEFT DOCK: LIVE STREAMING LANGGRAPH TERMINAL */}
        <div className="card wb-log-panel">
          {/* Terminal Title Bar */}
          <div className="wb-log-panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className={`wb-status-dot ${isRunning ? 'is-live' : ''}`} aria-hidden="true" />
              <span className="mono-label" style={{ fontSize: '11px', color: 'var(--fg)' }}>
                LANGGRAPH STREAMING LOGS
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span className="mono" style={{ fontSize: '10.5px', color: 'var(--fg-muted)' }}>
                Attempts: {attemptCount} / 3
              </span>
              <span className={`mono wb-stream-state ${isRunning ? 'is-live' : ''}`}>
                {isRunning ? 'STREAMING' : 'IDLE'}
              </span>
            </div>
          </div>

          {/* Terminal Body */}
          <div ref={logContainerRef} className="wb-log-body">
            {logs.length === 0 ? (
              <div className="wb-log-empty">
                Ready to execute. Click Run Modernization to observe LangGraph node transitions.
              </div>
            ) : (
              logs.map((log, idx) => (
                <div key={idx} className="wb-log-line">
                  <span className="wb-log-time">[{log.time}]</span>
                  <span className={logTagClassName(log.tag)}>[{log.tag}]</span>
                  <span className={`wb-log-msg wb-log-msg--${log.type || 'info'}`}>{log.message}</span>
                </div>
              ))
            )}
          </div>

          {/* Terminal Footer */}
          <div style={{ 
            background: 'var(--surface)', 
            borderTop: '1px solid var(--hairline)', 
            padding: '5px 12px',
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '10.5px',
            color: 'var(--fg-muted)',
            fontFamily: 'var(--font-mono)'
          }}>
            <span>Sandbox: DuckDB 1.0.0 (Isolated)</span>
            <span>Checkpointer: MemorySaver</span>
          </div>
        </div>

        {/* RIGHT DOCK: EVIDENCE & PROOF MATRIX */}
        <div className="card" style={{ 
          background: 'var(--surface)', 
          border: '1px solid var(--hairline)', 
          borderRadius: '8px', 
          overflow: 'hidden', 
          display: 'flex', 
          flexDirection: 'column',
          height: '360px',
          minHeight: '320px'
        }}>
          {/* Evidence Tab Bar */}
          <div style={{ 
            background: 'var(--surface-2)', 
            borderBottom: '1px solid var(--hairline)', 
            padding: '6px 12px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}>
            <div className="segctl" style={{ padding: '2px' }}>
              <button 
                className={`seg ${activeEvidenceTab === 'proof' ? 'on' : ''}`}
                onClick={() => setActiveEvidenceTab('proof')}
                style={{ height: '24px', padding: '0 10px', fontSize: '11px' }}
              >
                Result comparison
              </button>
              <button 
                className={`seg ${activeEvidenceTab === 'risks' ? 'on' : ''}`}
                onClick={() => setActiveEvidenceTab('risks')}
                style={{ height: '24px', padding: '0 10px', fontSize: '11px' }}
                title="SQLGlot + dialect rules from Plan; may include candidate lint after Measure"
              >
                Migration risks ({riskFlags.length})
              </button>
              <button 
                className={`seg ${activeEvidenceTab === 'dossier' ? 'on' : ''}`}
                onClick={() => setActiveEvidenceTab('dossier')}
                style={{ height: '24px', padding: '0 10px', fontSize: '11px' }}
              >
                Human Review
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Link
                to="/ast-diff"
                state={{
                  source_sql: oracleSql,
                  target_sql: candidateSql || editedCandidateSql || referenceSql,
                  case_id: selectedCaseId,
                  case_title: selectedCaseTitle(),
                  ast_diff: astDiff
                }}
                style={{
                  fontSize: '11px',
                  color: '#3b82f6',
                  textDecoration: 'none',
                  fontWeight: 500,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
                title="Inspect compiler AST tree on dedicated page"
              >
                <span>AST Diff Studio &rarr;</span>
              </Link>
              <span className="mono" style={{ fontSize: '10.5px', color: 'var(--fg-muted)' }}>
                EVIDENCE VERIFICATION
              </span>
            </div>
          </div>

          {/* Evidence Body */}
          <div style={{ flex: 1, padding: '12px 14px', overflowY: 'auto' }}>
            
            {/* TAB 1: MULTISET PROOF & DIFF */}
            {activeEvidenceTab === 'proof' && (
              <div>
                {validationResult ? (
                  <div>
                    {/* Row metric tiles */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '10px' }}>
                      <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', padding: '6px 10px', borderRadius: '4px', textAlign: 'center' }}>
                        <div className="mono-label" style={{ fontSize: '9.5px' }}>ORACLE (SOURCE)</div>
                        <div className="mono" style={{ fontSize: '15px', color: 'var(--fg)', marginTop: '2px' }}>
                          {validationResult.expected_rows} rows
                        </div>
                      </div>
                      <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', padding: '6px 10px', borderRadius: '4px', textAlign: 'center' }}>
                        <div className="mono-label" style={{ fontSize: '9.5px' }}>POSTGRES (TARGET)</div>
                        <div className="mono" style={{ fontSize: '15px', color: validationResult.passed ? 'var(--ok)' : 'var(--bad)', marginTop: '2px' }}>
                          {validationResult.actual_rows} rows
                        </div>
                      </div>
                      <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', padding: '6px 10px', borderRadius: '4px', textAlign: 'center' }}>
                        <div className="mono-label" style={{ fontSize: '9.5px' }}>SEMANTIC DRIFT</div>
                        <div className="mono" style={{ fontSize: '15px', color: (validationResult.total_missing + validationResult.total_extra) === 0 ? 'var(--ok)' : 'var(--bad)', marginTop: '2px' }}>
                          {(validationResult.total_missing + validationResult.total_extra) === 0 ? 'NONE' : `-${validationResult.total_missing} / +${validationResult.total_extra}`}
                        </div>
                      </div>
                    </div>

                    {/* Pass banner */}
                    {validationResult.passed ? (
                      <div style={{
                        background: 'rgba(107, 210, 154, 0.08)',
                        border: '1px solid rgba(107, 210, 154, 0.25)',
                        borderRadius: '4px',
                        padding: '10px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        marginBottom: '10px'
                      }}>
                        <div style={{ color: 'var(--ok)', fontSize: '16px' }}>✓</div>
                        <div style={{ fontSize: '12px', color: 'var(--fg)' }}>
                          <strong>{validationResult.proof_gap ? 'Proof required:' : validationResult.invariants_only ? 'Proof rules passed:' : 'Deterministic parity proven:'}</strong> {validationResult.message || `All ${validationResult.expected_rows} rows match reference baseline with zero semantic drift.`}
                        </div>
                      </div>
                    ) : (
                      <div style={{
                        background: 'rgba(239, 68, 68, 0.07)',
                        border: '1px solid rgba(239, 68, 68, 0.25)',
                        borderRadius: '4px',
                        padding: '8px 12px',
                        fontSize: '11.5px',
                        color: 'var(--bad)',
                        marginBottom: '10px'
                      }}>
                        {validationResult.proof_gap
                          ? 'Proof gap: add reference SQL or define proof rules on Contracts to certify.'
                          : validationResult.message || 'Semantic drift detected — result sets do not match.'}
                      </div>
                    )}

                    {/* Proof rule checks */}
                    {validationResult.invariant_results?.length > 0 && (
                      <div style={{ marginBottom: '10px' }}>
                        <div className="mono-label" style={{ fontSize: '9.5px', marginBottom: '5px' }}>PROOF RULE CHECKS</div>
                        {validationResult.invariant_results.map((inv, idx) => (
                          <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', padding: '3px 0', borderBottom: '1px solid var(--hairline)' }}>
                            <span style={{ color: inv.passed ? 'var(--ok)' : 'var(--bad)', fontWeight: 700, minWidth: '14px' }}>{inv.passed ? '✓' : '✗'}</span>
                            <span style={{ color: 'var(--fg)' }}>{inv.title}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* QUERY EXECUTION DATA PREVIEW (DUAL: TARGET vs SOURCE) */}
                    {(targetRowsPreview.length > 0 || sourceRowsPreview.length > 0) && (
                      <div style={{ marginBottom: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div className="mono-label" style={{ fontSize: '9.5px' }}>
                              EXECUTION OUTPUT PREVIEW
                            </div>
                            <span style={{ fontSize: '9px', padding: '1px 6px', borderRadius: '3px', background: 'var(--bg-2)', border: '1px solid var(--hairline)', color: 'var(--fg-muted)', fontFamily: 'var(--font-mono)' }}>
                              {previewTab === 'target' ? `${targetRowsPreview.length} sample rows` : `${sourceRowsPreview.length} sample rows`}
                            </span>
                          </div>
                          <div style={{ display: 'flex', gap: '4px', background: 'var(--bg-2)', padding: '2px', borderRadius: '4px', border: '1px solid var(--hairline)' }}>
                            <button
                              type="button"
                              onClick={() => setPreviewTab('target')}
                              style={{
                                background: previewTab === 'target' ? 'var(--bg)' : 'transparent',
                                color: previewTab === 'target' ? 'var(--fg)' : 'var(--fg-muted)',
                                border: previewTab === 'target' ? '1px solid var(--hairline)' : 'none',
                                borderRadius: '3px',
                                padding: '2px 8px',
                                fontSize: '10px',
                                cursor: 'pointer',
                                fontWeight: previewTab === 'target' ? 600 : 400
                              }}
                            >
                              PostgreSQL (Target)
                            </button>
                            {sourceRowsPreview.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setPreviewTab('source')}
                                style={{
                                  background: previewTab === 'source' ? 'var(--bg)' : 'transparent',
                                  color: previewTab === 'source' ? 'var(--fg)' : 'var(--fg-muted)',
                                  border: previewTab === 'source' ? '1px solid var(--hairline)' : 'none',
                                  borderRadius: '3px',
                                  padding: '2px 8px',
                                  fontSize: '10px',
                                  cursor: 'pointer',
                                  fontWeight: previewTab === 'source' ? 600 : 400
                                }}
                              >
                                Oracle (Ground Truth)
                              </button>
                            )}
                          </div>
                        </div>

                        {(() => {
                          const activeRows = previewTab === 'target' ? targetRowsPreview : sourceRowsPreview
                          if (!activeRows || activeRows.length === 0) {
                            return (
                              <div style={{ padding: '10px', textAlign: 'center', fontSize: '11px', color: 'var(--fg-muted)', background: 'var(--bg-2)', borderRadius: '4px', border: '1px solid var(--hairline)' }}>
                                No output preview available.
                              </div>
                            )
                          }
                          const cols = Object.keys(activeRows[0])
                          return (
                            <div style={{ border: '1px solid var(--hairline)', borderRadius: '4px', overflowX: 'auto', background: 'var(--bg-2)' }}>
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5px', fontFamily: 'var(--font-mono)' }}>
                                <thead>
                                  <tr style={{ background: 'rgba(255, 255, 255, 0.03)' }}>
                                    {cols.map((col) => (
                                      <th
                                        key={col}
                                        style={{
                                          padding: '5px 8px',
                                          textAlign: 'left',
                                          color: 'var(--fg-muted)',
                                          fontWeight: 600,
                                          borderBottom: '1px solid var(--hairline)',
                                          fontSize: '9.5px',
                                          textTransform: 'uppercase',
                                          letterSpacing: '0.04em',
                                          whiteSpace: 'nowrap'
                                        }}
                                      >
                                        {col}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {activeRows.map((row, i) => (
                                    <tr
                                      key={i}
                                      style={{
                                        borderBottom: i < activeRows.length - 1 ? '1px solid var(--hairline)' : 'none',
                                        background: i % 2 === 0 ? 'transparent' : 'rgba(255, 255, 255, 0.015)'
                                      }}
                                    >
                                      {cols.map((col) => {
                                        const val = row[col]
                                        const isNull = val === null || val === undefined
                                        const isEmpty = val === ''
                                        return (
                                          <td
                                            key={col}
                                            style={{
                                              padding: '4px 8px',
                                              color: isNull ? 'var(--fg-muted)' : 'var(--fg)',
                                              whiteSpace: 'nowrap'
                                            }}
                                          >
                                            {isNull ? (
                                              <span style={{ color: 'var(--fg-muted)', fontStyle: 'italic', opacity: 0.6 }}>NULL</span>
                                            ) : isEmpty ? (
                                              <span style={{ color: 'var(--bad)', fontStyle: 'italic' }}>&quot;&quot;</span>
                                            ) : (
                                              String(val)
                                            )}
                                          </td>
                                        )
                                      })}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )
                        })()}
                      </div>
                    )}

                    {/* Column-level parity summary */}
                    {columnSummaries.length > 0 && (
                      <div style={{ marginBottom: '10px' }}>
                        <div className="mono-label" style={{ fontSize: '9.5px', marginBottom: '5px' }}>COLUMN PARITY</div>
                        <div style={{ border: '1px solid var(--hairline)', borderRadius: '4px', overflow: 'hidden' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5px', fontFamily: 'var(--font-mono)' }}>
                            <thead>
                              <tr style={{ background: 'var(--bg-2)' }}>
                                <th style={{ padding: '4px 8px', textAlign: 'left', color: 'var(--fg-muted)', fontWeight: 500, borderBottom: '1px solid var(--hairline)' }}>Column</th>
                                <th style={{ padding: '4px 8px', textAlign: 'center', color: 'var(--fg-muted)', fontWeight: 500, borderBottom: '1px solid var(--hairline)' }}>Match</th>
                                <th style={{ padding: '4px 8px', textAlign: 'right', color: 'var(--fg-muted)', fontWeight: 500, borderBottom: '1px solid var(--hairline)' }}>Sum delta</th>
                              </tr>
                            </thead>
                            <tbody>
                              {columnSummaries.map((col, i) => (
                                <tr key={i} style={{ borderBottom: i < columnSummaries.length - 1 ? '1px solid var(--hairline)' : 'none' }}>
                                  <td style={{ padding: '4px 8px', color: 'var(--fg)' }}>{col.column}</td>
                                  <td style={{ padding: '4px 8px', textAlign: 'center' }}>
                                    <span style={{
                                      display: 'inline-block',
                                      padding: '1px 6px',
                                      borderRadius: '3px',
                                      fontSize: '9.5px',
                                      fontWeight: 600,
                                      background: col.status === 'MATCH' ? 'rgba(107,210,154,0.12)' : 'rgba(239,68,68,0.10)',
                                      color: col.status === 'MATCH' ? 'var(--ok)' : 'var(--bad)'
                                    }}>
                                      {col.status === 'MATCH' ? `${col.match_rate}%` : col.status}
                                    </span>
                                  </td>
                                  <td style={{ padding: '4px 8px', textAlign: 'right', color: col.sum_delta == null ? 'var(--fg-muted)' : col.sum_delta === 0 ? 'var(--ok)' : 'var(--bad)' }}>
                                    {col.sum_delta != null ? (col.sum_delta >= 0 ? `+${col.sum_delta}` : `${col.sum_delta}`) : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Missing rows diff table */}
                    {validationResult.missing_rows_sample?.length > 0 && (
                      <div style={{ marginBottom: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '5px' }}>
                          <div className="mono-label" style={{ fontSize: '9.5px' }}>
                            ROWS PRESENT IN ORACLE — MISSING IN POSTGRES
                          </div>
                          <span style={{ fontSize: '9px', padding: '1px 6px', borderRadius: '3px', background: 'rgba(239,68,68,0.12)', color: 'var(--bad)', fontWeight: 600 }}>
                            {validationResult.total_missing} DROPPED
                          </span>
                        </div>
                        <div style={{ border: '1px solid rgba(239,68,68,0.3)', borderRadius: '4px', overflow: 'hidden' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5px', fontFamily: 'var(--font-mono)' }}>
                            {/* Derive column headers from first row if it is an object */}
                            {typeof validationResult.missing_rows_sample[0] === 'object' && !Array.isArray(validationResult.missing_rows_sample[0]) && (
                              <thead>
                                <tr style={{ background: 'rgba(239,68,68,0.07)' }}>
                                  {Object.keys(validationResult.missing_rows_sample[0]).map((col) => (
                                    <th key={col} style={{ padding: '4px 8px', textAlign: 'left', color: 'var(--bad)', fontWeight: 600, borderBottom: '1px solid rgba(239,68,68,0.2)', textTransform: 'uppercase', fontSize: '9px' }}>{col}</th>
                                  ))}
                                </tr>
                              </thead>
                            )}
                            <tbody>
                              {validationResult.missing_rows_sample.map((row, i) => (
                                <tr key={i} style={{ background: i % 2 === 0 ? 'rgba(239,68,68,0.04)' : 'transparent', borderBottom: i < validationResult.missing_rows_sample.length - 1 ? '1px solid rgba(239,68,68,0.12)' : 'none' }}>
                                  {typeof row === 'object' && !Array.isArray(row)
                                    ? Object.values(row).map((val, j) => (
                                        <td key={j} style={{ padding: '4px 8px', color: 'var(--bad)' }}>{val}</td>
                                      ))
                                    : Array.isArray(row)
                                      ? row.map((val, j) => <td key={j} style={{ padding: '4px 8px', color: 'var(--bad)' }}>{String(val)}</td>)
                                      : <td style={{ padding: '4px 8px', color: 'var(--bad)' }}>{String(row)}</td>
                                  }
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {validationResult.total_missing > validationResult.missing_rows_sample.length && (
                            <div style={{ padding: '4px 8px', fontSize: '10px', color: 'var(--fg-muted)', background: 'var(--bg-2)', borderTop: '1px solid rgba(239,68,68,0.15)' }}>
                              + {validationResult.total_missing - validationResult.missing_rows_sample.length} more rows not shown
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Extra rows (spurious rows in postgres) */}
                    {extraRowsSample.length > 0 && (
                      <div style={{ marginBottom: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '5px' }}>
                          <div className="mono-label" style={{ fontSize: '9.5px' }}>SPURIOUS ROWS IN POSTGRES — NOT IN ORACLE</div>
                          <span style={{ fontSize: '9px', padding: '1px 6px', borderRadius: '3px', background: 'rgba(251,191,36,0.12)', color: '#d97706', fontWeight: 600 }}>
                            {validationResult.total_extra} EXTRA
                          </span>
                        </div>
                        <div style={{ border: '1px solid rgba(251,191,36,0.3)', borderRadius: '4px', overflow: 'hidden' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5px', fontFamily: 'var(--font-mono)' }}>
                            {typeof extraRowsSample[0] === 'object' && !Array.isArray(extraRowsSample[0]) && (
                              <thead>
                                <tr style={{ background: 'rgba(251,191,36,0.07)' }}>
                                  {Object.keys(extraRowsSample[0]).map((col) => (
                                    <th key={col} style={{ padding: '4px 8px', textAlign: 'left', color: '#d97706', fontWeight: 600, borderBottom: '1px solid rgba(251,191,36,0.2)', textTransform: 'uppercase', fontSize: '9px' }}>{col}</th>
                                  ))}
                                </tr>
                              </thead>
                            )}
                            <tbody>
                              {extraRowsSample.map((row, i) => (
                                <tr key={i} style={{ background: i % 2 === 0 ? 'rgba(251,191,36,0.04)' : 'transparent', borderBottom: i < extraRowsSample.length - 1 ? '1px solid rgba(251,191,36,0.12)' : 'none' }}>
                                  {typeof row === 'object' && !Array.isArray(row)
                                    ? Object.values(row).map((val, j) => (
                                        <td key={j} style={{ padding: '4px 8px', color: '#d97706' }}>{val}</td>
                                      ))
                                    : Array.isArray(row)
                                      ? row.map((val, j) => <td key={j} style={{ padding: '4px 8px', color: '#d97706' }}>{String(val)}</td>)
                                      : <td style={{ padding: '4px 8px', color: '#d97706' }}>{String(row)}</td>
                                  }
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Cell-level value diffs (for Case 2 / Case 3 where row count matches but values differ) */}
                    {cellDiffs.length > 0 && (
                      <div style={{ marginBottom: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '5px' }}>
                          <div className="mono-label" style={{ fontSize: '9.5px' }}>VALUE-LEVEL DRIFT</div>
                          <span style={{ fontSize: '9px', padding: '1px 6px', borderRadius: '3px', background: 'rgba(239,68,68,0.12)', color: 'var(--bad)', fontWeight: 600 }}>
                            {cellDiffs.length} CELL{cellDiffs.length !== 1 ? 'S' : ''} DIFFER
                          </span>
                        </div>
                        <div style={{ border: '1px solid rgba(239,68,68,0.3)', borderRadius: '4px', overflow: 'hidden' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5px', fontFamily: 'var(--font-mono)' }}>
                            <thead>
                              <tr style={{ background: 'rgba(239,68,68,0.07)' }}>
                                <th style={{ padding: '4px 8px', textAlign: 'left', color: 'var(--bad)', fontWeight: 600, borderBottom: '1px solid rgba(239,68,68,0.2)', fontSize: '9px' }}>KEY</th>
                                <th style={{ padding: '4px 8px', textAlign: 'left', color: 'var(--bad)', fontWeight: 600, borderBottom: '1px solid rgba(239,68,68,0.2)', fontSize: '9px' }}>COLUMN</th>
                                <th style={{ padding: '4px 8px', textAlign: 'left', color: 'var(--bad)', fontWeight: 600, borderBottom: '1px solid rgba(239,68,68,0.2)', fontSize: '9px' }}>ORACLE VALUE</th>
                                <th style={{ padding: '4px 8px', textAlign: 'left', color: 'var(--bad)', fontWeight: 600, borderBottom: '1px solid rgba(239,68,68,0.2)', fontSize: '9px' }}>POSTGRES VALUE</th>
                                <th style={{ padding: '4px 8px', textAlign: 'right', color: 'var(--bad)', fontWeight: 600, borderBottom: '1px solid rgba(239,68,68,0.2)', fontSize: '9px' }}>DELTA</th>
                              </tr>
                            </thead>
                            <tbody>
                              {cellDiffs.slice(0, 15).map((diff, i) => (
                                <tr key={i} style={{ borderBottom: i < Math.min(cellDiffs.length, 15) - 1 ? '1px solid rgba(239,68,68,0.1)' : 'none', background: i % 2 === 0 ? 'rgba(239,68,68,0.03)' : 'transparent' }}>
                                  <td style={{ padding: '4px 8px', color: 'var(--fg-muted)' }}>{diff.key}</td>
                                  <td style={{ padding: '4px 8px', color: 'var(--fg)' }}>{diff.column}</td>
                                  <td style={{ padding: '4px 8px', color: 'var(--fg)' }}>{diff.source_value}</td>
                                  <td style={{ padding: '4px 8px', color: 'var(--bad)' }}>{diff.target_value}</td>
                                  <td style={{ padding: '4px 8px', textAlign: 'right', color: 'var(--bad)', fontWeight: 600 }}>{diff.delta}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {cellDiffs.length > 15 && (
                            <div style={{ padding: '4px 8px', fontSize: '10px', color: 'var(--fg-muted)', background: 'var(--bg-2)', borderTop: '1px solid rgba(239,68,68,0.15)' }}>
                              + {cellDiffs.length - 15} more diffs not shown
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* AST Studio link */}
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 12px',
                      background: 'var(--bg-2)',
                      border: '1px solid var(--hairline)',
                      borderRadius: '6px',
                      marginTop: '10px',
                      fontSize: '11px'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ color: 'var(--fg)', fontWeight: 600 }}>Compiler AST Lineage:</span>
                        <span style={{ color: 'var(--fg-muted)' }}>
                          {astDiff?.summary?.total_changes ? `${astDiff.summary.total_changes} node transformations verified` : 'AST diff ready for inspection'}
                        </span>
                      </div>
                      <Link
                        to="/ast-diff"
                        state={{
                          source_sql: oracleSql,
                          target_sql: candidateSql || editedCandidateSql || referenceSql,
                          case_id: selectedCaseId,
                          case_title: selectedCaseTitle(),
                          ast_diff: astDiff
                        }}
                        style={{
                          color: '#3b82f6',
                          textDecoration: 'none',
                          fontWeight: 500,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px'
                        }}
                      >
                        <span>Open AST Studio &rarr;</span>
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', color: 'var(--fg-muted)', fontSize: '11.5px', paddingTop: '40px' }}>
                    Run the modernization pipeline to inspect deterministic multiset comparison results.
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: AST HAZARDS */}
            {activeEvidenceTab === 'risks' && (
              <div>
                {riskFlags.length === 0 ? (
                  <div style={{ textAlign: 'center', color: 'var(--fg-muted)', fontSize: '11.5px', paddingTop: '40px' }}>
                    Run modernization to scan Oracle SQL (SQLGlot + dialect rules, no LLM).
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {riskFlags.map((flag, idx) => (
                      <div key={idx} style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '4px', padding: '8px 10px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '8px', flexWrap: 'wrap' }}>
                          <span className="mono" style={{ fontWeight: 600, fontSize: '11.5px', color: 'var(--fg)' }}>
                            {flag.title}
                          </span>
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            <span className="chip chip-info" style={{ fontSize: '9px' }}>
                              {String(flag.source || 'legacy').toLowerCase() === 'sqlglot' ? 'SQLGlot' : 'Dialect rule'}
                            </span>
                            <span className={`chip chip-${flag.severity === 'CRITICAL' ? 'bad' : flag.severity === 'HIGH' ? 'warn' : 'info'}`} style={{ fontSize: '9.5px' }}>
                              {flag.severity}
                            </span>
                          </div>
                        </div>
                        <p style={{ fontSize: '11px', color: 'var(--fg-soft)', marginBottom: '4px', lineHeight: 1.4 }}>
                          {flag.description}
                        </p>
                        {flag.pg_fix && (
                          <div className="mono" style={{ fontSize: '10.5px', color: 'var(--ok)', background: 'var(--bg)', padding: '4px 6px', borderRadius: '3px', border: '1px solid var(--hairline)' }}>
                            PG Fix: {flag.pg_fix}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: HUMAN REVIEW & GUIDED RETRY */}
            {activeEvidenceTab === 'dossier' && (
              <div>
                {candidateMeasurements.length > 0 && (
                  <div style={{ marginBottom: '12px' }}>
                    <div className="mono-label" style={{ fontSize: '9.5px', marginBottom: '6px', color: 'var(--accent-2)' }}>
                      MULTI-CANDIDATE PROOF COMPARISON (SELECT TO RE-MEASURE):
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {candidateMeasurements.map((c) => (
                        <div key={c.index} style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '4px', padding: '8px 10px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                            <span className="mono" style={{ fontSize: '11px', fontWeight: 600 }}>{c.label || `Candidate ${c.index + 1}`}</span>
                            <span className="mono" style={{ fontSize: '10px', color: c.validation_passed ? 'var(--ok)' : 'var(--bad)' }}>
                              {c.actual_rows}/{c.expected_rows} rows {c.validation_passed ? 'PASS' : `(-${c.total_missing}/+${c.total_extra})`}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="btn-ghost"
                            disabled={isRunning || !runId}
                            onClick={() => selectCandidate(c.index)}
                            style={{ fontSize: '10.5px', padding: '4px 10px' }}
                          >
                            Select &amp; re-test
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {decision?.outcome === 'PREFLIGHT_REQUIRED' && !dossier ? (
                  <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '6px', padding: '12px 14px' }}>
                    <div className="mono-label" style={{ fontSize: '9.5px', color: 'var(--warn)', marginBottom: '6px' }}>
                      PRE-FLIGHT (NOT ROW DRIFT)
                    </div>
                    <p style={{ fontSize: '12px', color: 'var(--fg)', lineHeight: 1.45, margin: 0 }}>
                      Pipeline paused before translation. Confirm join semantics, date boundaries, and NULL/empty-string rules in the pre-flight dialog, then re-run.
                    </p>
                  </div>
                ) : dossier ? (
                  <HumanReviewDossier
                    dossier={dossier}
                    onApplyHint={runHumanGuidedRetry}
                    onEditSqlAndRevalidate={runValidateOnly}
                    isRunning={isRunning}
                    editedSql={editedCandidateSql}
                    setEditedSql={setEditedCandidateSql}
                  />
                ) : decision?.passed ? (
                  <div style={{ textAlign: 'center', color: 'var(--ok)', fontSize: '12px', paddingTop: '35px' }}>
                    ✓ Proof passed — query verified in the sandbox. No human review needed for this run.
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', color: 'var(--fg-muted)', fontSize: '11.5px', paddingTop: '40px' }}>
                    If automated retries can&apos;t pass, a human review summary and hint box will appear here.
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: AST SEMANTIC DIFF (STUDIO REDIRECT) */}
            {activeEvidenceTab === 'ast_diff' && (
              <div style={{
                padding: '28px 16px',
                textAlign: 'center',
                background: 'var(--bg-2)',
                borderRadius: '8px',
                border: '1px solid var(--hairline)'
              }}>
                <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--fg)', marginBottom: '6px' }}>
                  AST Semantic Diff Studio
                </div>
                <p style={{ fontSize: '11.5px', color: 'var(--fg-muted)', maxWidth: '420px', margin: '0 auto 14px auto', lineHeight: 1.45 }}>
                  The AST diff now runs in a dedicated full-viewport studio page with node filtering, clause dual-trees, and dialect preservation proofs.
                </p>
                <Link
                  to="/ast-diff"
                  state={{
                    source_sql: oracleSql,
                    target_sql: candidateSql || editedCandidateSql || referenceSql,
                    case_id: selectedCaseId,
                    case_title: selectedCaseTitle(),
                    ast_diff: astDiff
                  }}
                  className="btn-primary"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 16px',
                    fontSize: '12px',
                    textDecoration: 'none'
                  }}
                >
                  <span>Launch AST Diff Studio &rarr;</span>
                </Link>
              </div>
            )}

          </div>
        </div>

      </div>

      {approvalOpen && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex',
          alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '24px',
        }}>
          <div style={{
            background: 'var(--surface)', border: '1px solid var(--hairline-2)', borderRadius: '10px',
            maxWidth: '640px', width: '100%', padding: '22px 24px', maxHeight: '90vh', overflowY: 'auto',
            boxShadow: '0 16px 48px rgba(0,0,0,0.2)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '16px' }}>
              <div>
                <h3 style={{ fontSize: '18px', margin: 0, color: 'var(--fg)', fontWeight: 600, letterSpacing: '-0.02em' }}>
                  Approve translation
                </h3>
                <p style={{ fontSize: '12.5px', color: 'var(--fg-soft)', marginTop: '6px', lineHeight: 1.45 }}>
                  Not executed yet — edit SQL if needed, then run read-only proof in DuckDB.
                </p>
              </div>
              <span className="chip chip-warn" style={{ fontSize: '11px', flexShrink: 0 }}>
                Attempt {approvalAttempt}
              </span>
            </div>

            {approvalOptions.length > 1 && (
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--fg)', marginBottom: '6px' }}>
                  Translation Hypothesis / LLM Variant ({approvalOptions.length} distinct candidates available)
                </label>
                <select
                  value={selectedApprovalOptionIndex}
                  onChange={(e) => {
                    const idx = Number(e.target.value)
                    setSelectedApprovalOptionIndex(idx)
                    const opt = approvalOptions[idx]
                    if (opt?.sql) {
                      setApprovalDraftSql(opt.sql)
                      if (opt.explanation) setApprovalExplanation(opt.explanation)
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    fontSize: '12.5px',
                    background: 'var(--bg)',
                    border: '1px solid var(--hairline-2)',
                    borderRadius: '6px',
                    color: 'var(--fg)',
                    cursor: 'pointer',
                    outline: 'none'
                  }}
                >
                  {approvalOptions.map((o, i) => {
                    const formatVariantLabel = (raw) => {
                      if (raw === 'strict_oracle_equivalence' || raw === 'join_on_filters') {
                        return 'Candidate 1: Strict Oracle Equivalence (NULLIF & Join Relocation)'
                      }
                      if (raw === 'ansi_standard' || raw === 'null_and_dates') {
                        return 'Candidate 2: Standard ANSI PostgreSQL (COALESCE & Canonical Syntax)'
                      }
                      if (raw === 'defensive_explicit' || raw === 'literal_mapping') {
                        return 'Candidate 3: Explicit CASE / Guardrail Formulation'
                      }
                      return `Candidate ${i + 1}: ${raw.replace(/_/g, ' ')}`
                    }
                    return (
                      <option key={o.index ?? i} value={i}>
                        {formatVariantLabel(o.label || '')}
                      </option>
                    )
                  })}
                </select>
              </div>
            )}

            <div style={{ marginBottom: '16px' }}>
              <h4 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--fg)', margin: '0 0 8px 0' }}>
                Generated SQL
                <span style={{ fontWeight: 500, color: 'var(--fg-muted)', fontSize: '12px', marginLeft: '6px' }}>(editable)</span>
              </h4>
              <textarea
                value={approvalDraftSql}
                onChange={(e) => setApprovalDraftSql(e.target.value)}
                spellCheck={false}
                rows={11}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '12px',
                  lineHeight: 1.5,
                  padding: '12px 14px',
                  background: 'var(--bg)',
                  color: 'var(--fg)',
                  border: '1px solid var(--hairline-2)',
                  borderRadius: '8px',
                  resize: 'vertical',
                }}
              />
            </div>

            {(approvalNotesParsed.sections.length > 0 || approvalNotesFormatted) ? (
              <div style={{ marginBottom: '16px' }}>
                <h4 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--fg)', margin: '0 0 8px 0' }}>
                  Why this translation
                  {approvalNotesParsed.strategyLabel ? (
                    <span className="chip chip-info" style={{ marginLeft: '8px', fontSize: '10px', fontWeight: 500, verticalAlign: 'middle' }}>
                      {approvalNotesParsed.strategyLabel}
                    </span>
                  ) : null}
                </h4>
                <div style={{
                  fontSize: '13px',
                  color: 'var(--fg)',
                  lineHeight: 1.55,
                  padding: '12px 14px',
                  background: 'var(--bg-2)',
                  borderRadius: '8px',
                  border: '1px solid var(--hairline)',
                }}
                >
                  {approvalNotesParsed.sections.length > 0 ? (
                    <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {approvalNotesParsed.sections.map((s) => (
                        <li key={s.label} style={{ paddingLeft: '2px' }}>
                          <strong style={{ color: 'var(--fg)' }}>{s.label}:</strong>{' '}
                          <span style={{ color: 'var(--fg-soft)' }}>{s.content}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p style={{ margin: 0 }}>{approvalNotesFormatted}</p>
                  )}
                </div>
                <p style={{ fontSize: '11px', color: 'var(--fg-muted)', marginTop: '6px', lineHeight: 1.4 }}>
                  Model rationale only — pass/fail comes from proof, not from this text.
                </p>
              </div>
            ) : null}

            {approvalRiskHighlights.length > 0 && (
              <div style={{ marginBottom: '16px' }}>
                <h4 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--fg)', margin: '0 0 8px 0' }}>
                  Scan risks to address
                </h4>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {approvalRiskHighlights.slice(0, 3).map((flag, idx) => (
                    <span
                      key={idx}
                      title={flag.description || ''}
                      className="chip chip-warn"
                      style={{ fontSize: '11px', maxWidth: '100%', whiteSpace: 'normal', textAlign: 'left', lineHeight: 1.35 }}
                    >
                      {flag.title}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="btn-ghost" onClick={cancelApproval} style={{ fontSize: '12px' }}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setCandidateSql(approvalDraftSql)
                  setEditedCandidateSql(approvalDraftSql)
                  setApprovalOpen(false)
                  appendLog('APPROVE', 'SQL copied to workbench — use Re-test or Approve when ready.', 'info')
                }}
                style={{ fontSize: '12px' }}
              >
                Edit in workbench
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!approvalDraftSql.trim() || !runId}
                onClick={approveAndRunProof}
                style={{ fontSize: '12px', padding: '8px 18px' }}
              >
                Approve &amp; run proof
              </button>
            </div>
          </div>
        </div>
      )}

      {preflightOpen && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex',
          alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '24px',
        }}>
          <div style={{
            background: 'var(--surface)', border: '1px solid var(--hairline-2)', borderRadius: '8px',
            maxWidth: '480px', width: '100%', padding: '20px 22px',
          }}>
            <h3 style={{ fontSize: '16px', marginBottom: '8px', color: 'var(--fg)' }}>Pre-flight confirmation</h3>
            <p style={{ fontSize: '12px', color: 'var(--fg-soft)', marginBottom: '14px' }}>
              High-risk SQL detected with thin business intent. Confirm these rules before translation.
            </p>
            {preflightQuestions.map((q) => (
              <div key={q.id} style={{ marginBottom: '10px' }}>
                <label className="mono-label" style={{ fontSize: '10px', display: 'block', marginBottom: '4px' }}>{q.prompt}</label>
                <input
                  type="text"
                  value={preflightAnswers[q.id] || ''}
                  onChange={(e) => setPreflightAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', fontSize: '12px', background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '4px', color: 'var(--fg)' }}
                />
              </div>
            ))}
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '16px' }}>
              <button type="button" className="btn-ghost" onClick={() => setPreflightOpen(false)} style={{ fontSize: '12px' }}>Cancel</button>
              <button type="button" className="btn-primary" onClick={confirmPreflightAndRun} style={{ fontSize: '12px' }}>Confirm &amp; run</button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
