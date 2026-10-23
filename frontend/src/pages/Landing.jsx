import React from 'react'
import { Link } from 'react-router-dom'

export default function Landing() {
  return (
    <div style={{ position: 'relative', overflowX: 'hidden' }}>
      {/* ── 1. HERO ────────────────────────────────────────────────── */}
      <section style={{ 
        position: 'relative', 
        minHeight: 'calc(100vh - 56px)', 
        display: 'flex', 
        alignItems: 'center', 
        padding: '32px 0', 
        borderBottom: '1px solid var(--hairline)',
        boxSizing: 'border-box'
      }}>
        <div className="dotgrid"></div>
        <div className="wrap" style={{ position: 'relative', zIndex: 1, width: '100%' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 0.85fr', gap: '48px', alignItems: 'center' }}>
            
            {/* Left Column */}
            <div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
                <span className="chip chip-info">
                  <span className="chip-pip"></span>
                  LANGGRAPH SELF-HEALING ENGINE
                </span>
                <span className="mono-label">DUCKDB SANDBOX</span>
              </div>

              <h1 style={{ fontSize: 'clamp(1.75rem, 3.1vw, 2.45rem)', lineHeight: 1.2, marginBottom: '16px' }}>
                Modernize Oracle SQL into <em>verifiable PostgreSQL</em> without silent data drift.
              </h1>

              <p style={{ fontSize: '14px', lineHeight: 1.6, color: 'var(--fg-soft)', marginBottom: '24px', maxWidth: '480px' }}>
                Couples static AST trap analysis with deterministic multiset execution. Self-heals semantic row drift or compiles complete forensic dossiers.
              </p>

              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '26px' }}>
                <Link to="/workbench" className="btn-primary" style={{ padding: '8px 18px', fontSize: '13px' }}>
                  Launch Workbench →
                </Link>
                <a href="#pipeline" className="btn-ghost" style={{ padding: '8px 16px', fontSize: '13px' }}>
                  Execution Loop
                </a>
              </div>

              {/* Verification Stat Pill */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingTop: '14px', borderTop: '1px solid var(--hairline)' }}>
                <div style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'var(--ok)' }}></div>
                <span className="mono" style={{ fontSize: '11.5px', color: 'var(--fg-muted)' }}>
                  Deterministic proof on <strong>2,467 enterprise rows</strong>
                </span>
              </div>
            </div>

            {/* Right Column: Pipeline Status Card */}
            <div className="card" style={{ padding: '20px', background: 'var(--surface)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', borderBottom: '1px solid var(--hairline)', paddingBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="brand-mark" style={{ width: '15px', height: '15px' }}>
                    <span className="sq1" style={{ width: '9px', height: '9px' }}></span>
                    <span className="sq2" style={{ width: '9px', height: '9px' }}></span>
                  </span>
                  <span className="mono" style={{ fontSize: '12px', color: 'var(--fg-soft)' }}>benchmark_audit.log</span>
                </div>
                <span className="chip chip-ok" style={{ fontSize: '10px' }}>
                  <span className="chip-pip"></span>
                  GATES VERIFIED
                </span>
              </div>

              {/* Case status rows */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '6px', padding: '10px 12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <span className="mono" style={{ fontSize: '12px', color: 'var(--fg)' }}>Case 1: Inactive Accounts</span>
                    <span className="chip chip-warn" style={{ fontSize: '9.5px' }}>HEALED (ATTEMPT 2)</span>
                  </div>
                  <div className="mono" style={{ fontSize: '11px', color: 'var(--fg-muted)' }}>
                    (+) join trap resolved • 170 / 170 rows match
                  </div>
                </div>

                <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '6px', padding: '10px 12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <span className="mono" style={{ fontSize: '12px', color: 'var(--fg)' }}>Case 2: Monthly Surcharges</span>
                    <span className="chip chip-ok" style={{ fontSize: '9.5px' }}>PASS (ATTEMPT 1)</span>
                  </div>
                  <div className="mono" style={{ fontSize: '11px', color: 'var(--fg-muted)' }}>
                    Empty string vs NULL trap mapped • 4 groups intact
                  </div>
                </div>

                <div style={{ background: 'var(--bg-2)', border: '1px solid var(--hairline)', borderRadius: '6px', padding: '10px 12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <span className="mono" style={{ fontSize: '12px', color: 'var(--fg)' }}>Case 3: Q2 Revenue Cutoff</span>
                    <span className="chip chip-info" style={{ fontSize: '9.5px' }}>HUMAN REVIEW</span>
                  </div>
                  <div className="mono" style={{ fontSize: '11px', color: 'var(--fg-muted)' }}>
                    Date boundary drift ($66.68) escalated to dossier
                  </div>
                </div>
              </div>

              <div style={{ marginTop: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px' }}>
                <span className="mono" style={{ color: 'var(--fg-muted)' }}>0 silent row drops</span>
                <span className="mono" style={{ color: 'var(--accent-2)' }}>DuckDB 1.0.0</span>
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* ── 2. APP MOCK PANEL ──────────────────────────────────────── */}
      <section style={{ padding: '52px 0', borderBottom: '1px solid var(--hairline)' }}>
        <div className="wrap">
          <div className="card" style={{ overflow: 'hidden' }}>
            <div style={{ 
              background: 'var(--surface-2)', 
              borderBottom: '1px solid var(--hairline)', 
              padding: '9px 16px', 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center' 
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: 'rgba(244,245,247,0.18)' }}></span>
                <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: 'rgba(244,245,247,0.18)' }}></span>
                <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: 'rgba(244,245,247,0.18)' }}></span>
                <span className="mono" style={{ fontSize: '11.5px', color: 'var(--fg-muted)', marginLeft: '10px' }}>
                  queryshift/workbench/live_stream
                </span>
              </div>

              <div className="segctl">
                <span className="seg on">Candidate SQL</span>
                <span className="seg">AST Engine</span>
                <span className="seg">Proof Matrix</span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', minHeight: '220px' }}>
              <div style={{ padding: '16px 20px', background: 'var(--bg-2)', borderRight: '1px solid var(--hairline)' }}>
                <div className="mono-label" style={{ marginBottom: '8px' }}>// Legacy Oracle Input</div>
                <pre className="mono" style={{ fontSize: '11.5px', color: 'var(--fg-soft)', lineHeight: 1.55, overflowX: 'auto' }}>
{`SELECT c.CUSTOMER_ID, c.FULL_NAME, COUNT(o.ORDER_ID)
FROM   CUSTOMERS c, ORDERS o
WHERE  c.CUSTOMER_ID = o.CUSTOMER_ID(+)
AND    o.ORDER_TMS(+) >= TO_DATE('2021-06-01', 'YYYY-MM-DD')
GROUP BY c.CUSTOMER_ID, c.FULL_NAME;`}
                </pre>
              </div>

              <div style={{ padding: '16px 20px', background: 'var(--bg)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <div className="mono-label">// LangGraph Stream</div>
                  <span className="chip chip-ok" style={{ fontSize: '9.5px' }}>VERIFIED 170/170</span>
                </div>
                <pre className="mono" style={{ fontSize: '11.5px', color: 'var(--accent)', lineHeight: 1.55, overflowX: 'auto' }}>
{`[PLAN]     Detected AST risks: ORACLE_OUTER_JOIN (+), TO_DATE
[ACT]      LangGraph generated candidate with ANSI LEFT JOIN
[MEASURE]  DuckDB sandbox multiset diff: 0 rows lost
[PASS]     Contract validated with 100% multiset parity`}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── 3. FEATURE BENTO GRID ──────────────────────────────────── */}
      <section id="features" style={{ padding: '64px 0', borderBottom: '1px solid var(--hairline)' }}>
        <div className="wrap">
          <div style={{ marginBottom: '36px' }}>
            <span className="mono-label">SYSTEM ARCHITECTURE</span>
            <h2 style={{ fontSize: 'clamp(1.7rem, 2.8vw, 2.3rem)', marginTop: '6px' }}>
              Built for <em>deterministic verification</em>, not blind generation.
            </h2>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px' }}>
            {/* Bento 1: AST Risk Engine */}
            <div className="card" style={{ padding: '24px' }}>
              <div style={{ 
                height: '96px', 
                background: 'var(--bg-2)', 
                borderRadius: '6px', 
                border: '1px solid var(--hairline)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                padding: '14px',
                marginBottom: '16px'
              }}>
                <div className="mono" style={{ fontSize: '11px', color: 'var(--warn)' }}>
                  [TRAP-01] ORACLE_OUTER_JOIN (+)
                </div>
                <div className="mono" style={{ fontSize: '11px', color: 'var(--ok)', marginTop: '4px' }}>
                  → ANSI LEFT JOIN with ON predicate
                </div>
              </div>
              <h3 style={{ fontSize: '18px', marginBottom: '8px' }}>AST Static Risk Engine</h3>
              <p style={{ color: 'var(--fg-soft)', fontSize: '13px', lineHeight: 1.55 }}>
                Scans 10 dialect traps—outer joins, string-NULL equivalence, and midnight boundaries—before model prompting.
              </p>
            </div>

            {/* Bento 2: Self-Healing Loop */}
            <div className="card" style={{ padding: '24px' }}>
              <div style={{ 
                height: '96px', 
                background: 'var(--bg-2)', 
                borderRadius: '6px', 
                border: '1px solid var(--hairline)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-around',
                marginBottom: '16px',
                padding: '14px'
              }}>
                <div style={{ textAlign: 'center' }}>
                  <div className="mono" style={{ fontSize: '16px', color: 'var(--fg)' }}>3</div>
                  <div className="mono" style={{ fontSize: '9.5px', color: 'var(--fg-muted)' }}>MAX LOOPS</div>
                </div>
                <div style={{ color: 'var(--hairline-2)', fontSize: '16px' }}>→</div>
                <div style={{ textAlign: 'center' }}>
                  <div className="mono" style={{ fontSize: '16px', color: 'var(--bad)' }}>DIFF</div>
                  <div className="mono" style={{ fontSize: '9.5px', color: 'var(--fg-muted)' }}>FEEDBACK</div>
                </div>
                <div style={{ color: 'var(--hairline-2)', fontSize: '16px' }}>→</div>
                <div style={{ textAlign: 'center' }}>
                  <div className="mono" style={{ fontSize: '16px', color: 'var(--ok)' }}>PASS</div>
                  <div className="mono" style={{ fontSize: '9.5px', color: 'var(--fg-muted)' }}>RESOLVED</div>
                </div>
              </div>
              <h3 style={{ fontSize: '18px', marginBottom: '8px' }}>LangGraph Self-Healing</h3>
              <p style={{ color: 'var(--fg-soft)', fontSize: '13px', lineHeight: 1.55 }}>
                Extracts multiset missing/extra row counters and cycles feedback through graph conditional edges.
              </p>
            </div>

            {/* Bento 3: Human Review Dossier */}
            <div className="card" style={{ padding: '24px' }}>
              <div style={{ 
                height: '96px', 
                background: 'var(--bg-2)', 
                borderRadius: '6px', 
                border: '1px solid var(--hairline)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                padding: '14px',
                marginBottom: '16px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="mono" style={{ fontSize: '11px', color: 'var(--info)' }}>DOSSIER GENERATED</span>
                  <span className="mono" style={{ fontSize: '11px', color: 'var(--fg-muted)' }}>ATTEMPT 3</span>
                </div>
                <div className="mono" style={{ fontSize: '11px', color: 'var(--fg-soft)', marginTop: '6px' }}>
                  Row delta cataloged • Guided retry ready
                </div>
              </div>
              <h3 style={{ fontSize: '18px', marginBottom: '8px' }}>Human Review Dossiers</h3>
              <p style={{ color: 'var(--fg-soft)', fontSize: '13px', lineHeight: 1.55 }}>
                Escalates with root-cause hypotheses, row-level diff evidence, and natural language hint retries.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── 4. WORKFLOW TIMELINE ───────────────────────────────────── */}
      <section id="pipeline" style={{ padding: '64px 0', borderBottom: '1px solid var(--hairline)' }}>
        <div className="wrap">
          <div style={{ marginBottom: '32px' }}>
            <span className="mono-label">EXECUTION SPECIFICATION</span>
            <h2 style={{ fontSize: 'clamp(1.7rem, 2.8vw, 2.3rem)', marginTop: '6px' }}>
              The 5-step <em>Plan → Act → Measure → Diagnose → Escalate</em> loop.
            </h2>
          </div>

          <div className="card" style={{ padding: '0' }}>
            {[
              {
                step: '01',
                phase: 'PLAN',
                title: 'Static AST Inspection',
                detail: 'Detects dialect hazards and injects guardrail constraints into the state.',
                chip: 'PRE-FLIGHT',
                type: 'info'
              },
              {
                step: '02',
                phase: 'ACT',
                title: 'Candidate Synthesis',
                detail: 'Generates PostgreSQL candidate with schema contracts and prior failure feedback.',
                chip: 'SYNTHESIS',
                type: 'info'
              },
              {
                step: '03',
                phase: 'MEASURE',
                title: 'Sandboxed Execution',
                detail: 'Runs query inside DuckDB memory instance against 2,467 enterprise records.',
                chip: 'SANDBOX',
                type: 'info'
              },
              {
                step: '04',
                phase: 'DIAGNOSE',
                title: 'Multiset Parity Check',
                detail: 'Unordered multiset counter comparison against reference ground truth.',
                chip: 'VERIFY',
                type: 'warn'
              },
              {
                step: '05',
                phase: 'HEAL / ESCALATE',
                title: 'Autonomous Healing or Dossier',
                detail: 'Loops back on row drift (max 3 auto-attempts) or generates forensic human review dossier.',
                chip: 'DECISION',
                type: 'ok'
              }
            ].map((item, idx) => (
              <div 
                key={idx} 
                style={{ 
                  display: 'grid', 
                  gridTemplateColumns: '70px 130px 1fr 130px', 
                  padding: '16px 20px', 
                  alignItems: 'center',
                  borderBottom: idx < 4 ? '1px solid var(--hairline)' : 'none',
                  background: idx % 2 === 0 ? 'var(--surface)' : 'var(--bg-2)'
                }}
              >
                <span className="mono" style={{ fontSize: '12.5px', color: 'var(--fg-muted)' }}>{item.step}</span>
                <span className="mono" style={{ fontSize: '12.5px', color: 'var(--accent)', fontWeight: 500 }}>{item.phase}</span>
                <div>
                  <div style={{ fontWeight: 500, fontSize: '13.5px', marginBottom: '2px' }}>{item.title}</div>
                  <div style={{ fontSize: '12.5px', color: 'var(--fg-soft)' }}>{item.detail}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className={`chip chip-${item.type}`} style={{ fontSize: '9.5px' }}>
                    <span className="chip-pip"></span>
                    {item.chip}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 5. STAT STRIP ─────────────────────────────────────────── */}
      <section style={{ padding: '48px 0', borderBottom: '1px solid var(--hairline)', background: 'var(--bg-2)' }}>
        <div className="wrap">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '24px', textAlign: 'center' }}>
            <div>
              <div className="serif" style={{ fontSize: '36px', color: 'var(--fg)', lineHeight: 1 }}>2,467</div>
              <div className="mono-label" style={{ marginTop: '6px' }}>Benchmark Rows</div>
            </div>
            <div>
              <div className="serif" style={{ fontSize: '36px', color: 'var(--fg)', lineHeight: 1 }}>10</div>
              <div className="mono-label" style={{ marginTop: '6px' }}>Dialect Traps</div>
            </div>
            <div>
              <div className="serif" style={{ fontSize: '36px', color: 'var(--fg)', lineHeight: 1 }}>3</div>
              <div className="mono-label" style={{ marginTop: '6px' }}>Max Auto Loops</div>
            </div>
            <div>
              <div className="serif" style={{ fontSize: '36px', color: 'var(--accent)', lineHeight: 1 }}>100%</div>
              <div className="mono-label" style={{ marginTop: '6px' }}>Deterministic Proof</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── 6. PULL QUOTE ─────────────────────────────────────────── */}
      <section style={{ position: 'relative', padding: '68px 0', borderBottom: '1px solid var(--hairline)' }}>
        <div className="dotgrid"></div>
        <div className="wrap" style={{ position: 'relative', zIndex: 1, textAlign: 'center', maxWidth: '780px' }}>
          <div className="mono-label" style={{ marginBottom: '18px' }}>FIRST PRINCIPLES</div>
          <blockquote className="serif" style={{ fontSize: 'clamp(1.4rem, 2.4vw, 1.9rem)', lineHeight: 1.4, color: 'var(--fg)', marginBottom: '20px' }}>
            “A confidence score generated by the same model that produced the SQL is <em>not proof</em>. Proof comes from independent deterministic execution and multiset comparison.”
          </blockquote>
          <div className="mono" style={{ fontSize: '12px', color: 'var(--fg-muted)' }}>
            QueryShift Launch Specification • Core Architecture
          </div>
        </div>
      </section>

      {/* ── 7. CTA SECTION ────────────────────────────────────────── */}
      <section style={{ position: 'relative', padding: '64px 0', borderBottom: '1px solid var(--hairline)' }}>
        <div className="dotgrid"></div>
        <div className="wrap" style={{ position: 'relative', zIndex: 1, textAlign: 'center' }}>
          <h2 style={{ fontSize: 'clamp(1.8rem, 3.2vw, 2.5rem)', marginBottom: '12px' }}>
            Try <em>autonomous SQL modernization</em> live.
          </h2>
          <p style={{ color: 'var(--fg-soft)', maxWidth: '460px', margin: '0 auto 24px auto', fontSize: '14px' }}>
            Execute real queries against our Oracle database and watch LangGraph detect traps and self-heal row variances.
          </p>
          <Link to="/workbench" className="btn-primary" style={{ padding: '10px 24px', fontSize: '14px' }}>
            Open Modernization Workbench →
          </Link>
        </div>
      </section>

      {/* ── 8. FOOTER ─────────────────────────────────────────────── */}
      <footer style={{ padding: '28px 0', background: 'var(--bg)' }}>
        <div className="wrap" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', color: 'var(--fg-muted)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="brand-mark" style={{ width: '13px', height: '13px' }}>
              <span className="sq1" style={{ width: '8px', height: '8px' }}></span>
              <span className="sq2" style={{ width: '8px', height: '8px' }}></span>
            </span>
            <span>QueryShift — Oracle to PostgreSQL Self-Healing Engine</span>
          </div>
          <div className="mono">
            Powered by LangGraph & DuckDB
          </div>
        </div>
      </footer>
    </div>
  )
}
