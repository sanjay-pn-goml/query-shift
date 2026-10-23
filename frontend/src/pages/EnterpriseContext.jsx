import React, { useState } from 'react'
import { Link } from 'react-router-dom'

const TABLE_SCHEMAS = [
  {
    table: 'CUSTOMERS',
    targetTable: 'customers',
    rows: 170,
    description: 'Customer master ledger with accounts, emails, and full names (includes 10 zero-order edge cases).',
    columns: [
      { name: 'customer_id', type: 'BIGINT', pk: true, nullable: false, desc: 'Unique customer identifier' },
      { name: 'email_address', type: 'VARCHAR(255)', nullable: false, desc: 'Contact email' },
      { name: 'full_name', type: 'VARCHAR(255)', nullable: false, desc: 'Customer display name' }
    ]
  },
  {
    table: 'ORDERS',
    targetTable: 'orders',
    rows: 763,
    description: 'Transaction header records with timestamps, store IDs, and order fulfillment statuses.',
    columns: [
      { name: 'order_id', type: 'BIGINT', pk: true, nullable: false, desc: 'Unique order identifier' },
      { name: 'ordered_at', type: 'TIMESTAMP', nullable: false, desc: 'ISO timestamp (mapped from ORDER_TMS)' },
      { name: 'customer_id', type: 'BIGINT', fk: 'customers(customer_id)', nullable: false, desc: 'Foreign key to customers' },
      { name: 'store_id', type: 'BIGINT', nullable: false, desc: 'Retail or digital outlet ID' },
      { name: 'order_status', type: 'VARCHAR(20)', nullable: true, desc: 'COMPLETE, CANCELLED, REFUNDED, or blank' }
    ]
  },
  {
    table: 'ORDER_ITEMS',
    targetTable: 'order_items',
    rows: 1534,
    description: 'Line item details for each order, including unit pricing, quantities, and surcharge fees.',
    columns: [
      { name: 'order_id', type: 'BIGINT', pk: true, fk: 'orders(order_id)', nullable: false, desc: 'Header order ID' },
      { name: 'line_item_id', type: 'BIGINT', pk: true, nullable: false, desc: 'Line sequence within order' },
      { name: 'product_id', type: 'BIGINT', nullable: false, desc: 'Catalog product ID' },
      { name: 'unit_price', type: 'NUMERIC(10,2)', nullable: false, desc: 'Product unit price in USD' },
      { name: 'quantity', type: 'INTEGER', nullable: false, desc: 'Number of units purchased' },
      { name: 'surcharge_amount', type: 'NUMERIC(8,2)', nullable: true, desc: 'Custom handling / surcharge fee' }
    ]
  }
]

const INVARIANT_RULES = [
  {
    id: 1,
    title: 'Account Conservation Invariant',
    category: 'Join Semantics',
    severity: 'CRITICAL',
    rule: 'Never silently drop inactive customers with 0 orders. Outer joins must maintain result row count >= 170.',
    sqlCheck: 'COUNT(result) >= 170 AND MIN(total_orders) = 0'
  },
  {
    id: 2,
    title: 'Revenue Conservation Invariant',
    category: 'Financial Aggregation',
    severity: 'CRITICAL',
    rule: 'The sum of gross revenue across all groups must match the authoritative reference baseline within $0.01 precision.',
    sqlCheck: 'ABS(SUM(candidate_rev) - SUM(ref_rev)) < 0.01'
  },
  {
    id: 3,
    title: 'Empty-String vs NULL Equivalence',
    category: 'NULL Semantics',
    severity: 'HIGH',
    rule: 'In Oracle, empty string is treated as NULL. In PostgreSQL, translate NVL to COALESCE(NULLIF(col, \'\'), default).',
    sqlCheck: 'COALESCE(NULLIF(order_status, \'\'), \'STANDARD\')'
  },
  {
    id: 4,
    title: 'Quarter-End Midnight Boundary Rule',
    category: 'Date & Time Semantics',
    severity: 'HIGH',
    rule: 'Fiscal cutoffs like <= TO_DATE(\'2021-06-30\') must include transactions through 23:59:59 using < DATE \'2021-07-01\'.',
    sqlCheck: 'ordered_at < DATE \'2021-07-01\''
  },
  {
    id: 5,
    title: 'Date Math Interval Standardization',
    category: 'Dialect Translation',
    severity: 'MEDIUM',
    rule: 'Oracle allows date + integer (days); PostgreSQL requires explicit interval arithmetic like + INTERVAL \'30 days\'.',
    sqlCheck: 'ordered_at + INTERVAL \'30 days\''
  }
]

