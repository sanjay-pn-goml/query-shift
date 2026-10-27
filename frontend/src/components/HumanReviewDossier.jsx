import React, { useState } from 'react'

export default function HumanReviewDossier({
  dossier,
  onApplyHint,
  onEditSqlAndRevalidate,
  isRunning,
  editedSql,
  setEditedSql,
}) {
  const [activeDiffView, setActiveDiffView] = useState('cells') // 'cells' | 'columns'
  const [customHint, setCustomHint] = useState('')

  if (!dossier) {
    return (
      <div style={{ padding: '36px 20px', textAlign: 'center', color: 'var(--fg-muted)', fontSize: '12px' }}>
        No escalation dossier active. When automated attempts encounter ambiguous policy or data drift, forensic details and resolution cards will appear here.
      </div>
    )
  }

  const {
    classification = 'SEMANTIC_DISCREPANCY',
    summary = '',
    technical_details = '',
    suspect_clause = '',
    resolution_actions = [],
    suggested_hints = [],
    cell_diffs = [],
    column_summaries = [],
    total_missing = 0,
    total_extra = 0,
    reference_row_count = 0,
    actual_row_count = 0,
    last_candidate_sql = '',
    attempt_count = 1,
  } = dossier

  const badgeColors = {
    emerald: { bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.3)', text: '#10b981' },
    blue: { bg: 'rgba(59, 130, 246, 0.12)', border: 'rgba(59, 130, 246, 0.3)', text: '#3b82f6' },
    amber: { bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.3)', text: '#f59e0b' },
    purple: { bg: 'rgba(168, 85, 247, 0.12)', border: 'rgba(168, 85, 247, 0.3)', text: '#a855f7' },
  }

  return (
    <div className="human-review-dossier" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      
      {/* ── HEADER FORENSIC BANNER ───────────────────────────────── */}
      <div style={{
        background: 'var(--surface-1)',
        border: '1px solid var(--hairline)',
        borderRadius: '8px',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{
              fontSize: '11px',
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: '4px',
              background: 'rgba(239, 68, 68, 0.12)',
              color: '#ef4444',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              fontFamily: 'monospace'
            }}>
              {classification}
            </span>
            <span style={{ fontSize: '11px', color: 'var(--fg-muted)' }}>
              Automated Attempt {attempt_count} of 3 • Human Decision Gate
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px', fontSize: '11px' }}>
            <span style={{
              padding: '2px 8px',
              borderRadius: '4px',
              background: 'var(--surface-2)',
              color: 'var(--fg)',
              fontFamily: 'monospace'
            }}>
              Ref: {reference_row_count} rows
            </span>
            <span style={{
              padding: '2px 8px',
              borderRadius: '4px',
              background: (total_missing > 0 || total_extra > 0) ? 'rgba(239, 68, 68, 0.12)' : 'var(--surface-2)',
              color: (total_missing > 0 || total_extra > 0) ? '#ef4444' : 'var(--fg)',
              fontFamily: 'monospace',
              fontWeight: 600
            }}>
              Drift: -{total_missing} / +{total_extra}
            </span>
          </div>
        </div>

        <p style={{ fontSize: '12px', color: 'var(--fg)', margin: 0, lineHeight: 1.5 }}>
          {summary || technical_details}
        </p>

        {suspect_clause && (
          <div style={{
            fontSize: '11px',
            background: 'var(--surface-2)',
            padding: '6px 10px',
            borderRadius: '5px',
            border: '1px solid var(--hairline)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <span style={{ color: '#f59e0b', fontWeight: 600 }}>🔍 Suspect Clause:</span>
            <code style={{ color: 'var(--fg)', fontFamily: 'monospace' }}>{suspect_clause}</code>
          </div>
        )}
      </div>

      {/* ── SECTION 1: VALUE RECONCILIATION & COLUMN PARITY GRID ── */}
      {(cell_diffs.length > 0 || column_summaries.length > 0) && (
        <div style={{
          background: 'var(--surface-1)',
          border: '1px solid var(--hairline)',
          borderRadius: '8px',
          overflow: 'hidden'
        }}>
          {/* Sub-tab Bar */}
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
                className={`seg ${activeDiffView === 'cells' ? 'on' : ''}`}
                onClick={() => setActiveDiffView('cells')}
                style={{ height: '22px', padding: '0 8px', fontSize: '10.5px' }}
              >
                Cell Differences ({cell_diffs.length})
              </button>
              <button
                className={`seg ${activeDiffView === 'columns' ? 'on' : ''}`}
                onClick={() => setActiveDiffView('columns')}
                style={{ height: '22px', padding: '0 8px', fontSize: '10.5px' }}
              >
                Column Parity Summary ({column_summaries.length})
              </button>
            </div>

            <span className="mono" style={{ fontSize: '10px', color: 'var(--fg-muted)' }}>
              DATA RECONCILIATION
            </span>
          </div>

          <div style={{ padding: '8px 12px', maxHeight: '180px', overflowY: 'auto' }}>
            {activeDiffView === 'cells' && (
              cell_diffs.length === 0 ? (
                <div style={{ fontSize: '11.5px', color: 'var(--fg-muted)', padding: '12px 0', textAlign: 'center' }}>
                  No cell-level mismatches detected on aligned rows.
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', fontFamily: 'monospace' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--hairline)', color: 'var(--fg-muted)', textAlign: 'left' }}>
                      <th style={{ padding: '4px 6px' }}>Key (PK)</th>
                      <th style={{ padding: '4px 6px' }}>Column</th>
                      <th style={{ padding: '4px 6px' }}>Source (Oracle)</th>
                      <th style={{ padding: '4px 6px' }}>Target (Candidate)</th>
                      <th style={{ padding: '4px 6px' }}>Delta / Variance</th>
                      <th style={{ padding: '4px 6px' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cell_diffs.slice(0, 15).map((d, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid var(--hairline)' }}>
                        <td style={{ padding: '4px 6px', fontWeight: 600, color: 'var(--fg)' }}>{d.key}</td>
                        <td style={{ padding: '4px 6px', color: 'var(--fg-muted)' }}>{d.column}</td>
                        <td style={{ padding: '4px 6px', color: '#f87171' }}>{d.source_value}</td>
                        <td style={{ padding: '4px 6px', color: d.status === 'ROW_DROPPED' ? '#ef4444' : '#34d399' }}>
                          {d.target_value}
                        </td>
                        <td style={{ padding: '4px 6px', fontWeight: 600, color: '#f59e0b' }}>{d.delta}</td>
                        <td style={{ padding: '4px 6px' }}>
                          <span style={{
                            fontSize: '9px',
                            padding: '1px 5px',
                            borderRadius: '3px',
                            background: d.status === 'ROW_DROPPED' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                            color: d.status === 'ROW_DROPPED' ? '#ef4444' : '#f59e0b'
                          }}>
                            {d.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}

            {activeDiffView === 'columns' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '8px', padding: '4px 0' }}>
                {column_summaries.map((col, idx) => (
                  <div key={idx} style={{
                    background: 'var(--surface-2)',
                    border: '1px solid var(--hairline)',
                    borderRadius: '5px',
                    padding: '6px 8px',
                    fontSize: '11px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 600, color: 'var(--fg)' }}>{col.column}</span>
                      <span style={{
                        fontSize: '9.5px',
                        color: col.match_rate === 100 ? '#10b981' : '#ef4444',
                        fontWeight: 600
                      }}>
                        {col.match_rate}% match
                      </span>
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--fg-muted)' }}>
                      Null diff: {col.null_diff > 0 ? `+${col.null_diff}` : col.null_diff}
                      {col.sum_delta !== null && ` • Sum delta: ${col.sum_delta}`}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── SECTION 2: DYNAMIC RESOLUTION ACTION CARDS ────────────── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{
          fontSize: '11px',
          fontWeight: 600,
          color: 'var(--fg-muted)',
          textTransform: 'uppercase',
          letterSpacing: '0.04em'
        }}>
          Steward Decision Options (Click to Apply Policy):
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {resolution_actions.map((act) => {
            const bStyle = badgeColors[act.badge_color] || badgeColors.emerald
            return (
              <div
                key={act.id}
                style={{
                  background: 'var(--surface-1)',
                  border: '1px solid var(--hairline)',
                  borderRadius: '7px',
                  padding: '10px 14px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px'
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <span style={{
                      fontSize: '9.5px',
                      fontWeight: 700,
                      padding: '1px 6px',
                      borderRadius: '4px',
                      background: bStyle.bg,
                      color: bStyle.text,
                      border: `1px solid ${bStyle.border}`,
                      letterSpacing: '0.02em'
                    }}>
                      {act.badge}
                    </span>
                    <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--fg)' }}>
                      {act.title}
                    </span>
                  </div>
                  <p style={{ fontSize: '11.5px', color: 'var(--fg-muted)', margin: 0, lineHeight: 1.45 }}>
                    {act.description}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onApplyHint(act.hint_text)}
                  disabled={isRunning}
                  className="btn-primary"
                  style={{
                    padding: '6px 12px',
                    fontSize: '11px',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    cursor: 'pointer'
                  }}
                >
                  {isRunning ? 'Applying...' : 'Apply Resolution →'}
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {/* ── SECTION 3: CUSTOM DIRECTIVE & DIRECT SQL EDIT ─────────── */}
      <div style={{
        background: 'var(--surface-1)',
        border: '1px solid var(--hairline)',
        borderRadius: '7px',
        padding: '10px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px'
      }}>
        <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--fg)' }}>
          Or Supply Custom DBA Directive:
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            type="text"
            value={customHint}
            onChange={(e) => setCustomHint(e.target.value)}
            placeholder="Type custom instructions (e.g. Include unclassified accounts via status IS DISTINCT FROM 'SUSPENDED')..."
            disabled={isRunning}
            style={{
              flex: 1,
              background: 'var(--surface-2)',
              color: 'var(--fg)',
              border: '1px solid var(--hairline)',
              borderRadius: '4px',
              padding: '6px 10px',
              fontSize: '11.5px',
              outline: 'none'
            }}
          />
          <button
            type="button"
            onClick={() => onApplyHint(customHint)}
            disabled={isRunning || !customHint.trim()}
            className="btn-primary"
            style={{ padding: '6px 12px', fontSize: '11px', whiteSpace: 'nowrap' }}
          >
            Submit Directive →
          </button>
        </div>

        {/* Direct SQL Edit */}
        <div style={{ marginTop: '6px', borderTop: '1px solid var(--hairline)', paddingTop: '8px' }}>
          <div style={{ fontSize: '10.5px', color: 'var(--fg-muted)', marginBottom: '4px' }}>
            OR EDIT TARGET SQL DIRECTLY (RE-MEASURE WITHOUT LLM):
          </div>
          <textarea
            value={editedSql || last_candidate_sql}
            onChange={(e) => setEditedSql(e.target.value)}
            rows={3}
            disabled={isRunning}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              background: 'var(--surface-2)',
              color: 'var(--fg)',
              fontFamily: 'monospace',
              fontSize: '11px',
              padding: '6px 8px',
              border: '1px solid var(--hairline)',
              borderRadius: '4px',
              outline: 'none',
              resize: 'vertical'
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
            <button
              type="button"
              onClick={onEditSqlAndRevalidate}
              disabled={isRunning}
              className="btn"
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                background: 'var(--surface-2)',
                border: '1px solid var(--hairline)',
                cursor: 'pointer'
              }}
            >
              Re-Measure Edited SQL in Sandbox
            </button>
          </div>
        </div>
      </div>

    </div>
  )
}

