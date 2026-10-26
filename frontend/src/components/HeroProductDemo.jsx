import React, { useEffect, useState } from 'react'

const FADE_OUT_MS = 110
const FADE_IN_MS = 160

const PHASES = [
  {
    id: 'scan',
    label: 'Scan',
    title: 'Oracle trap found',
    body: 'Outer join (+) and date filter on optional table—common silent row-loss pattern.',
    metric: '2 migration risks',
    detail: 'ORACLE_OUTER_JOIN (+) · TO_DATE boundary',
    dwellMs: 2000,
  },
  {
    id: 'translate',
    label: 'Translate',
    title: 'PostgreSQL candidate',
    body: 'ANSI LEFT JOIN with predicates moved into ON—ready to run in sandbox.',
    metric: 'Candidate v2',
    detail: 'LEFT JOIN orders o ON … AND o.order_tms >= …',
    dwellMs: 1900,
  },
  {
    id: 'measure',
    label: 'Compare',
    title: 'Running both queries',
    body: 'Same retail schema in DuckDB—legacy Oracle-shaped SQL vs target Postgres.',
    metric: 'Multiset diff',
    detail: 'Legacy 170 rows · Target computing…',
    dwellMs: 2100,
  },
  {
    id: 'diff',
    label: 'Drift',
    title: 'Row set mismatch',
    body: 'First attempt dropped 17 inactive accounts—WHERE clause turned outer join inward.',
    metric: '17 missing rows',
    detail: 'Retry with join fix guided by diff evidence',
    dwellMs: 2300,
  },
  {
    id: 'pass',
    label: 'Parity',
    title: 'Sets match',
    body: 'Independent execution proof—no model confidence score.',
    metric: '170 / 170',
    detail: 'Ready for approval or next case',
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
            className={`hero-demo-pill mono ${phase.id === 'pass' ? 'hero-demo-pill-ok' : ''} ${phase.id === 'diff' ? 'hero-demo-pill-warn' : ''}`}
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
        {phase.id === 'measure' && (
          <div className="hero-demo-bars" aria-hidden="true">
            <span className="hero-demo-bar" style={{ animationDelay: '0s' }} />
            <span className="hero-demo-bar" style={{ animationDelay: '0.08s' }} />
            <span className="hero-demo-bar" style={{ animationDelay: '0.16s' }} />
          </div>
        )}
        {phase.id === 'diff' && (
          <div className="hero-demo-chart hero-demo-chart-animate" aria-hidden="true">
            <div className="hero-demo-chart-row">
              <span>Legacy</span>
              <span className="mono">170</span>
            </div>
            <div className="hero-demo-chart-row hero-demo-chart-warn">
              <span>Target</span>
              <span className="mono hero-demo-count-drop">153</span>
            </div>
          </div>
        )}
        {phase.id === 'pass' && (
          <div className="hero-demo-chart hero-demo-chart-animate hero-demo-chart-ok" aria-hidden="true">
            <div className="hero-demo-chart-row">
              <span>Legacy</span>
              <span className="mono">170</span>
            </div>
            <div className="hero-demo-chart-row">
              <span>Target</span>
              <span className="mono">170</span>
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
        Live workbench loop · scan → translate → approve → prove
      </div>
    </div>
  )
}
