import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import useScrollReveal from '../hooks/useScrollReveal'
import HeroProductDemo from '../components/HeroProductDemo'

const CHAPTERS = [
  { id: 'overview', label: 'Overview' },
  { id: 'modes', label: 'Drift' },
  { id: 'parity', label: 'Proof' },
  { id: 'start', label: 'Start' },
]

function RevealSection({ id, className = '', children }) {
  const ref = useScrollReveal()
  return (
    <section id={id} ref={ref} className={`landing-section landing-reveal ${className}`.trim()}>
      {children}
    </section>
  )
}

export default function Landing() {
  const [activeChapter, setActiveChapter] = useState('overview')
  const [pastHero, setPastHero] = useState(false)

  useEffect(() => {
    const onScroll = () => setPastHero(window.scrollY > window.innerHeight * 0.45)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const ids = CHAPTERS.map((c) => c.id)
    const elements = ids.map((id) => document.getElementById(id)).filter(Boolean)
    if (elements.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)
        if (visible[0]?.target?.id) {
          setActiveChapter(visible[0].target.id)
        }
      },
      { rootMargin: '-20% 0px -55% 0px', threshold: [0, 0.25, 0.5] }
    )

    elements.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [])

  return (
    <div className="landing-page">
      <nav
        className={`landing-chapter-nav ${pastHero ? 'is-past-hero' : ''}`}
        aria-label="Page sections"
      >
        {CHAPTERS.map(({ id, label }) => (
          <a
            key={id}
            href={`#${id}`}
            className={activeChapter === id ? 'is-active' : ''}
          >
            <span className="dot" aria-hidden="true" />
            {label}
          </a>
        ))}
      </nav>

      {/* ── Split hero (Rulebase-style) ───────────────────────────── */}
      <section id="overview" className="landing-split-hero">
        <div className="landing-split-hero-left">
          <div className="landing-split-hero-copy">
            <h1 className="landing-split-headline">
              Your agent for legacy SQL to verified execution.
            </h1>
            <p className="landing-split-lede">
              Parity modernizes Oracle SQL for PostgreSQL, detects semantic differences, and proves
              correctness through independent execution and deterministic result comparison.
            </p>
            <div className="landing-split-hero-actions">
              <Link to="/workbench" className="btn-primary landing-split-cta">
                Launch workbench →
              </Link>
              <a href="#parity" className="landing-split-link">
                See how proof works ↓
              </a>
            </div>
          </div>
        </div>
        <div className="landing-split-hero-right">
          <HeroProductDemo />
        </div>
      </section>

      {/* ── Semantic drift + features ───────────────────────────────── */}
      <RevealSection id="modes">
        <div className="wrap landing-modes-section">
          <header className="landing-modes-header">
            <p className="mono-label">Semantic drift</p>
            <h2 className="landing-modes-title">
              Where Oracle meaning gets lost—and what Parity verifies
            </h2>
            <p className="landing-modes-lede">
              Translation tools stop at syntax. Parity scans these patterns, runs both queries on the
              same sandbox data, and compares results deterministically.
            </p>
          </header>
          <div className="landing-modes-grid">
            <article className="landing-mode-card">
              <div className="landing-mode-title">01 · Silent</div>
              <h3 className="landing-mode-head">The query runs. The answer changes.</h3>
              <p className="landing-mode-body">
                Outer join <span className="mono">(+)</span>, NULL vs empty string, and midnight date
                boundaries rarely port literally. PostgreSQL executes the SQL; row sets shrink or shift
                without an error.
              </p>
            </article>
            <article className="landing-mode-card">
              <div className="landing-mode-title">02 · Rushed</div>
              <h3 className="landing-mode-head">Cutover rehearses uptime, not parity.</h3>
              <p className="landing-mode-body">
                Teams validate failover and runtime. Fewer prove that critical reports still match
                Oracle on the same inputs before go-live.
              </p>
            </article>
            <article className="landing-mode-card">
              <div className="landing-mode-title">03 · Trapped</div>
              <h3 className="landing-mode-head">Infra moves. SQL semantics wait.</h3>
              <p className="landing-mode-body">
                Cloud and licensing shift first. Reporting SQL stays in the backlog until a quarter
                close or audit asks why totals moved.
              </p>
            </article>
          </div>
          <div className="landing-features">
            <header className="landing-features-header">
              <p className="mono-label">Features</p>
              <h3 className="landing-features-title">Built for verified migration, not one-shot translation</h3>
            </header>
            <ul className="landing-features-grid">
              <li className="landing-feature">
                <span className="landing-feature-name">Oracle dialect scan</span>
                <p className="landing-feature-desc">
                  Surfaces outer join <span className="mono">(+)</span>, NULL/empty-string, and date-boundary
                  risks before a Postgres candidate is generated.
                </p>
              </li>
              <li className="landing-feature">
                <span className="landing-feature-name">Approve, then execute</span>
                <p className="landing-feature-desc">
                  You review and edit translated SQL in the workbench; DuckDB proof runs only after you approve.
                </p>
              </li>
              <li className="landing-feature">
                <span className="landing-feature-name">Same-data execution</span>
                <p className="landing-feature-desc">
                  Legacy and target queries run against the same sandbox schema—deterministic comparison, not model confidence.
                </p>
              </li>
              <li className="landing-feature">
                <span className="landing-feature-name">Multiset diff</span>
                <p className="landing-feature-desc">
                  Missing and extra rows with samples attached; row-count-only checks are not enough for parity.
                </p>
              </li>
              <li className="landing-feature">
                <span className="landing-feature-name">Proof contracts (YAML)</span>
                <p className="landing-feature-desc">
                  Define rules on Contracts—triggered by Oracle SQL patterns, enforced at measure time (row mins, distinct counts, reference sums).
                </p>
              </li>
              <li className="landing-feature">
                <span className="landing-feature-name">Retry &amp; human review</span>
                <p className="landing-feature-desc">
                  Failed proof feeds evidence-backed retries; escalate with a review summary and diffs when automation stalls.
                </p>
              </li>
            </ul>
          </div>
        </div>
      </RevealSection>

      {/* ── Product: Parity loop ──────────────────────────────────── */}
      <RevealSection id="parity">
        <div className="wrap">
          <div className="landing-proof">
            <div>
              <p className="mono-label" style={{ marginBottom: '12px' }}>
                Proof
              </p>
              <h2 className="landing-proof-headline">
                Same sandbox. Both queries. Deterministic comparison.
              </h2>
              <p className="landing-proof-lede">
                Parity detects semantic differences through independent execution—not a confidence score
                from the model that rewrote the SQL.
              </p>
              <ol className="landing-steps">
                <li>
                  <span className="step-num">01</span>
                  <span>Scan legacy SQL for Oracle-specific traps.</span>
                </li>
                <li>
                  <span className="step-num">02</span>
                  <span>Generate PostgreSQL with schema mapping and proof contracts.</span>
                </li>
                <li>
                  <span className="step-num">03</span>
                  <span>Approve the candidate—you control what runs in DuckDB.</span>
                </li>
                <li>
                  <span className="step-num">04</span>
                  <span>Multiset diff and YAML rules; retry with evidence or human review.</span>
                </li>
              </ol>
            </div>
            <div className="landing-diff" aria-label="Example result comparison">
              <p className="mono-label" style={{ marginBottom: '16px' }}>
                Example — inactive customer audit
              </p>
              <div className="landing-diff-row">
                <span>Legacy (Oracle-shaped)</span>
                <span>170 rows</span>
              </div>
              <div className="landing-diff-row">
                <span>Target (first attempt)</span>
                <span style={{ textDecoration: 'line-through', color: 'var(--fg-muted)' }}>
                  153 rows
                </span>
              </div>
              <div className="landing-diff-row">
                <span>After join fix</span>
                <span>170 / 170 match</span>
              </div>
              <p
                className="mono"
                style={{ fontSize: '11px', color: 'var(--fg-muted)', marginTop: '20px', lineHeight: 1.5 }}
              >
                (+) outer join moved to ANSI — predicate belonged in ON, not WHERE.
              </p>
            </div>
          </div>
        </div>
      </RevealSection>

      {/* ── CTA ───────────────────────────────────────────────────── */}
      <RevealSection id="start" className="landing-cta">
        <div className="wrap">
          <h2>Run verified execution on Oracle-shaped SQL.</h2>
          <p className="landing-cta-lede">
            Your agent for legacy SQL to verified execution—start with Case 1 in the workbench.
          </p>
          <Link to="/workbench" className="btn-primary" style={{ padding: '12px 28px', fontSize: '14px' }}>
            Launch workbench →
          </Link>
          <p style={{ marginTop: '20px' }}>
            <Link
              to="/contracts"
              style={{ fontSize: '13px', color: 'var(--fg-soft)', textDecoration: 'underline', textUnderlineOffset: '3px' }}
            >
              Proof contracts &amp; custom rules
            </Link>
          </p>
        </div>
      </RevealSection>

      <footer className="landing-footer wrap">
        <span>Parity — legacy SQL to verified execution</span>
        <span className="mono">LangGraph · DuckDB sandbox</span>
      </footer>
    </div>
  )
}
