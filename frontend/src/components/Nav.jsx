import React, { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

function lightLinkStyle(location, path) {
  return {
    color: location.pathname === path ? 'var(--fg)' : 'var(--fg-soft)',
    fontWeight: location.pathname === path ? 500 : 400,
  }
}

function darkLinkStyle(location, path) {
  return {
    color: location.pathname === path ? '#fff' : 'rgba(255,255,255,0.55)',
    fontWeight: location.pathname === path ? 500 : 400,
  }
}

function UnifiedNavBar({ location, showCta = true }) {
  const onWorkbench = location.pathname === '/workbench'

  return (
    <div className="landing-nav-unified landing-nav-unified--visible">
      <div className="landing-nav-unified-inner">
        <div className="landing-nav-unified-left">
          <Link to="/" className="landing-nav-unified-brand">
            Parity
          </Link>
          <nav className="landing-nav-unified-links" aria-label="Primary">
            <Link to="/" style={lightLinkStyle(location, '/')}>
              Overview
            </Link>
            <Link to="/contracts" style={lightLinkStyle(location, '/contracts')}>
              Contracts
            </Link>
            <Link to="/workbench" style={lightLinkStyle(location, '/workbench')}>
              Workbench
            </Link>
            <Link to="/ast-diff" style={lightLinkStyle(location, '/ast-diff')}>
              AST Diff
            </Link>
          </nav>
        </div>
        {showCta && !onWorkbench && (
          <Link to="/workbench" className="btn-primary" style={{ padding: '7px 16px', fontSize: '12px' }}>
            Launch Workbench &rarr;
          </Link>
        )}
      </div>
    </div>
  )
}

function AppNav({ location }) {
  return (
    <header className="landing-site-nav is-compact is-always-compact">
      <UnifiedNavBar location={location} showCta />
    </header>
  )
}

function LandingNav({ location }) {
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const update = () => {
      const heroEnd = Math.max(window.innerHeight - 56, 320)
      setCompact(window.scrollY > heroEnd * 0.55)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update, { passive: true })
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [])

  return (
    <header className={`landing-site-nav ${compact ? 'is-compact' : ''}`}>
      <div className="landing-nav-split" aria-hidden={compact}>
        <div className="landing-nav-pane landing-nav-pane--dark">
          <Link to="/" className="landing-nav-brand">
            Parity
          </Link>
          <nav className="landing-nav-links" aria-label="Primary">
            <Link to="/" style={darkLinkStyle(location, '/')}>
              Overview
            </Link>
            <Link to="/contracts" style={darkLinkStyle(location, '/contracts')}>
              Contracts
            </Link>
            <Link to="/workbench" style={darkLinkStyle(location, '/workbench')}>
              Workbench
            </Link>
            <Link to="/ast-diff" style={darkLinkStyle(location, '/ast-diff')}>
              AST Diff
            </Link>
          </nav>
        </div>
        <div className="landing-nav-pane landing-nav-pane--light">
          <Link to="/workbench" className="landing-nav-cta">
            Launch Workbench
          </Link>
        </div>
      </div>

      <div className="landing-nav-unified" aria-hidden={!compact}>
        <div className="landing-nav-unified-inner">
          <div className="landing-nav-unified-left">
            <Link to="/" className="landing-nav-unified-brand">
              Parity
            </Link>
            <nav className="landing-nav-unified-links" aria-label="Primary">
              <Link to="/" style={lightLinkStyle(location, '/')}>
                Overview
              </Link>
              <Link to="/contracts" style={lightLinkStyle(location, '/contracts')}>
                Contracts
              </Link>
              <Link to="/workbench" style={lightLinkStyle(location, '/workbench')}>
                Workbench
              </Link>
              <Link to="/ast-diff" style={lightLinkStyle(location, '/ast-diff')}>
                AST Diff
              </Link>
            </nav>
          </div>
          <Link to="/workbench" className="btn-primary" style={{ padding: '7px 16px', fontSize: '12px' }}>
            Launch Workbench &rarr;
          </Link>
        </div>
      </div>
    </header>
  )
}

export default function Nav() {
  const location = useLocation()
  const isLanding = location.pathname === '/'

  if (isLanding) {
    return <LandingNav location={location} />
  }

  return <AppNav location={location} />
}
