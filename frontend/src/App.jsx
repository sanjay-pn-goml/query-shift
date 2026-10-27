import React from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Nav from './components/Nav'
import Landing from './pages/Landing'
import Workbench from './pages/Workbench'
import EnterpriseContext from './pages/EnterpriseContext'
import AstDiffStudio from './pages/AstDiffStudio'

export default function App() {
  return (
    <BrowserRouter>
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <Nav />
        <main style={{ flex: 1 }}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/contracts" element={<EnterpriseContext />} />
            <Route path="/workbench" element={<Workbench />} />
            <Route path="/ast-diff" element={<AstDiffStudio />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}
