import React, { useEffect, useState } from 'react'

const FADE_OUT_MS = 110

const PHASES = [
  {
    id: 'scan',
    label: '01 · Scan Risks',
    title: 'Oracle Trap Detected',
    body: 'Identified (+) outer join and TO_DATE boundary on optional tables—high risk of silent record loss.',
    metric: '2 dialect risks',
    detail: 'ORACLE_OUTER_JOIN (+) · TO_DATE boundary',
    dwellMs: 2200,
  },
  {
    id: 'translate',
    label: '02 · Synthesize',
    title: 'PostgreSQL Candidate v2',
    body: 'ANSI LEFT JOIN synthesized with filter predicates relocated into ON clause to protect dormant accounts.',
    metric: 'SQLGlot + LLM',
    detail: 'LEFT JOIN orders o ON … AND o.ordered_at >= …',
    dwellMs: 2200,
  },
  {
    id: 'review',
    label: '03 · Human Gate',
    title: 'Human Review & Approval',
    body: 'Reviewer inspects proposed syntax, DBA notes, and preflight rules before sandbox test execution.',
    metric: 'Awaiting Gate',
    detail: 'Zero code touches DuckDB without reviewer sign-off',
    dwellMs: 2200,
  },
  {
    id: 'measure',
    label: '04 · Dual-DB Sandbox',
    title: 'Running Dual-DB Proof',
    body: 'Simultaneously executing Oracle SQL vs candidate PostgreSQL against 2,467 retail records in DuckDB.',
    metric: 'Multiset Diff',
    detail: 'Evaluating multiset equality & cell-level delta…',
    dwellMs: 2200,
  },
  {
    id: 'ast',
    label: '05 · AST Diff Studio',
    title: 'Compiler AST Lineage Verified',
    body: 'GumTree AST semantic diff proves predicates were relocated into JOIN clauses without pruning.',
    metric: '46 AST Edits',
    detail: '1 Move · 2 Dialect Updates · 100% Deterministic Parity',
    dwellMs: 2400,
  },
  {
    id: 'pass',
    label: '06 · Certified',
    title: 'Sets Match · Parity Certified',
    body: '170 / 170 rows match with zero semantic drift. Markdown & PDF Parity Report exported for audit.',
    metric: '170 / 170 Match',
    detail: 'Deterministic proof verified · Audit ready',
    dwellMs: 2600,
  },
]

