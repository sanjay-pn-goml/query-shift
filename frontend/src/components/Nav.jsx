import React from 'react'
import { Link, useLocation } from 'react-router-dom'

export default function Nav() {
  const location = useLocation()
  const isWorkbench = location.pathname === '/workbench'

  return (
    <header className="site-nav">
      <div className="wrap nav-inner">
        <div className="nav-left">
          <Link to="/" className="nav-brand">
            <span className="brand-mark" aria-hidden="true">
              <span className="sq1"></span>
              <span className="sq2"></span>
            </span>
            <span>QueryShift</span>
          </Link>
          <span className="chip chip-info" style={{ marginLeft: '6px' }}>
            <span className="chip-pip"></span>
            oracle → postgres
          </span>
        </div>

        <nav className="nav-links">
          <Link to="/" style={{ color: location.pathname === '/' ? 'var(--fg)' : 'var(--fg-soft)' }}>
            Overview
          </Link>
          <Link to="/contracts" style={{ color: location.pathname === '/contracts' ? 'var(--fg)' : 'var(--fg-soft)', fontWeight: location.pathname === '/contracts' ? 600 : 400 }}>
            Contracts &amp; Invariants
          </Link>
          <Link to="/workbench" style={{ color: location.pathname === '/workbench' ? 'var(--fg)' : 'var(--fg-soft)', fontWeight: location.pathname === '/workbench' ? 600 : 400 }}>
            Workbench
          </Link>
          {location.pathname !== '/workbench' && (
            <Link to="/workbench" className="btn-primary" style={{ padding: '6px 14px', fontSize: '12px' }}>
              Launch Workbench &rarr;
            </Link>
          )}
        </nav>
      </div>
    </header>
  )
}
