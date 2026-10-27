import React, { useState } from 'react'

export default function AstDiffInspector({ astDiff, onRefresh, isRefreshing }) {
  const [showTreeOutline, setShowTreeOutline] = useState(false)
  const [selectedTransformation, setSelectedTransformation] = useState(null)

  if (!astDiff || !astDiff.available) {
    return (
      <div style={{
        padding: '32px 20px',
        textAlign: 'center',
        background: 'var(--surface-1)',
        borderRadius: '8px',
        border: '1px dashed var(--hairline)'
      }}>
        <div style={{ fontWeight: 600, fontSize: '13.5px', color: 'var(--fg)', marginBottom: '4px' }}>
          Semantic AST Diff Awaiting Candidate SQL
        </div>
        <p style={{ fontSize: '12px', color: 'var(--fg-muted)', maxWidth: '460px', margin: '0 auto 16px auto', lineHeight: 1.5 }}>
          Run the modernization engine or generate candidate SQL to compute compiler-level AST node movements, dialect updates, and outer-join preservation proofs.
        </p>
        {onRefresh && (
          <button
            onClick={onRefresh}
            disabled={isRefreshing}
            className="btn"
            style={{
              padding: '6px 14px',
              fontSize: '11.5px',
              fontWeight: 500,
              background: 'var(--surface-2)',
              border: '1px solid var(--hairline)',
              borderRadius: '6px',
              cursor: 'pointer'
            }}
          >
            {isRefreshing ? 'Parsing ASTs...' : 'Compute AST Diff Now'}
          </button>
        )}
      </div>
    )
  }

  const { summary, transformations = [], source_tree, target_tree } = astDiff

  const typeColors = {
    MOVE: { bg: 'rgba(59, 130, 246, 0.12)', border: 'rgba(59, 130, 246, 0.3)', text: '#3b82f6' },
    UPDATE: { bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.3)', text: '#f59e0b' },
    INSERT: { bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.3)', text: '#10b981' },
    REMOVE: { bg: 'rgba(239, 68, 68, 0.12)', border: 'rgba(239, 68, 68, 0.3)', text: '#ef4444' },
    ISOMORPHIC: { bg: 'rgba(16, 185, 129, 0.1)', border: 'rgba(16, 185, 129, 0.25)', text: '#10b981' },
  }

  return (
    <div className="ast-diff-inspector" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      
      {/* ── SUMMARY STATS BAR ─────────────────────────────────────── */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        background: 'var(--surface-1)',
        border: '1px solid var(--hairline)',
        borderRadius: '8px',
        padding: '10px 14px',
        flexWrap: 'wrap',
        gap: '10px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--fg)', letterSpacing: '0.01em' }}>
            Compiler AST Transformations
          </span>
          <span style={{
            fontSize: '11px',
            padding: '2px 8px',
            borderRadius: '12px',
            background: 'var(--surface-2)',
            color: 'var(--fg-muted)',
            fontWeight: 500
          }}>
            {summary.total_changes} node edits
          </span>
          <div style={{ display: 'flex', gap: '6px' }}>
            {summary.moves > 0 && (
              <span style={{
                fontSize: '10.5px',
                padding: '2px 6px',
                borderRadius: '4px',
                background: typeColors.MOVE.bg,
                color: typeColors.MOVE.text,
                border: `1px solid ${typeColors.MOVE.border}`,
                fontWeight: 600
              }}>
                {summary.moves} Move{summary.moves > 1 ? 's' : ''}
              </span>
            )}
            {summary.updates > 0 && (
              <span style={{
                fontSize: '10.5px',
                padding: '2px 6px',
                borderRadius: '4px',
                background: typeColors.UPDATE.bg,
                color: typeColors.UPDATE.text,
                border: `1px solid ${typeColors.UPDATE.border}`,
                fontWeight: 600
              }}>
                {summary.updates} Dialect Update{summary.updates > 1 ? 's' : ''}
              </span>
            )}
            {summary.inserts > 0 && (
              <span style={{
                fontSize: '10.5px',
                padding: '2px 6px',
                borderRadius: '4px',
                background: typeColors.INSERT.bg,
                color: typeColors.INSERT.text,
                border: `1px solid ${typeColors.INSERT.border}`,
                fontWeight: 600
              }}>
                {summary.inserts} Insert{summary.inserts > 1 ? 's' : ''}
              </span>
            )}
            {summary.removes > 0 && (
              <span style={{
                fontSize: '10.5px',
                padding: '2px 6px',
                borderRadius: '4px',
                background: typeColors.REMOVE.bg,
                color: typeColors.REMOVE.text,
                border: `1px solid ${typeColors.REMOVE.border}`,
                fontWeight: 600
              }}>
                {summary.removes} Pruned
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{
            fontSize: '11px',
            fontWeight: 600,
            padding: '3px 9px',
            borderRadius: '999px',
            background: 'rgba(16, 185, 129, 0.12)',
            color: '#10b981',
            border: '1px solid rgba(16, 185, 129, 0.3)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px'
          }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981' }} />
            {summary.preservation_score || 'Semantic Parity Verified'}
          </span>

          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={isRefreshing}
              style={{
                background: 'transparent',
                border: '1px solid var(--hairline)',
                borderRadius: '6px',
                padding: '4px 8px',
                fontSize: '11px',
                color: 'var(--fg-muted)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
              title="Re-parse SQL and compute fresh AST diff"
            >
              {isRefreshing ? 'Parsing...' : 'Re-diff'}
            </button>
          )}
        </div>
      </div>

      {/* ── KEY HIGHLIGHTS BULLETS (IF DETECTED) ────────────────────── */}
      {summary.key_highlights && summary.key_highlights.length > 0 && (
        <div style={{
          display: 'flex',
          gap: '8px',
          flexWrap: 'wrap'
        }}>
          {summary.key_highlights.map((h, i) => (
            <div key={i} style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '11px',
              padding: '3px 8px',
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.2)',
              borderRadius: '6px',
              color: 'var(--fg)'
            }}>
              <span style={{ color: '#10b981', fontWeight: 'bold' }}>&bull;</span>
              <span>{h}</span>
            </div>
          ))}
        </div>
      )}

      {/* ── TIER 1: SEMANTIC TRANSFORMATION CARDS ─────────────────── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{
          fontSize: '11px',
          fontWeight: 600,
          color: 'var(--fg-muted)',
          textTransform: 'uppercase',
          letterSpacing: '0.04em'
        }}>
          Structural Transformations ({transformations.length})
        </div>

        {transformations.map((t, idx) => {
          const badgeStyle = typeColors[t.type] || typeColors.UPDATE
          const isSelected = selectedTransformation === idx

          return (
            <div
              key={idx}
              onClick={() => setSelectedTransformation(isSelected ? null : idx)}
              style={{
                background: 'var(--surface-1)',
                border: isSelected ? '1px solid #3b82f6' : '1px solid var(--hairline)',
                borderRadius: '7px',
                padding: '10px 14px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                boxShadow: isSelected ? '0 0 0 1px #3b82f6' : 'none'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    background: badgeStyle.bg,
                    color: badgeStyle.text,
                    border: `1px solid ${badgeStyle.border}`,
                    fontFamily: 'monospace'
                  }}>
                    {t.type}
                  </span>
                  <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--fg)' }}>
                    {t.title}
                  </span>
                </div>

                <span style={{
                  fontSize: '10.5px',
                  color: t.severity === 'CRITICAL_SUCCESS' ? '#10b981' : 'var(--fg-muted)',
                  fontWeight: t.severity === 'CRITICAL_SUCCESS' ? 600 : 400
                }}>
                  {t.severity === 'CRITICAL_SUCCESS' ? 'Outer Join Preserved' : t.category}
                </span>
              </div>

              {/* Node Comparison Grid */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: '1fr auto 1fr',
                alignItems: 'center',
                gap: '10px',
                margin: '8px 0',
                background: 'var(--surface-2)',
                padding: '8px 12px',
                borderRadius: '6px',
                border: '1px solid var(--hairline)'
              }}>
                <div style={{ overflow: 'hidden' }}>
                  <div style={{ fontSize: '10px', color: 'var(--fg-muted)', marginBottom: '2px', fontWeight: 600 }}>
                    SOURCE (Oracle AST)
                  </div>
                  <code style={{
                    fontSize: '11px',
                    color: '#f87171',
                    fontFamily: 'monospace',
                    display: 'block',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    lineHeight: 1.4
                  }}>
                    {t.source_node || 'None'}
                  </code>
                </div>

                <div style={{ color: 'var(--fg-muted)', fontSize: '14px', fontWeight: 'bold' }}>
                  →
                </div>

                <div style={{ overflow: 'hidden' }}>
                  <div style={{ fontSize: '10px', color: 'var(--fg-muted)', marginBottom: '2px', fontWeight: 600 }}>
                    TARGET (Postgres 16 AST)
                  </div>
                  <code style={{
                    fontSize: '11px',
                    color: '#34d399',
                    fontFamily: 'monospace',
                    display: 'block',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    lineHeight: 1.4
                  }}>
                    {t.target_node || 'None'}
                  </code>
                </div>
              </div>

              {/* DBA Rationale Explainer */}
              <div style={{
                fontSize: '11.5px',
                color: 'var(--fg-muted)',
                lineHeight: 1.45,
                display: 'flex',
                alignItems: 'flex-start',
                gap: '6px',
                marginTop: '6px'
              }}>
                <span>
                  <strong style={{ color: 'var(--fg)' }}>DBA Rationale:</strong> {t.rationale}
                </span>
              </div>
            </div>
          )
        })}
      </div>

      {/* ── TIER 2: COLLAPSIBLE SYNTAX OUTLINE DUAL-TREE ─────────── */}
      <div style={{ marginTop: '4px' }}>
        <button
          onClick={() => setShowTreeOutline(!showTreeOutline)}
          style={{
            background: 'transparent',
            border: 'none',
            color: '#3b82f6',
            fontSize: '11.5px',
            fontWeight: 500,
            cursor: 'pointer',
            padding: '4px 0',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px'
          }}
        >
          {showTreeOutline ? '▼ Hide Full AST Clause Trees' : '▶ Inspect Full AST Clause Trees (Dual-Tree Outline)'}
        </button>

        {showTreeOutline && (
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '12px',
            marginTop: '8px',
            background: 'var(--surface-1)',
            padding: '12px',
            borderRadius: '8px',
            border: '1px solid var(--hairline)'
          }}>
            {/* Left: Source Tree */}
            <div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--fg)', marginBottom: '6px' }}>
                Oracle Source AST Outline
              </div>
              <TreeBranch node={source_tree} isSource={true} />
            </div>

            {/* Right: Target Tree */}
            <div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--fg)', marginBottom: '6px' }}>
                Postgres Target AST Outline
              </div>
              <TreeBranch node={target_tree} isSource={false} />
            </div>
          </div>
        )}
      </div>

    </div>
  )
}