export default function HeroProductDemo() {
  const [index, setIndex] = useState(0)
  const [fade, setFade] = useState(true)
  const [tick, setTick] = useState(0)

  const phase = PHASES[index]
  const dwellSec = `${(phase.dwellMs ?? 2000) / 1000}s`

  useEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) return

    let fadeTimeout
    const advanceTimeout = window.setTimeout(() => {
      setFade(false)
      fadeTimeout = window.setTimeout(() => {
        setIndex((i) => (i + 1) % PHASES.length)
        setFade(true)
        setTick((t) => t + 1)
      }, FADE_OUT_MS)
    }, phase.dwellMs)

    return () => {
      window.clearTimeout(advanceTimeout)
      window.clearTimeout(fadeTimeout)
    }
  }, [index, phase.dwellMs])

  const goToPhase = (i) => {
    if (i === index) return
    setFade(false)
    window.setTimeout(() => {
      setIndex(i)
      setFade(true)
      setTick((t) => t + 1)
    }, FADE_OUT_MS)
  }

  return (
    <div className="hero-demo">
      <div className="hero-demo-bg" aria-hidden="true" />
      <div
        key={`${phase.id}-${tick}`}
        className={`hero-demo-card ${fade ? 'is-visible' : 'is-fading'}`}
        style={{ '--hero-dwell': dwellSec }}
      >
        <div
          className="hero-demo-progress"
          aria-hidden="true"
          key={`progress-${phase.id}-${tick}`}
        />
        <div className="hero-demo-card-head hero-demo-stagger">
          <span className="mono-label hero-demo-phase-label" style={{ color: 'var(--fg-muted)', marginBottom: 0 }}>
            {phase.label}
          </span>
          <span
            className={`hero-demo-pill mono ${phase.id === 'pass' || phase.id === 'ast' ? 'hero-demo-pill-ok' : ''} ${phase.id === 'scan' || phase.id === 'review' ? 'hero-demo-pill-warn' : ''}`}
          >
            {phase.metric}
          </span>
        </div>
        <h3 className="hero-demo-title hero-demo-stagger">{phase.title}</h3>
        <p className="hero-demo-body hero-demo-stagger">{phase.body}</p>

        {phase.id === 'scan' && (
          <div className="hero-demo-scan-line" aria-hidden="true">
            <span className="hero-demo-scan-beam" />
          </div>
        )}

        {phase.id === 'translate' && (
          <div style={{
            background: 'var(--bg-2)',
            border: '1px solid var(--hairline)',
            borderRadius: '4px',
            padding: '8px 10px',
            fontFamily: 'var(--font-mono)',
            fontSize: '11px',
            color: 'var(--fg)',
            lineHeight: 1.4,
            marginTop: '8px'
          }}>
            <span style={{ color: 'var(--accent)' }}>LEFT JOIN</span> orders o <br />
            <span style={{ color: 'var(--fg-muted)' }}>ON c.customer_id = o.customer_id</span>
          </div>
        )}

        {phase.id === 'review' && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'rgba(245, 158, 11, 0.08)',
            border: '1px solid rgba(245, 158, 11, 0.25)',
            borderRadius: '6px',
            padding: '8px 12px',
            marginTop: '8px'
          }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: '#f59e0b' }}>
              Human Approval Required
            </span>
            <span style={{
              fontSize: '10px',
              padding: '2px 8px',
              borderRadius: '4px',
              background: '#f59e0b',
              color: '#000',
              fontWeight: 700
            }}>
              1-Click Authorize
            </span>
          </div>
        )}

        {phase.id === 'measure' && (
          <div className="hero-demo-bars" aria-hidden="true">
            <span className="hero-demo-bar" style={{ animationDelay: '0s' }} />
            <span className="hero-demo-bar" style={{ animationDelay: '0.08s' }} />
            <span className="hero-demo-bar" style={{ animationDelay: '0.16s' }} />
          </div>
        )}

        {phase.id === 'ast' && (
          <div style={{
            display: 'flex',
            gap: '6px',
            flexWrap: 'wrap',
            marginTop: '8px'
          }}>
            <span style={{ fontSize: '10px', padding: '3px 8px', borderRadius: '4px', background: 'rgba(59, 130, 246, 0.12)', color: '#3b82f6', border: '1px solid rgba(59, 130, 246, 0.3)', fontWeight: 600 }}>
              1 Move
            </span>
            <span style={{ fontSize: '10px', padding: '3px 8px', borderRadius: '4px', background: 'rgba(245, 158, 11, 0.12)', color: '#f59e0b', border: '1px solid rgba(245, 158, 11, 0.3)', fontWeight: 600 }}>
              2 Dialect Updates
            </span>
            <span style={{ fontSize: '10px', padding: '3px 8px', borderRadius: '4px', background: 'rgba(16, 185, 129, 0.12)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)', fontWeight: 600 }}>
              Outer Join Preserved
            </span>
          </div>
        )}

        {phase.id === 'pass' && (
          <div className="hero-demo-chart hero-demo-chart-animate hero-demo-chart-ok" aria-hidden="true">
            <div className="hero-demo-chart-row">
              <span>Legacy (Oracle 19c)</span>
              <span className="mono">170 rows</span>
            </div>
            <div className="hero-demo-chart-row">
              <span>Target (Postgres 16)</span>
              <span className="mono">170 rows (100% Match)</span>
            </div>
          </div>
        )}

        <p className="hero-demo-foot mono hero-demo-stagger">{phase.detail}</p>
      </div>

      <div className="hero-demo-dots" role="tablist" aria-label="Demo steps">
        {PHASES.map((p, i) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={i === index}
            aria-label={p.label}
            className={i === index ? 'is-active' : ''}
            onClick={() => goToPhase(i)}
          />
        ))}
      </div>

      <div className="hero-demo-secondary mono">
        <span className="hero-demo-secondary-dot" aria-hidden="true" />
        Live Agentic Loop · Scan → Synthesize → Approve → Sandbox Proof → AST Diff → Certify
      </div>
    </div>
  )
}
