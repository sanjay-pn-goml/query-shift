import React, { useState, useEffect, useCallback } from 'react'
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

const YAML_MAPPING_TEXT = `# ==============================================================================
# Parity Declarative Schema & Dialect Mapping Contract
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
  const [rules, setRules] = useState([])
  const [rulesDeletingId, setRulesDeletingId] = useState(null)
  const EMPTY_NEW_RULE = {
    title: '',
    category: 'Business Logic',
    rule: '',
    sqlCheck: '',
    triggerKeywords: '',
    checkType: 'min_rows',
    checkMin: 1,
    checkColumn: '',
    checkEquals: 4,
  }
  const [newRule, setNewRule] = useState(EMPTY_NEW_RULE)
  const [showAddModal, setShowAddModal] = useState(false)
  const [rulesLoading, setRulesLoading] = useState(true)

  const persistRules = useCallback(async (nextRules) => {
    const body = {
      rules: nextRules.map((r) => ({
        id: r.id != null ? String(r.id) : undefined,
        title: r.title,
        category: r.category,
        severity: r.severity,
        rule: r.rule,
        sqlCheck: r.sqlCheck,
        enabled: r.enabled !== false,
        triggerKeywords: r.triggerKeywords || undefined,
        checkType: r.checkType || undefined,
        checkMin: r.checkMin != null ? r.checkMin : undefined,
        checkColumn: r.checkColumn || undefined,
        checkEquals: r.checkEquals != null ? r.checkEquals : undefined,
      })),
    }
    const res = await fetch('/api/invariants', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.ok) {
      const data = await res.json()
      if (data?.rules?.length) setRules(data.rules)
    }
  }, [])

  useEffect(() => {
    fetch('/api/invariants')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.rules?.length) setRules(data.rules)
      })
      .catch(() => {})
      .finally(() => setRulesLoading(false))
  }, [])

  const handleDeleteRule = async (rule) => {
    const id = rule?.id != null ? String(rule.id) : ''
    if (!id) return
    const label = rule.title || id
    if (!window.confirm(`Remove proof rule "${label}" from proof_rules.yaml?`)) return
    setRulesDeletingId(id)
    try {
      const res = await fetch(`/api/invariants/${encodeURIComponent(id)}`, { method: 'DELETE' })
      if (res.ok) {
        const data = await res.json()
        setRules(data?.rules ?? [])
      } else {
        const next = rules.filter((r) => String(r.id) !== id)
        setRules(next)
        await persistRules(next)
      }
    } catch {
      const next = rules.filter((r) => String(r.id) !== id)
      setRules(next)
      await persistRules(next)
    } finally {
      setRulesDeletingId(null)
    }
  }

  const closeAddModal = useCallback(() => {
    setShowAddModal(false)
    setNewRule(EMPTY_NEW_RULE)
  }, [])

  const openAddModal = useCallback(() => {
    setNewRule(EMPTY_NEW_RULE)
    setShowAddModal(true)
  }, [])

  const handleAddRule = async (e) => {
    e.preventDefault()
    if (!newRule.title || !newRule.rule) return
    const next = [...rules, {
      id: `custom_${Date.now()}`,
      title: newRule.title,
      category: newRule.category || 'Custom Rule',
      severity: 'HIGH',
      rule: newRule.rule,
      sqlCheck: newRule.sqlCheck || newRule.checkType || 'Deterministic check',
      triggerKeywords: newRule.triggerKeywords,
      checkType: newRule.checkType,
      checkMin: Number(newRule.checkMin) || 1,
      checkColumn: newRule.checkColumn,
      checkEquals: Number(newRule.checkEquals) || 4,
    }]
    setRules(next)
    closeAddModal()
    try {
      await persistRules(next)
    } catch {
      /* keep local state if API unavailable */
    }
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
          <h1 style={{ fontSize: '26px', fontWeight: 500, letterSpacing: '-0.02em', color: 'var(--fg)', margin: 0 }}>
            Migration proof contracts
          </h1>
          <p style={{ fontSize: '13.5px', color: 'var(--fg-soft)', marginTop: '4px', maxWidth: '720px' }}>
            Migration engineers define schemas, column mappings, and{' '}
            <strong style={{ fontWeight: 600, color: 'var(--fg)' }}>proof rules</strong> that must hold after Oracle→PostgreSQL translation.
            Parity enforces them deterministically in the Workbench—LLM proposes SQL; proof decides pass/fail.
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
            Proof rules ({rulesLoading ? '…' : rules.length})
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
            onClick={openAddModal}
            className="btn-ghost" 
            style={{ padding: '6px 14px', fontSize: '12px', border: '1px solid var(--hairline-2)' }}
          >
            + Add custom proof rule
          </button>
        )}
      </div>

      {/* ── TAB 1: CLIENT BUSINESS INVARIANTS ─────────────────────────── */}
      {activeTab === 'rules' && (
        <div>
          <p className="mono" style={{ fontSize: '11px', color: 'var(--fg-muted)', marginBottom: '14px' }}>
            Source of truth: <code style={{ fontSize: '11px' }}>schemas/proof_rules.yaml</code> — add or delete rules here; the file updates on save.
          </p>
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px' }}>
                    <span className="mono-label" style={{ fontSize: '10px', color: 'var(--accent-2)' }}>
                      {rule.category}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span className={`chip chip-${rule.severity === 'CRITICAL' ? 'bad' : rule.severity === 'HIGH' ? 'warn' : 'info'}`} style={{ fontSize: '10px' }}>
                        {rule.severity}
                      </span>
                      <button
                        type="button"
                        className="btn-ghost"
                        title="Remove from proof_rules.yaml"
                        disabled={rulesDeletingId === String(rule.id)}
                        onClick={() => handleDeleteRule(rule)}
                        style={{ padding: '2px 8px', fontSize: '10px', color: 'var(--bad)', border: '1px solid var(--hairline)' }}
                      >
                        {rulesDeletingId === String(rule.id) ? '…' : 'Delete'}
                      </button>
                    </div>
                  </div>
                  <h3 style={{ fontSize: '14.5px', fontWeight: 600, color: 'var(--fg)', marginBottom: '6px' }}>
                    {rule.title}
                  </h3>
                  <p style={{ fontSize: '12.5px', color: 'var(--fg-soft)', lineHeight: 1.45, marginBottom: '12px' }}>
                    {rule.rule}
                  </p>
                  {rule.triggerKeywords ? (
                    <p className="mono" style={{ fontSize: '10.5px', color: 'var(--fg-muted)', marginBottom: '8px', lineHeight: 1.4 }}>
                      Applies when Oracle SQL contains: {rule.triggerKeywords}
                    </p>
                  ) : null}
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
                  Proof check: {rule.sqlCheck}
                </div>
              </div>
            ))}
          </div>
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
            Proof contracts ready for the Workbench
          </div>
          <div style={{ fontSize: '12px', color: 'var(--fg-soft)', marginTop: '2px' }}>
            Run modernization with dialect scan, custom proof rules, DuckDB execution, and multiset or rule-based verification.
          </div>
        </div>

        <Link to="/workbench" className="btn-primary" style={{ padding: '8px 22px', fontSize: '13px' }}>
          Open Modernization Workbench &rarr;
        </Link>
      </div>

      {showAddModal && (
        <div
          role="presentation"
          onClick={closeAddModal}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '24px',
          }}
        >
          <div
            role="dialog"
            aria-labelledby="add-proof-rule-title"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--hairline-2)',
              borderRadius: '10px',
              maxWidth: '680px',
              width: '100%',
              padding: '22px 24px',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 16px 48px rgba(0,0,0,0.2)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' }}>
              <div>
                <h3 id="add-proof-rule-title" style={{ fontSize: '18px', margin: 0, color: 'var(--fg)', fontWeight: 600, letterSpacing: '-0.02em' }}>
                  Add custom proof rule
                </h3>
                <p style={{ fontSize: '12.5px', color: 'var(--fg-soft)', marginTop: '6px', lineHeight: 1.45 }}>
                  Saved to <code style={{ fontSize: '11px' }}>schemas/proof_rules.yaml</code>. Enforced when you approve and run proof in the Workbench.
                </p>
              </div>
              <button type="button" className="btn-ghost" onClick={closeAddModal} aria-label="Close" style={{ padding: '4px 10px', fontSize: '18px', lineHeight: 1 }}>
                ×
              </button>
            </div>
            <button
              type="button"
              className="btn-ghost"
              style={{ fontSize: '11px', padding: '4px 10px', marginBottom: '14px' }}
              onClick={() => setNewRule({
                ...EMPTY_NEW_RULE,
                title: 'Sandbox customer cardinality',
                category: 'Data quality',
                rule: 'COUNT(*) of customers must be at least 170 in the sandbox ledger.',
                triggerKeywords: 'from customers, count(',
                checkType: 'column_min',
                checkColumn: 'customer_count',
                checkMin: 170,
                sqlCheck: 'column_min(customer_count) ≥ 170',
              })}
            >
              Load sample inputs for testing
            </button>
            <form onSubmit={handleAddRule} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  value={newRule.title}
                  onChange={(e) => setNewRule({ ...newRule, title: e.target.value })}
                  placeholder="Rule title (e.g. Total revenue must match reference)"
                  style={{ flex: 1, minWidth: '200px', background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '6px', padding: '9px 11px', fontSize: '12px' }}
                  required
                />
                <input
                  type="text"
                  value={newRule.category}
                  onChange={(e) => setNewRule({ ...newRule, category: e.target.value })}
                  placeholder="Category (e.g. Financial aggregation)"
                  style={{ width: '220px', background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '6px', padding: '9px 11px', fontSize: '12px' }}
                />
              </div>
              <textarea
                value={newRule.rule}
                onChange={(e) => setNewRule({ ...newRule, rule: e.target.value })}
                placeholder="What must stay true after modernization? (e.g. inactive customers still appear with zero orders)"
                rows={2}
                style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '6px', padding: '9px 11px', fontSize: '12px', resize: 'vertical' }}
                required
              />
              <input
                type="text"
                value={newRule.triggerKeywords}
                onChange={(e) => setNewRule({ ...newRule, triggerKeywords: e.target.value })}
                placeholder="Apply when Oracle SQL contains (comma-separated) e.g. from customers"
                style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '6px', padding: '9px 11px', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                required
              />
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <label style={{ fontSize: '11px', color: 'var(--fg-soft)', display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, minWidth: '140px' }}>
                  Check type
                  <select
                    value={newRule.checkType}
                    onChange={(e) => setNewRule({ ...newRule, checkType: e.target.value })}
                    style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '6px', padding: '9px 11px', fontSize: '12px' }}
                  >
                    <option value="min_rows">Result row count (min_rows)</option>
                    <option value="column_min">Column minimum (column_min)</option>
                    <option value="distinct_count">Distinct values (distinct_count)</option>
                  </select>
                </label>
                {(newRule.checkType === 'min_rows') && (
                  <label style={{ fontSize: '11px', color: 'var(--fg-soft)', display: 'flex', flexDirection: 'column', gap: '4px', width: '120px' }}>
                    Min rows
                    <input
                      type="number"
                      min={0}
                      value={newRule.checkMin}
                      onChange={(e) => setNewRule({ ...newRule, checkMin: e.target.value })}
                      style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '6px', padding: '9px 11px', fontSize: '12px' }}
                    />
                  </label>
                )}
                {(newRule.checkType === 'column_min' || newRule.checkType === 'distinct_count') && (
                  <>
                    <label style={{ fontSize: '11px', color: 'var(--fg-soft)', display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, minWidth: '120px' }}>
                      Column name
                      <input
                        type="text"
                        value={newRule.checkColumn}
                        onChange={(e) => setNewRule({ ...newRule, checkColumn: e.target.value })}
                        placeholder="e.g. total_orders"
                        style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '6px', padding: '9px 11px', fontSize: '12px' }}
                        required
                      />
                    </label>
                    <label style={{ fontSize: '11px', color: 'var(--fg-soft)', display: 'flex', flexDirection: 'column', gap: '4px', width: '120px' }}>
                      {newRule.checkType === 'distinct_count' ? 'Equals' : 'Min value'}
                      <input
                        type="number"
                        value={newRule.checkType === 'distinct_count' ? newRule.checkEquals : newRule.checkMin}
                        onChange={(e) => setNewRule(
                          newRule.checkType === 'distinct_count'
                            ? { ...newRule, checkEquals: e.target.value }
                            : { ...newRule, checkMin: e.target.value },
                        )}
                        style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '6px', padding: '9px 11px', fontSize: '12px' }}
                      />
                    </label>
                  </>
                )}
              </div>
              <input
                type="text"
                value={newRule.sqlCheck}
                onChange={(e) => setNewRule({ ...newRule, sqlCheck: e.target.value })}
                placeholder="Optional note for your team (e.g. row count ≥ 170, revenue within $0.01)"
                style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--hairline-2)', borderRadius: '6px', padding: '9px 11px', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
              />
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '8px' }}>
                <button type="button" onClick={closeAddModal} className="btn-ghost" style={{ padding: '7px 14px', fontSize: '12px' }}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" style={{ padding: '7px 16px', fontSize: '12px' }}>
                  Save proof rule
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  )
}
