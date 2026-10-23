import React, { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import SqlEditor from '../components/SqlEditor'

const DEFAULT_CASES = [
  {
    id: 'custom',
    title: '✦ [Custom / New Query] — Type or paste any Oracle SQL',
    oracle_sql: '',
    reference_sql: '',
    business_intent: "Modernize and execute custom Oracle SQL in the DuckDB sandbox (2,467 records).",
    risk_hint: "Custom Mode: AST risks analyzed & candidate executed live against DuckDB."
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
    title: 'Case 4 — Store Channel Performance (DECODE Trap)',
    oracle_sql: `SELECT DECODE(o.store_id, 1, 'FLAGSHIP_STORE', 2, 'ONLINE_STORE', 'SECONDARY_OUTLET') AS store_channel,
       COUNT(DISTINCT o.order_id) AS total_orders,
       ROUND(SUM(oi.unit_price * oi.quantity), 2) AS gross_sales
FROM   orders o
JOIN   order_items oi ON o.order_id = oi.order_id
GROUP BY DECODE(o.store_id, 1, 'FLAGSHIP_STORE', 2, 'ONLINE_STORE', 'SECONDARY_OUTLET')
ORDER BY gross_sales DESC;`,
    reference_sql: `SELECT CASE 
         WHEN o.store_id = 1 THEN 'FLAGSHIP_STORE'
         WHEN o.store_id = 2 THEN 'ONLINE_STORE'
         ELSE 'SECONDARY_OUTLET'
       END AS store_channel,
       COUNT(DISTINCT o.order_id) AS total_orders,
       ROUND(SUM(oi.unit_price * oi.quantity), 2) AS gross_sales
FROM   orders o
JOIN   order_items oi ON o.order_id = oi.order_id
GROUP BY CASE 
           WHEN o.store_id = 1 THEN 'FLAGSHIP_STORE'
           WHEN o.store_id = 2 THEN 'ONLINE_STORE'
           ELSE 'SECONDARY_OUTLET'
         END
ORDER BY gross_sales DESC;`,
    business_intent: "Classify stores into business channels using Oracle DECODE and calculate aggregate sales.",
    risk_hint: "Oracle DECODE is proprietary; in PostgreSQL this maps to standard ANSI CASE WHEN expressions."
  },
  {
    id: 'case5',
    title: 'Case 5 — Top-5 Stores by Gross Revenue (ROWNUM Top-N)',
    oracle_sql: `SELECT * FROM (
    SELECT o.store_id,
           ROUND(SUM(oi.unit_price * oi.quantity), 2) AS store_revenue
    FROM   orders o
    JOIN   order_items oi ON o.order_id = oi.order_id
    GROUP BY o.store_id
    ORDER BY store_revenue DESC
) WHERE ROWNUM <= 5;`,
    reference_sql: `SELECT o.store_id,
       ROUND(SUM(oi.unit_price * oi.quantity), 2) AS store_revenue
FROM   orders o
JOIN   order_items oi ON o.order_id = oi.order_id
GROUP BY o.store_id
ORDER BY store_revenue DESC
LIMIT 5;`,
    business_intent: "Identify top 5 revenue-generating store locations.",
    risk_hint: "Oracle ROWNUM <= 5 filters rows during generation; in PostgreSQL this maps to ORDER BY ... LIMIT 5."
  },
  {
    id: 'case6',
    title: 'Case 6 — 30-Day Campaign Order Volume (Date Math)',
    oracle_sql: `SELECT o.store_id,
       COUNT(DISTINCT o.order_id) AS orders_in_window
FROM   orders o
WHERE  o.ordered_at >= TO_DATE('2021-03-01', 'YYYY-MM-DD')
  AND  o.ordered_at <  TO_DATE('2021-03-01', 'YYYY-MM-DD') + 30
GROUP BY o.store_id
ORDER BY o.store_id;`,
    reference_sql: `SELECT o.store_id,
       COUNT(DISTINCT o.order_id) AS orders_in_window
FROM   orders o
WHERE  o.ordered_at >= TIMESTAMP '2021-03-01 00:00:00'
  AND  o.ordered_at <  TIMESTAMP '2021-03-01 00:00:00' + INTERVAL '30 days'
GROUP BY o.store_id
ORDER BY o.store_id;`,
    business_intent: "Count orders placed in a 30-day campaign starting on March 1, 2021 by store.",
    risk_hint: "Oracle allows date + integer (days); in PostgreSQL this requires explicit + INTERVAL '30 days'."
  }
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
  const [riskFlags, setRiskFlags] = useState([])
  const [candidateSql, setCandidateSql] = useState('')
  const [candidateExplanation, setCandidateExplanation] = useState('')
  const [validationResult, setValidationResult] = useState(null)
  const [decision, setDecision] = useState(null)
  const [dossier, setDossier] = useState(null)
  const [humanHint, setHumanHint] = useState('')
  const [attemptCount, setAttemptCount] = useState(0)

  // Auto-scroll logs
  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight
    }
  }, [logs])

  const handleSelectCase = (e) => {
    const caseId = e.target.value
    setSelectedCaseId(caseId)
    const found = DEFAULT_CASES.find(c => c.id === caseId)
    if (found) {
      setOracleSql(found.oracle_sql)
      setReferenceSql(found.reference_sql)
      setBusinessIntent(found.business_intent)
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
      setRiskHint(matched.risk_hint)
    } else if (selectedCaseId !== 'custom') {
      setSelectedCaseId('custom')
      setReferenceSql('')
      setBusinessIntent('Modernize and execute custom Oracle SQL in the DuckDB sandbox (2,467 records).')
      setRiskHint('Custom Mode: AST risks analyzed & candidate executed live against DuckDB.')
    }
  }

  const resetState = () => {
    setLogs([])
    setRiskFlags([])
    setCandidateSql('')
    setCandidateExplanation('')
    setValidationResult(null)
    setDecision(null)
    setDossier(null)
    setHumanHint('')
    setAttemptCount(0)
    setTargetViewMode('candidate')
    setActiveEvidenceTab('proof')
    setCurrentStep('idle')
  }

  const appendLog = (tag, message, type = 'info') => {
    const time = new Date().toLocaleTimeString('en-US', { hour12: false, minute: '2-digit', second: '2-digit' })
    setLogs(prev => [...prev, { time, tag, message, type }])
  }

  const runModernization = async () => {
    if (isRunning || !oracleSql.trim()) return
    setIsRunning(true)
    resetState()
    setCurrentStep('plan')

    appendLog('INIT', 'QueryShift LangGraph engine initialized', 'info')
    appendLog('SANDBOX', 'Loaded DuckDB enterprise benchmark (2,467 records)', 'info')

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
        })
      })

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
              const event = JSON.parse(dataStr)
              handleStreamEvent(event)
            } catch (err) {
              console.error('SSE JSON parse error:', err, dataStr)
            }
          }
        }
      }

    } catch (err) {
      appendLog('FATAL', err.message, 'bad')
      setCurrentStep('idle')
    } finally {
      setIsRunning(false)
    }
  }

  const runHumanGuidedRetry = async () => {
    if (isRunning || !humanHint.trim()) return
    setIsRunning(true)

    appendLog('HUMAN', `Human reviewer injected guidance: "${humanHint}"`, 'warn')
    appendLog('ACT', `LangGraph ActNode: Attempt ${attemptCount + 1} (Guided Retry)...`, 'info')
    setCurrentStep('act')

    try {
      const response = await fetch('/api/modernize/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          oracle_sql: oracleSql,
          reference_sql: referenceSql,
          business_intent: businessIntent,
          human_hint: humanHint,
          history_count: attemptCount || 3,
        })
      })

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
              const event = JSON.parse(dataStr)
              handleStreamEvent(event)
            } catch (err) {
              console.error('SSE JSON parse error:', err, dataStr)
            }
          }
        }
      }

    } catch (err) {
      appendLog('FATAL', err.message, 'bad')
      setCurrentStep('idle')
    } finally {
      setIsRunning(false)
    }
  }

  const handleStreamEvent = (event) => {
    const { type, payload } = event

    switch (type) {
      case 'plan':
        setCurrentStep('act')
        setRiskFlags(payload.risk_flags || [])
        appendLog('PLAN', 'LangGraph plan_node: running AST risk analysis', 'info')
        if (payload.risks && payload.risks.length > 0) {
          appendLog('AST', `Found ${payload.risks.length} pre-flight hazards: ${payload.risks.join(', ')}`, 'warn')
        } else {
          appendLog('AST', 'Zero critical AST hazards detected in source SQL.', 'ok')
        }
        break

      case 'act':
        setCurrentStep('measure')
        setAttemptCount(payload.attempt)
        setCandidateSql(payload.candidate_sql || '')
        setCandidateExplanation(payload.explanation || '')
        appendLog('ACT', `LangGraph act_node: Attempt ${payload.attempt} (Synthesizing PostgreSQL SQL)...`, 'info')
        break

      case 'measure':
        setValidationResult(payload.validation)
        if (payload.validation?.passed) {
          setCurrentStep('done')
          appendLog('MEASURE', `Parity verified on Attempt ${payload.attempt}: Exact multiset equivalence (${payload.validation.expected_rows} rows).`, 'ok')
        } else {
          setCurrentStep('heal')
          appendLog('MEASURE', `Drift detected on Attempt ${payload.attempt}: -${payload.total_missing} missing, +${payload.total_extra} extra`, 'bad')
        }
        break

      case 'diagnose':
        if (payload.error) {
          appendLog('DIAGNOSE', `Root diagnostic: ${payload.error}`, 'warn')
          appendLog('HEAL', `LangGraph conditional edge triggered: healing loop for Attempt ${attemptCount + 1}...`, 'info')
        }
        break

      case 'escalate':
        setCurrentStep('escalated')
        setDecision({ passed: false, attempts: payload.total_attempts })
        setDossier(payload.dossier)
        appendLog('ESCALATE', `Automated cap reached (${payload.total_attempts} attempts). Dossier ready for human guidance.`, 'bad')
        setActiveEvidenceTab('dossier')
        break

      case 'finished':
        setCurrentStep(payload.passed ? 'done' : 'escalated')
        setDecision({ passed: payload.passed, attempts: payload.attempts })
        if (payload.target_sql) {
          setCandidateSql(payload.target_sql)
        }
        if (payload.dossier) {
          setDossier(payload.dossier)
        }
        appendLog('DONE', payload.passed ? 'Execution closed with deterministic parity.' : 'Awaiting human review guidance.', payload.passed ? 'ok' : 'warn')
        break

      default:
        break
    }
  }

  return (
    <div style={{ minHeight: 'calc(100vh - 56px)', padding: '16px 24px 32px 24px', background: 'var(--bg)', boxSizing: 'border-box' }}>
      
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="brand-mark" style={{ width: '16px', height: '16px' }}>
              <span className="sq1" style={{ width: '10px', height: '10px' }}></span>
              <span className="sq2" style={{ width: '10px', height: '10px' }}></span>
            </span>
            <span className="mono-label" style={{ color: 'var(--fg)', fontSize: '12px', letterSpacing: '0.08em' }}>
              WORKBENCH
            </span>
          </div>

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

          <span className="chip chip-info" style={{ fontSize: '11px' }}>
            Oracle 19c ➔ PostgreSQL 16
          </span>

          <Link 
            to="/contracts" 
            style={{ 
              fontSize: '11px', 
              color: 'var(--accent)', 
              background: 'var(--surface-2)', 
              border: '1px solid var(--hairline)', 
              borderRadius: '4px', 
              padding: '4px 8px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <span>📜 Contract: 5 Invariants Active</span>
            <span style={{ fontSize: '10px' }}>↗</span>
          </Link>
        </div>

        {/* Right: Pipeline Status & Run Action */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {decision ? (
            decision.passed ? (
              <span className="chip chip-ok" style={{ fontSize: '11px', padding: '4px 10px' }}>
                <span className="chip-pip"></span>
                VERIFIED (ATTEMPT {decision.attempts})
              </span>
            ) : (
              <span className="chip chip-warn" style={{ fontSize: '11px', padding: '4px 10px' }}>
                <span className="chip-pip"></span>
                HUMAN REVIEW REQUIRED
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
        <div className="card" style={{ padding: '14px', background: 'var(--surface)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="mono-label" style={{ color: 'var(--fg)' }}>// 1. SOURCE (ORACLE SQL)</span>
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
          />

          {/* Business Intent Description */}
          <div style={{ marginTop: '8px', fontSize: '11.5px', color: 'var(--fg-soft)', background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '4px', padding: '6px 10px', lineHeight: 1.4 }}>
            <strong>Intent:</strong> {businessIntent}
          </div>
        </div>

        {/* RIGHT: TARGET SQL (POSTGRESQL SYNTHESIZED / REFERENCE) */}
        <div className="card" style={{ padding: '14px', background: 'var(--surface)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="mono-label" style={{ color: 'var(--fg)' }}>// 2. TARGET (POSTGRESQL 16)</span>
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
          />

          {/* Explanation bar */}
          <div style={{ marginTop: '8px', fontSize: '11.5px', color: 'var(--fg-soft)', background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '4px', padding: '6px 10px', lineHeight: 1.4 }}>
            <strong>Dialect Transform:</strong> {candidateExplanation || 'Autonomous translation engine with AST risk awareness and DuckDB sandboxed verification.'}
          </div>
        </div>

      </div>

      {/* ── VISUAL AGENT PIPELINE STEPPER ─────────────────────────────── */}
      <div className="card" style={{ 
        background: 'var(--surface)', 
        border: '1px solid var(--hairline)', 
        borderRadius: '8px', 
        padding: '8px 16px',
        marginBottom: '14px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        flexWrap: 'wrap'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="mono-label" style={{ fontSize: '11px', color: 'var(--fg)' }}>
            LANGGRAPH AGENT EXECUTION PIPELINE:
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span className={`chip ${currentStep === 'plan' ? 'chip-info' : 'chip'}`} style={{ fontSize: '10.5px' }}>
            1. AST Plan
          </span>
          <span style={{ color: 'var(--hairline-2)' }}>➔</span>
          <span className={`chip ${currentStep === 'act' ? 'chip-info' : 'chip'}`} style={{ fontSize: '10.5px' }}>
            2. Synthesis {attemptCount > 1 ? `(#${attemptCount})` : ''}
          </span>
          <span style={{ color: 'var(--hairline-2)' }}>➔</span>
          <span className={`chip ${currentStep === 'measure' ? 'chip-info' : 'chip'}`} style={{ fontSize: '10.5px' }}>
            3. DuckDB Sandbox Exec
          </span>
          <span style={{ color: 'var(--hairline-2)' }}>➔</span>
          <span className={`chip ${currentStep === 'heal' ? 'chip-warn' : 'chip'}`} style={{ fontSize: '10.5px' }}>
            4. Deterministic Multiset Diff
          </span>
          <span style={{ color: 'var(--hairline-2)' }}>➔</span>
          <span className={`chip ${currentStep === 'done' ? 'chip-ok' : currentStep === 'escalated' ? 'chip-bad' : 'chip'}`} style={{ fontSize: '10.5px' }}>
            5. {currentStep === 'done' ? '✓ Parity Verified' : currentStep === 'escalated' ? 'Escalated' : 'Verify & Close'}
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
        <div className="card" style={{ 
          background: '#040507', 
          border: '1px solid var(--hairline)', 
          borderRadius: '8px', 
          overflow: 'hidden', 
          display: 'flex', 
          flexDirection: 'column',
          height: '310px'
        }}>
          {/* Terminal Title Bar */}
          <div style={{ 
            background: 'var(--surface-2)', 
            borderBottom: '1px solid var(--hairline)', 
            padding: '7px 12px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: isRunning ? 'var(--ok)' : 'var(--fg-muted)', display: 'inline-block' }}></span>
              <span className="mono-label" style={{ fontSize: '11px', color: 'var(--fg)' }}>
                LANGGRAPH STREAMING LOGS
              </span>
            </div>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span className="mono" style={{ fontSize: '10.5px', color: 'var(--fg-muted)' }}>
                Attempts: {attemptCount} / 3
              </span>
              <span className="mono" style={{ fontSize: '10.5px', color: 'var(--accent-2)' }}>
                {isRunning ? 'STREAMING' : 'IDLE'}
              </span>
            </div>
          </div>

          {/* Terminal Body */}
          <div 
            ref={logContainerRef}
            style={{ 
              flex: 1, 
              padding: '10px 14px', 
              overflowY: 'auto', 
              fontFamily: 'var(--font-mono)', 
              fontSize: '11.5px', 
              lineHeight: 1.55,
              color: 'var(--fg-soft)'
            }}
          >
            {logs.length === 0 ? (
              <div style={{ color: 'var(--fg-muted)', paddingTop: '60px', textAlign: 'center', fontSize: '11.5px' }}>
                Ready to execute. Click [▶ Run Modernization] to observe LangGraph node transitions.
              </div>
            ) : (
              logs.map((log, idx) => {
                let tagColor = 'var(--fg-muted)'
                if (log.type === 'ok') tagColor = 'var(--ok)'
                if (log.type === 'warn') tagColor = 'var(--warn)'
                if (log.type === 'bad') tagColor = 'var(--bad)'

                return (
                  <div key={idx} style={{ marginBottom: '4px', wordBreak: 'break-word' }}>
                    <span style={{ color: 'var(--fg-muted)', marginRight: '6px' }}>[{log.time}]</span>
                    <span style={{ color: tagColor, fontWeight: 600, marginRight: '6px' }}>[{log.tag}]</span>
                    <span style={{ color: log.type === 'bad' ? 'var(--bad)' : log.type === 'ok' ? 'var(--fg)' : 'var(--fg-soft)' }}>
                      {log.message}
                    </span>
                  </div>
                )
              })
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
          height: '310px'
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
                Multiset Proof &amp; Diff
              </button>
              <button 
                className={`seg ${activeEvidenceTab === 'risks' ? 'on' : ''}`}
                onClick={() => setActiveEvidenceTab('risks')}
                style={{ height: '24px', padding: '0 10px', fontSize: '11px' }}
              >
                AST Hazards ({riskFlags.length})
              </button>
              <button 
                className={`seg ${activeEvidenceTab === 'dossier' ? 'on' : ''}`}
                onClick={() => setActiveEvidenceTab('dossier')}
                style={{ height: '24px', padding: '0 10px', fontSize: '11px' }}
              >
                Human Review &amp; Retry
              </button>
            </div>

            <span className="mono" style={{ fontSize: '10.5px', color: 'var(--fg-muted)' }}>
              EVIDENCE VERIFICATION
            </span>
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
                        <div className="mono-label" style={{ fontSize: '9.5px' }}>EXPECTED ROWS</div>
                        <div className="mono" style={{ fontSize: '15px', color: 'var(--fg)', marginTop: '2px' }}>
                          {validationResult.expected_rows}
                        </div>
                      </div>
                      <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', padding: '6px 10px', borderRadius: '4px', textAlign: 'center' }}>
                        <div className="mono-label" style={{ fontSize: '9.5px' }}>ACTUAL ROWS</div>
                        <div className="mono" style={{ fontSize: '15px', color: validationResult.passed ? 'var(--ok)' : 'var(--bad)', marginTop: '2px' }}>
                          {validationResult.actual_rows}
                        </div>
                      </div>
                      <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', padding: '6px 10px', borderRadius: '4px', textAlign: 'center' }}>
                        <div className="mono-label" style={{ fontSize: '9.5px' }}>ROW DRIFT</div>
                        <div className="mono" style={{ fontSize: '15px', color: (validationResult.total_missing + validationResult.total_extra) === 0 ? 'var(--ok)' : 'var(--bad)', marginTop: '2px' }}>
                          {(validationResult.total_missing + validationResult.total_extra) === 0 ? '0 (MATCH)' : `-${validationResult.total_missing} / +${validationResult.total_extra}`}
                        </div>
                      </div>
                    </div>

                    {validationResult.passed ? (
                      <div style={{ 
                        background: 'rgba(107, 210, 154, 0.08)', 
                        border: '1px solid rgba(107, 210, 154, 0.25)', 
                        borderRadius: '4px', 
                        padding: '10px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px'
                      }}>
                        <div style={{ color: 'var(--ok)', fontSize: '16px' }}>✓</div>
                        <div style={{ fontSize: '12px', color: 'var(--fg)' }}>
                          <strong>{validationResult.is_custom ? 'Sandbox Execution Verified:' : 'Contract Satisfied:'}</strong> {validationResult.message || `All ${validationResult.expected_rows} rows match reference baseline with zero semantic drift.`}
                        </div>
                      </div>
                    ) : (
                      <div>
                        {validationResult.missing_rows_sample?.length > 0 && (
                          <div style={{ marginBottom: '6px' }}>
                            <div className="mono" style={{ fontSize: '10.5px', color: 'var(--bad)', marginBottom: '3px' }}>
                              Missing Rows Sample ({validationResult.total_missing} total):
                            </div>
                            <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '4px', padding: '6px 8px', fontSize: '10.5px', fontFamily: 'var(--font-mono)', maxHeight: '70px', overflowY: 'auto' }}>
                              {validationResult.missing_rows_sample.map((r, i) => (
                                <div key={i} style={{ color: 'var(--bad)' }}>- {JSON.stringify(r)}</div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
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
                    Click [▶ Run Modernization] to run the static AST hazard analyzer.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {riskFlags.map((flag, idx) => (
                      <div key={idx} style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '4px', padding: '8px 10px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <span className="mono" style={{ fontWeight: 600, fontSize: '11.5px', color: 'var(--fg)' }}>
                            {flag.title}
                          </span>
                          <span className={`chip chip-${flag.severity === 'CRITICAL' ? 'bad' : flag.severity === 'HIGH' ? 'warn' : 'info'}`} style={{ fontSize: '9.5px' }}>
                            {flag.severity}
                          </span>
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
                {dossier ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    
                    {/* Header with Classification badge & Drift count */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span className="chip chip-bad" style={{ fontSize: '10px', fontWeight: 600 }}>
                          {dossier.classification || 'SEMANTIC_DISCREPANCY'}
                        </span>
                        <span className="mono" style={{ fontSize: '11px', color: 'var(--fg-muted)' }}>
                          Attempt {dossier.attempt_count || attemptCount} of 3
                        </span>
                      </div>
                      {(dossier.total_missing !== undefined || dossier.total_extra !== undefined) && (
                        <span className="mono" style={{ fontSize: '10.5px', color: 'var(--warn)' }}>
                          Drift: {dossier.total_missing || 0} missing / {dossier.total_extra || 0} extra rows
                        </span>
                      )}
                    </div>

                    {/* Diagnosis & Hypothesis Card */}
                    <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '6px', padding: '10px 12px' }}>
                      <div className="mono-label" style={{ fontSize: '9.5px', color: 'var(--warn)', marginBottom: '4px' }}>
                        FORENSIC ROOT CAUSE ANALYSIS
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--fg)', lineHeight: 1.45, fontWeight: 500, marginBottom: '6px' }}>
                        {dossier.agent_best_guess || dossier.last_error}
                      </div>
                      {dossier.technical_details && (
                        <div style={{ fontSize: '11px', color: 'var(--fg-soft)', lineHeight: 1.4, marginTop: '4px', borderTop: '1px solid var(--hairline)', paddingTop: '6px' }}>
                          <strong>Technical Mechanism:</strong> {dossier.technical_details}
                        </div>
                      )}
                      {dossier.suspect_clause && (
                        <div style={{ marginTop: '8px' }}>
                          <div className="mono-label" style={{ fontSize: '9px', color: 'var(--fg-muted)', marginBottom: '3px' }}>
                            SUSPECT CLAUSE IDENTIFIED:
                          </div>
                          <div className="mono" style={{ 
                            background: 'rgba(255, 107, 107, 0.08)', 
                            border: '1px solid rgba(255, 107, 107, 0.25)', 
                            color: 'var(--bad)', 
                            borderRadius: '4px', 
                            padding: '6px 8px', 
                            fontSize: '11px' 
                          }}>
                            {dossier.suspect_clause}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Suggested Quick Hints (clickable pills) */}
                    {dossier.suggested_hints && dossier.suggested_hints.length > 0 && (
                      <div>
                        <div className="mono-label" style={{ fontSize: '9.5px', color: 'var(--accent-2)', marginBottom: '6px' }}>
                          RECOMMENDED RESOLUTION GUIDANCE (CLICK TO AUTO-FILL):
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {dossier.suggested_hints.map((hint, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setHumanHint(hint)}
                              disabled={isRunning}
                              style={{
                                textAlign: 'left',
                                background: humanHint === hint ? 'rgba(77, 171, 247, 0.15)' : 'var(--bg-2)',
                                border: `1px solid ${humanHint === hint ? 'var(--accent)' : 'var(--hairline)'}`,
                                borderRadius: '4px',
                                padding: '6px 10px',
                                cursor: 'pointer',
                                fontSize: '11px',
                                color: humanHint === hint ? 'var(--fg)' : 'var(--fg-soft)',
                                transition: 'all 0.15s ease',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between'
                              }}
                            >
                              <span>💡 {hint}</span>
                              <span className="mono" style={{ fontSize: '10px', color: 'var(--accent-2)' }}>Use Hint ↵</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Missing Rows Peek */}
                    {dossier.missing_rows_sample && dossier.missing_rows_sample.length > 0 && (
                      <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '4px', padding: '6px 10px' }}>
                        <div className="mono-label" style={{ fontSize: '9px', color: 'var(--bad)', marginBottom: '3px' }}>
                          SAMPLE ROWS DISCARDED BY REWRITE:
                        </div>
                        <div className="mono" style={{ fontSize: '10px', color: 'var(--bad)', maxHeight: '55px', overflowY: 'auto' }}>
                          {dossier.missing_rows_sample.map((r, i) => (
                            <div key={i}>- {JSON.stringify(r)}</div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Interactive Human Guidance Input */}
                    <div>
                      <div className="mono-label" style={{ fontSize: '9.5px', color: 'var(--fg-muted)', marginBottom: '4px' }}>
                        PROVIDE GUIDANCE TO AGENT (FREE-FORM OR GENERIC INPUT ACCEPTED):
                      </div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <input 
                          type="text"
                          value={humanHint}
                          onChange={(e) => setHumanHint(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && humanHint.trim() && !isRunning) {
                              runHumanGuidedRetry()
                            }
                          }}
                          placeholder="e.g. 'fix outer join', 'keep 0 count users', 'include jun 30', or click a hint above..."
                          disabled={isRunning}
                          style={{
                            flex: 1,
                            background: 'var(--bg-2)',
                            color: 'var(--fg)',
                            border: '1px solid var(--hairline-2)',
                            borderRadius: '4px',
                            padding: '8px 10px',
                            fontFamily: 'var(--font-sans)',
                            fontSize: '11.5px',
                            outline: 'none',
                          }}
                        />
                        <button 
                          onClick={runHumanGuidedRetry}
                          disabled={isRunning || !humanHint.trim()}
                          className="btn-primary"
                          style={{ padding: '8px 14px', fontSize: '11.5px', whiteSpace: 'nowrap' }}
                        >
                          {isRunning ? 'Retrying...' : 'Submit Guidance →'}
                        </button>
                      </div>
                    </div>

                  </div>
                ) : decision?.passed ? (
                  <div style={{ textAlign: 'center', color: 'var(--ok)', fontSize: '12px', paddingTop: '35px' }}>
                    ✓ No human review needed. Query verified with 100% deterministic accuracy.
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', color: 'var(--fg-muted)', fontSize: '11.5px', paddingTop: '40px' }}>
                    If automated loop encounters ambiguity or exhausts attempts, the forensic dossier and hint retry box will appear here.
                  </div>
                )}
              </div>
            )}

          </div>
        </div>

      </div>

    </div>
  )
}