const YAML_MAPPING_TEXT = `# ==============================================================================
# QueryShift Declarative Schema & Dialect Mapping Contract
# Source: Oracle 11g/19c  ->  Target: PostgreSQL 16
# ==============================================================================

dialect_configuration:
  source_platform: "Oracle Database 19c Enterprise Edition"
  target_platform: "PostgreSQL 16.x"
  sandbox_engine: "DuckDB 1.0.0 (PostgreSQL Dialect Emulation)"

type_mapping:
  NUMBER: "BIGINT"
  "NUMBER(10,2)": "NUMERIC(10,2)"
  "NUMBER(8,2)": "NUMERIC(8,2)"
  VARCHAR2: "VARCHAR"
  TIMESTAMP: "TIMESTAMP WITHOUT TIME ZONE"

table_mapping:
  CUSTOMERS: "customers"
  ORDERS: "orders"
  ORDER_ITEMS: "order_items"

column_mapping:
  CUSTOMERS:
    CUSTOMER_ID: "customer_id"
    EMAIL_ADDRESS: "email_address"
    FULL_NAME: "full_name"
  ORDERS:
    ORDER_ID: "order_id"
    ORDER_TMS: "ordered_at"
    CUSTOMER_ID: "customer_id"
    STORE_ID: "store_id"
    ORDER_STATUS: "order_status"
  ORDER_ITEMS:
    ORDER_ID: "order_id"
    LINE_ITEM_ID: "line_item_id"
    PRODUCT_ID: "product_id"
    UNIT_PRICE: "unit_price"
    QUANTITY: "quantity"
    SURCHARGE_AMT: "surcharge_amount"

semantic_guards:
  enforce_nullif_on_nvl: true
  prevent_predicate_pushdown_in_where: true
  require_explicit_day_intervals: true
`

