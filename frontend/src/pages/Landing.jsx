import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import useScrollReveal from '../hooks/useScrollReveal'
import HeroProductDemo from '../components/HeroProductDemo'

const CHAPTERS = [
  { id: 'overview', label: 'Overview' },
  { id: 'problem', label: 'Problem' },
  { id: 'solution', label: 'Solution' },
  { id: 'features', label: 'Features' },
  { id: 'why-us', label: 'Why Us' },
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
      {/* ── Sticky Right-Side Scroll Navigator ─────────────────────── */}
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

      {/* ── 1. Split Hero ─────────────────────────────────────────── */}
      <section id="overview" className="landing-split-hero">
        <div className="landing-split-hero-left">
          <div className="landing-split-hero-copy">
            <h1 className="landing-split-headline">
              Your agent for legacy SQL to verified execution.
            </h1>
            <p className="landing-split-lede">
              Parity modernizes Oracle SQL for PostgreSQL, catches silent semantic drift, and proves
              mathematical correctness through dual-database sandbox execution and compiler AST verification.
            </p>
            <div className="landing-split-hero-actions">
              <Link to="/workbench" className="btn-primary landing-split-cta">
                Launch workbench &rarr;
              </Link>
              <a href="#problem" className="landing-split-link">
                Understand the problem &darr;
              </a>
            </div>
          </div>
        </div>
        <div className="landing-split-hero-right">
          <HeroProductDemo />
        </div>
      </section>

      {/* ── 2. The Problem: Silent Semantic Drift ─────────────────── */}
      <RevealSection id="problem">
        <div className="wrap landing-modes-section">
          <header className="landing-modes-header">
            <p className="mono-label">The Problem</p>
            <h2 className="landing-modes-title">
              Your SQL parses cleanly. But 15% of your records silently vanished.
            </h2>
            <p className="landing-modes-lede">
              Translation tools stop at syntax. If the query runs without throwing a PostgreSQL error,
              they declare victory. In enterprise databases, dialect differences turn outer joins inward,
              truncate dates, and alter null categories without a single warning.
            </p>
          </header>

          <div className="landing-modes-grid">
            <article className="landing-mode-card">
              <div className="landing-mode-title">01 &middot; Silent Row Drops</div>
              <h3 className="landing-mode-head">Outer join (+) turns inward</h3>
              <p className="landing-mode-body">
                Oracle&apos;s legacy <span className="mono">(+)</span> operator in the <span className="mono">WHERE</span> clause
                rarely translates 1:1. Naive translators leave filter predicates in the <span className="mono">WHERE</span> clause
                instead of the <span className="mono">ON</span> condition, turning outer joins into inner joins and silently
                excluding zero-order customers and dormant accounts.
              </p>
              <p className="landing-mode-parity mono">
                Result: Executive audit cohort shrinks from 170 to 153 rows.
              </p>
            </article>

            <article className="landing-mode-card">
              <div className="landing-mode-title">02 &middot; Value &amp; Temporal Drift</div>
              <h3 className="landing-mode-head">Null strings and midnight boundaries</h3>
              <p className="landing-mode-body">
                Oracle equates empty strings <span className="mono">&apos;&apos;</span> with <span className="mono">NULL</span>,
                while PostgreSQL treats them as distinct. Oracle <span className="mono">TRUNC(date)</span> snaps to midnight,
                altering month boundary intervals. Queries run fine, but financial totals shift.
              </p>
              <p className="landing-mode-parity mono">
                Result: Unassigned region groupings and revenue sums diverge.
              </p>
            </article>

            <article className="landing-mode-card">
              <div className="landing-mode-title">03 &middot; The GenAI Illusion</div>
              <h3 className="landing-mode-head">Confidence without execution</h3>
              <p className="landing-mode-body">
                General-purpose LLMs rewrite queries with convincing explanations and high confidence.
                Yet they have no database execution sandbox, cannot compare result multisets, and cannot
                verify whether mathematical output matches the Oracle source.
              </p>
              <p className="landing-mode-parity mono">
                Result: Hallucinated correctness deployed into production.
              </p>
            </article>
          </div>
        </div>
      </RevealSection>

      {/* ── 3. The Solution: Parity Closed-Loop Engine ────────────── */}
      <RevealSection id="solution">
        <div className="wrap">
          <div className="landing-proof">
            <div>
              <p className="mono-label" style={{ marginBottom: '12px' }}>
                The Solution
              </p>
              <h2 className="landing-proof-headline">
                Closed-Loop Agentic Modernization with Sandbox Execution Proof
              </h2>
              <p className="landing-proof-lede">
                Parity replaces unverified one-shot translation with a structured LangGraph loop:
                <strong> Plan &rarr; Act &rarr; Measure &rarr; Diagnose &rarr; Heal &rarr; Certify</strong>.
                No query is declared modern until both queries execute against the same data and yield identical multisets.
              </p>
              <ol className="landing-steps">
                <li>
                  <span className="step-num">01</span>
                  <span><strong>Preflight Risk Scan:</strong> SQLGlot AST engine flags outer join (+), NVL, and date boundaries before LLM generation.</span>
                </li>
                <li>
                  <span className="step-num">02</span>
                  <span><strong>Candidate Synthesis:</strong> Generates PostgreSQL 16 candidates using domain join relocation and type-cast rules.</span>
                </li>
                <li>
                  <span className="step-num">03</span>
                  <span><strong>Human Review Authorization:</strong> DBAs review proposed SQL, dialect notes, and AST hazard flags before sandbox execution.</span>
                </li>
                <li>
                  <span className="step-num">04</span>
                  <span><strong>Sandbox Dual-DB Execution:</strong> Runs legacy vs target queries simultaneously in DuckDB (2,467 enterprise records) to measure row drift.</span>
                </li>
                <li>
                  <span className="step-num">05</span>
                  <span><strong>Self-Healing &amp; HITL Escalation:</strong> Diagnoses root causes on drift; applies automated retry or provides 1-click action cards.</span>
                </li>
              </ol>
            </div>

            <div className="landing-diff" aria-label="Example result comparison">
              <p className="mono-label" style={{ marginBottom: '16px' }}>
                Deterministic Proof &middot; Inactive Customer Audit
              </p>
              <div className="landing-diff-row">
                <span>Oracle 19c Ground Truth</span>
                <span>170 rows</span>
              </div>
              <div className="landing-diff-row">
                <span>Naive LLM / Transpiler</span>
                <span style={{ textDecoration: 'line-through', color: 'var(--bad)' }}>
                  153 rows (-17 dropped)
                </span>
              </div>
              <div className="landing-diff-row" style={{ borderTop: '1px solid var(--hairline-2)', paddingTop: '10px' }}>
                <span style={{ fontWeight: 600, color: 'var(--fg)' }}>Parity Engine Candidate</span>
                <span style={{ fontWeight: 600, color: 'var(--ok)' }}>170 / 170 matched (0 drift)</span>
              </div>
              <p
                className="mono"
                style={{ fontSize: '11px', color: 'var(--fg-muted)', marginTop: '20px', lineHeight: 1.5 }}
              >
                (+) outer join predicate relocated into LEFT JOIN ... ON condition. Complete inactive customer population preserved.
              </p>
            </div>
          </div>
        </div>
      </RevealSection>

      {/* ── 4. The Features ───────────────────────────────────────── */}
      <RevealSection id="features">
        <div className="wrap landing-modes-section" style={{ paddingTop: '10px' }}>
          <header className="landing-modes-header">
            <p className="mono-label">Features</p>
            <h2 className="landing-modes-title">
              Engineered for Enterprise DBAs &amp; Data Architects
            </h2>
            <p className="landing-modes-lede">
              Built for certified enterprise migrations, not unverified text completion. Every component guarantees mathematical correctness and governance.
            </p>
          </header>

          <ul className="landing-features-grid">
            <li className="landing-feature">
              <span className="landing-feature-name">Dedicated AST Semantic Diff Studio</span>
              <p className="landing-feature-desc">
                Compiler-level Abstract Syntax Tree normalization powered by SQLGlot. Inspect clause relocations, dialect updates, node insertions, and outer join preservation in a dedicated dual-tree explorer.
              </p>
            </li>

            <li className="landing-feature">
              <span className="landing-feature-name">Deterministic Dual-DB Sandbox &amp; Cell Diff</span>
              <p className="landing-feature-desc">
                Dual-database execution comparing Oracle SQL and PostgreSQL queries against 2,467 retail records in an isolated DuckDB sandbox, calculating cell-level deltas and column-level match rates.
              </p>
            </li>

            <li className="landing-feature">
              <span className="landing-feature-name">YAML Proof Contracts &amp; Invariant Guardrails</span>
              <p className="landing-feature-desc">
                Machine-enforced business contracts (row thresholds, distinct key constraints, financial sum invariants) that catch subtle date and grouping drift at measure time.
              </p>
            </li>

            <li className="landing-feature">
              <span className="landing-feature-name">Human Review Dossier &amp; 1-Click Action Cards</span>
              <p className="landing-feature-desc">
                When automated self-healing stalls on ambiguous legacy logic, Parity generates a structured diagnostic dossier with cell deltas, root-cause diagnosis, and 1-click policy steering cards.
              </p>
            </li>

            <li className="landing-feature">
              <span className="landing-feature-name">1-Click Comprehensive Parity Audit Report</span>
              <p className="landing-feature-desc">
                Export signed Markdown parity reports complete with compiler AST proofs, multiset execution diffs, and risk mitigations for enterprise audit compliance.
              </p>
            </li>
          </ul>
        </div>
      </RevealSection>

      {/* ── 5. What Makes Us Unique (Comparison Matrix) ──────────── */}
      <RevealSection id="why-us">
        <div className="wrap landing-modes-section" style={{ paddingTop: '10px' }}>
          <header className="landing-modes-header">
            <p className="mono-label">What Makes Us Unique</p>
            <h2 className="landing-modes-title">
              Why Parity Outperforms Naive LLMs and Legacy Transpilers
            </h2>
            <p className="landing-modes-lede">
              Traditional transpilers stop at syntax. LLMs guess without execution. Parity combines compiler rigor with agentic closed-loop execution proof.
            </p>
          </header>

          <div style={{
            background: 'var(--surface)',
            border: '1px solid var(--hairline)',
            borderRadius: '8px',
            overflowX: 'auto',
            padding: '16px'
          }}>
            <table style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '12.5px',
              lineHeight: 1.5,
              textAlign: 'left'
            }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--hairline-2)' }}>
                  <th style={{ padding: '10px 12px', color: 'var(--fg-muted)', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase' }}>Capability</th>
                  <th style={{ padding: '10px 12px', color: 'var(--fg-muted)', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase' }}>Naive GenAI (ChatGPT / Copilot)</th>
                  <th style={{ padding: '10px 12px', color: 'var(--fg-muted)', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase' }}>Legacy Transpilers (AWS SCT / Ora2Pg)</th>
                  <th style={{ padding: '10px 12px', color: 'var(--ok)', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', background: 'rgba(16, 185, 129, 0.08)', borderRadius: '4px 4px 0 0' }}>Parity Engine</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: '1px solid var(--hairline)' }}>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--fg)' }}>Verification Basis</td>
                  <td style={{ padding: '12px', color: 'var(--fg-soft)' }}>Model confidence score (hallucinates)</td>
                  <td style={{ padding: '12px', color: 'var(--fg-soft)' }}>Syntax parsing only (0 execution)</td>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--fg)', background: 'rgba(16, 185, 129, 0.04)' }}>Deterministic sandbox execution proof</td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--hairline)' }}>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--fg)' }}>AST Semantic Diff</td>
                  <td style={{ padding: '12px', color: 'var(--fg-soft)' }}>None (unstructured text block)</td>
                  <td style={{ padding: '12px', color: 'var(--fg-soft)' }}>None</td>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--fg)', background: 'rgba(16, 185, 129, 0.04)' }}>Compiler dual-tree studio with clause lineage</td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--hairline)' }}>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--fg)' }}>Data Drift Detection</td>
                  <td style={{ padding: '12px', color: 'var(--fg-soft)' }}>0% (cannot execute queries)</td>
                  <td style={{ padding: '12px', color: 'var(--fg-soft)' }}>0% (requires external manual testing)</td>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--fg)', background: 'rgba(16, 185, 129, 0.04)' }}>Multiset equality + cell-level delta analysis</td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--hairline)' }}>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--fg)' }}>Human-in-the-Loop</td>
                  <td style={{ padding: '12px', color: 'var(--fg-soft)' }}>Ad-hoc chat prompt trial &amp; error</td>
                  <td style={{ padding: '12px', color: 'var(--fg-soft)' }}>Manual DBA query rewriting</td>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--fg)', background: 'rgba(16, 185, 129, 0.04)' }}>Diagnostic Dossier with 1-click policy action cards</td>
                </tr>
                <tr>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--fg)' }}>Audit Governance</td>
                  <td style={{ padding: '12px', color: 'var(--fg-soft)' }}>No verification audit trail</td>
                  <td style={{ padding: '12px', color: 'var(--fg-soft)' }}>Static schema rule logs</td>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--fg)', background: 'rgba(16, 185, 129, 0.04)', borderRadius: '0 0 4px 4px' }}>Signed Markdown parity audit reports</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </RevealSection>

      {/* ── 6. Start / CTA ────────────────────────────────────────── */}
      <RevealSection id="start" className="landing-cta">
        <div className="wrap">
          <h2>Prove Parity on Your Oracle-Shaped SQL Today.</h2>
          <p className="landing-cta-lede">
            Experience the agentic modernization engine built for enterprise database architects. Run our preloaded production audit cases or test your own custom queries.
          </p>
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link to="/workbench" className="btn-primary" style={{ padding: '12px 28px', fontSize: '14px' }}>
              Launch workbench &rarr;
            </Link>
            <Link to="/ast-diff" className="btn" style={{
              padding: '12px 24px',
              fontSize: '14px',
              background: 'var(--surface)',
              border: '1px solid var(--hairline-2)',
              borderRadius: '6px',
              color: 'var(--fg)',
              textDecoration: 'none'
            }}>
              Open AST Diff Studio &rarr;
            </Link>
          </div>
          <p style={{ marginTop: '20px' }}>
            <Link
              to="/contracts"
              style={{ fontSize: '13px', color: 'var(--fg-soft)', textDecoration: 'underline', textUnderlineOffset: '3px' }}
            >
              Inspect proof contracts &amp; custom rules &rarr;
            </Link>
          </p>
        </div>
      </RevealSection>

      <footer className="landing-footer wrap">
        <span>Parity &mdash; legacy SQL to verified execution</span>
        <span className="mono">LangGraph &middot; DuckDB sandbox &middot; SQLGlot AST</span>
      </footer>
    </div>
  )
}