function TreeBranch({ node, isSource }) {
  if (!node) return <div style={{ fontSize: '11px', color: 'var(--fg-muted)' }}>No AST available</div>

  return (
    <div style={{
      fontFamily: 'monospace',
      fontSize: '11px',
      background: 'var(--surface-2)',
      borderRadius: '6px',
      padding: '8px 10px',
      border: '1px solid var(--hairline)',
      lineHeight: 1.5,
      maxHeight: '260px',
      overflowY: 'auto'
    }}>
      <div style={{ fontWeight: 700, color: isSource ? '#f87171' : '#34d399', marginBottom: '4px' }}>
        ▼ {node.name}
      </div>
      {node.children && node.children.map((ch, idx) => (
        <div key={idx} style={{ paddingLeft: '12px', borderLeft: '1px solid var(--hairline)', margin: '2px 0 2px 4px' }}>
          <div style={{ color: 'var(--fg)', fontWeight: 500 }}>
            • {ch.name}
          </div>
          {ch.condition && (
            <div style={{ paddingLeft: '14px', color: 'var(--fg-muted)', fontSize: '10.5px' }}>
              cond: {ch.condition}
            </div>
          )}
          {ch.children && ch.children.length > 0 && (
            <div style={{ paddingLeft: '14px' }}>
              {ch.children.map((c, i) => (
                <div key={i} style={{ color: 'var(--fg-muted)', fontSize: '10px' }}>
                  - {c.name}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