export default function EnterpriseContext() {
  const [activeTab, setActiveTab] = useState('rules') // 'rules' | 'schemas' | 'mapping'
  const [rules, setRules] = useState(INVARIANT_RULES)
  const [newRule, setNewRule] = useState({ title: '', category: 'Business Logic', rule: '', sqlCheck: '' })
  const [showAddModal, setShowAddModal] = useState(false)

  const handleAddRule = (e) => {
    e.preventDefault()
    if (!newRule.title || !newRule.rule) return
    setRules(prev => [...prev, {
      id: Date.now(),
      title: newRule.title,
      category: newRule.category || 'Custom Rule',
      severity: 'HIGH',
      rule: newRule.rule,
      sqlCheck: newRule.sqlCheck || 'Deterministic Check'
    }])
    setNewRule({ title: '', category: 'Business Logic', rule: '', sqlCheck: '' })
    setShowAddModal(false)
  }

  return (
    <div style={{ minHeight: 'calc(100vh - 56px)', padding: '24px 32px 48px 32px', background: 'var(--bg)', boxSizing: 'border-box' }}>
      
      {/* ── HEADER & WORKBENCH LAUNCH CTA ──────────────────────────── */}
      <div style={{ 
        display: 'flex', 
        justifyContent: 'space-between', 
        alignItems: 'center', 
        marginBottom: '24px',
        paddingBottom: '20px',
        borderBottom: '1px solid var(--hairline)',
        flexWrap: 'wrap',
        gap: '16px'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
            <span className="mono-label" style={{ color: 'var(--accent)', fontSize: '11px', letterSpacing: '0.1em' }}>
              CONTRACT REPOSITORY &bull; SLIDE 8 EVIDENCE STANDARD
            </span>
            <span className="chip chip-ok" style={{ fontSize: '10.5px' }}>
              DuckDB Benchmark Active (2,467 Records)
            </span>
          </div>
          <h1 style={{ fontSize: '26px', fontWeight: 500, letterSpacing: '-0.02em', color: 'var(--fg)', margin: 0 }}>
            Enterprise Migration Contracts &amp; Invariants
          </h1>
          <p style={{ fontSize: '13.5px', color: 'var(--fg-soft)', marginTop: '4px', maxWidth: '720px' }}>
            Before migrating queries, enterprises provide DDL schemas, declarative column mappings, and mathematical invariants. 
            The QueryShift agent enforces these contracts deterministically.
          </p>
        </div>

        <Link to="/workbench" className="btn-primary" style={{ padding: '9px 20px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span>Launch Workbench &rarr;</span>
        </Link>
      </div>

      {/* ── TAB BAR ──────────────────────────────────────────────────── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <div className="segctl" style={{ padding: '3px' }}>
          <button 
            className={`seg ${activeTab === 'rules' ? 'on' : ''}`}
            onClick={() => setActiveTab('rules')}
            style={{ height: '30px', padding: '0 16px', fontSize: '12.5px' }}
          >
            Client Business Invariants ({rules.length})
          </button>
          <button 
            className={`seg ${activeTab === 'schemas' ? 'on' : ''}`}
            onClick={() => setActiveTab('schemas')}
            style={{ height: '30px', padding: '0 16px', fontSize: '12.5px' }}
          >
            Source &amp; Target DDL Schemas (3 Tables)
          </button>
          <button 
            className={`seg ${activeTab === 'mapping' ? 'on' : ''}`}
            onClick={() => setActiveTab('mapping')}
            style={{ height: '30px', padding: '0 16px', fontSize: '12.5px' }}
          >
            Declarative Schema Mapping (YAML)
          </button>
        </div>

        {activeTab === 'rules' && (
          <button 
            onClick={() => setShowAddModal(true)} 
            className="btn-ghost" 
            style={{ padding: '6px 14px', fontSize: '12px', border: '1px solid var(--hairline-2)' }}
          >
            + Add Custom Invariant Rule
          </button>
        )}
      </div>

      {/* ── TAB 1: CLIENT BUSINESS INVARIANTS ─────────────────────────── */}
      {activeTab === 'rules' && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '14px', marginBottom: '24px' }}>
            {rules.map((rule) => (
              <div 
                key={rule.id} 
                className="card"
                style={{ 
                  background: 'var(--surface)', 
                  border: '1px solid var(--hairline)', 
                  borderRadius: '8px', 
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between'
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span className="mono-label" style={{ fontSize: '10px', color: 'var(--accent-2)' }}>
                      {rule.category}
                    </span>
                    <span className={`chip chip-${rule.severity === 'CRITICAL' ? 'bad' : rule.severity === 'HIGH' ? 'warn' : 'info'}`} style={{ fontSize: '10px' }}>
                      {rule.severity}
                    </span>
                  </div>
                  <h3 style={{ fontSize: '14.5px', fontWeight: 600, color: 'var(--fg)', marginBottom: '6px' }}>
                    {rule.title}
                  </h3>
                  <p style={{ fontSize: '12.5px', color: 'var(--fg-soft)', lineHeight: 1.45, marginBottom: '12px' }}>
                    {rule.rule}
                  </p>
                </div>

                <div style={{ 
                  background: 'var(--bg-2)', 
                  border: '1px solid var(--hairline)', 
                  borderRadius: '4px', 
                  padding: '6px 10px', 
                  fontFamily: 'var(--font-mono)', 
                  fontSize: '11px', 
                  color: 'var(--ok)' 
                }}>
                  Rule Check: {rule.sqlCheck}
                </div>
              </div>
            ))}
          </div>

          {/* Add Invariant Modal / Drawer */}
          {showAddModal && (
            <div style={{ 
              background: 'var(--surface-2)', 
              border: '1px solid var(--hairline-2)', 
              borderRadius: '8px', 
              padding: '18px 22px', 
              marginBottom: '24px',
              maxWidth: '680px' 
            }}>
              <h3 style={{ fontSize: '15px', color: 'var(--fg)', marginBottom: '10px' }}>
                Add Client Invariant Rule
              </h3>
              <form onSubmit={handleAddRule} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <input 
                    type="text"
                    value={newRule.title}
                    onChange={(e) => setNewRule({ ...newRule, title: e.target.value })}
                    placeholder="Rule Title (e.g. Total Revenue Conservation)"
                    style={{ flex: 1, background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '4px', padding: '8px 10px', fontSize: '12px' }}
                    required
                  />
                  <input 
                    type="text"
                    value={newRule.category}
                    onChange={(e) => setNewRule({ ...newRule, category: e.target.value })}
                    placeholder="Category (e.g. Financial Invariant)"
                    style={{ width: '220px', background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '4px', padding: '8px 10px', fontSize: '12px' }}
                  />
                </div>
                <textarea 
                  value={newRule.rule}
                  onChange={(e) => setNewRule({ ...newRule, rule: e.target.value })}
                  placeholder="Describe the invariant rule and how semantic preservation must be validated..."
                  rows={2}
                  style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '4px', padding: '8px 10px', fontSize: '12px', resize: 'vertical' }}
                  required
                />
                <input 
                  type="text"
                  value={newRule.sqlCheck}
                  onChange={(e) => setNewRule({ ...newRule, sqlCheck: e.target.value })}
                  placeholder="SQL assertion or mathematical condition (e.g. sum(revenue) == reference_sum)"
                  style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '4px', padding: '8px 10px', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                />
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '6px' }}>
                  <button type="button" onClick={() => setShowAddModal(false)} className="btn-ghost" style={{ padding: '6px 14px', fontSize: '12px' }}>
                    Cancel
                  </button>
                  <button type="submit" className="btn-primary" style={{ padding: '6px 16px', fontSize: '12px' }}>
                    Save Rule to Contract
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* ── TAB 2: DDL SCHEMAS ────────────────────────────────────────── */}
      {activeTab === 'schemas' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {TABLE_SCHEMAS.map((tbl) => (
            <div key={tbl.table} className="card" style={{ background: 'var(--surface)', border: '1px solid var(--hairline)', borderRadius: '8px', overflow: 'hidden' }}>
              <div style={{ background: 'var(--surface-2)', padding: '12px 18px', borderBottom: '1px solid var(--hairline)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span className="mono" style={{ fontSize: '16px', fontWeight: 600, color: 'var(--fg)' }}>
                      {tbl.table} &rarr; {tbl.targetTable}
                    </span>
                    <span className="chip chip-info" style={{ fontSize: '10.5px' }}>
                      {tbl.rows} rows in sandbox
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--fg-soft)', marginTop: '2px' }}>
                    {tbl.description}
                  </div>
                </div>
                <span className="mono" style={{ fontSize: '11px', color: 'var(--ok)' }}>
                  Dialect: Oracle NUMBER &rarr; Postgres BIGINT/NUMERIC
                </span>
              </div>

              <div style={{ padding: '12px 18px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', fontFamily: 'var(--font-mono)' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--hairline-2)', textAlign: 'left', color: 'var(--fg-muted)' }}>
                      <th style={{ padding: '8px 10px' }}>COLUMN NAME</th>
                      <th style={{ padding: '8px 10px' }}>TARGET DATA TYPE</th>
                      <th style={{ padding: '8px 10px' }}>CONSTRAINTS</th>
                      <th style={{ padding: '8px 10px' }}>BUSINESS ROLE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tbl.columns.map((col, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid var(--hairline)' }}>
                        <td style={{ padding: '8px 10px', color: col.pk ? 'var(--warn)' : 'var(--fg)' }}>
                          {col.pk ? '🔑 ' : ''}{col.name}
                        </td>
                        <td style={{ padding: '8px 10px', color: 'var(--info)' }}>
                          {col.type}
                        </td>
                        <td style={{ padding: '8px 10px', color: 'var(--fg-soft)' }}>
                          {col.pk ? 'PRIMARY KEY, ' : ''}
                          {col.fk ? `FK &rarr; ${col.fk}, ` : ''}
                          {col.nullable === false ? 'NOT NULL' : 'NULLABLE'}
                        </td>
                        <td style={{ padding: '8px 10px', color: 'var(--fg-muted)' }}>
                          {col.desc}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── TAB 3: YAML MAPPING ───────────────────────────────────────── */}
      {activeTab === 'mapping' && (
        <div className="card" style={{ background: 'var(--surface)', border: '1px solid var(--hairline)', borderRadius: '8px', padding: '18px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <div>
              <h3 style={{ fontSize: '15px', color: 'var(--fg)', margin: 0 }}>
                Declarative Schema &amp; Semantic Mapping Specification (schemas/schema_mapping.yaml)
              </h3>
              <p style={{ fontSize: '12px', color: 'var(--fg-soft)', marginTop: '2px' }}>
                Defines automated dialect remapping, casing policies, type casts, and semantic guardrails.
              </p>
            </div>
            <button 
              onClick={() => navigator.clipboard.writeText(YAML_MAPPING_TEXT)}
              className="btn-ghost" 
              style={{ padding: '5px 12px', fontSize: '11.5px', border: '1px solid var(--hairline-2)' }}
            >
              Copy YAML
            </button>
          </div>

          <pre style={{
            background: 'var(--bg-2)',
            border: '1px solid var(--hairline)',
            borderRadius: '6px',
            padding: '16px 18px',
            fontFamily: 'var(--font-mono)',
            fontSize: '12px',
            color: 'var(--fg)',
            lineHeight: 1.5,
            overflowX: 'auto'
          }}>
            {YAML_MAPPING_TEXT}
          </pre>
        </div>
      )}

      {/* ── BOTTOM BANNER CTA ─────────────────────────────────────────── */}
      <div style={{ 
        marginTop: '32px', 
        background: 'var(--surface)', 
        border: '1px solid var(--hairline-2)', 
        borderRadius: '8px', 
        padding: '20px 24px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '14px'
      }}>
        <div>
          <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--fg)' }}>
            Contracts Verified &amp; Ready for Execution
          </div>
          <div style={{ fontSize: '12px', color: 'var(--fg-soft)', marginTop: '2px' }}>
            Run modernization in the Workbench with automated AST risk analysis, DuckDB sandboxing, and multiset proof.
          </div>
        </div>

        <Link to="/workbench" className="btn-primary" style={{ padding: '8px 22px', fontSize: '13px' }}>
          Open Modernization Workbench &rarr;
        </Link>
      </div>

    </div>
  )
}
