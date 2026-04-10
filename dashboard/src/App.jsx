import { useState, useEffect, useCallback } from 'react'
import axios from 'axios'
import LandingTab from './tabs/LandingTab'
import AnalysisTab from './tabs/AnalysisTab'

export default function App() {
  const [page, setPage] = useState('landing')
  const [overview, setOverview] = useState(null)
  const [loading, setLoading] = useState(true)

  const loadOverview = useCallback((refresh = false) => {
    const url = refresh ? '/api/overview?refresh=1' : '/api/overview'
    return axios.get(url).then(r => {
      setOverview(r.data)
      return r.data
    })
  }, [])

  useEffect(() => {
    loadOverview(false)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [loadOverview])

  const reloadOverview = useCallback(() => loadOverview(true), [loadOverview])

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a1a3a] flex items-center justify-center">
        <div className="text-center">
          <div className="w-14 h-14 border-4 border-blue-400 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-blue-200 text-lg font-medium">Loading Supply Risk Data...</p>
          <p className="text-blue-300/50 text-sm mt-1">Initializing risk engine</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="bg-[#0a1a3a] text-white">
        <div className="max-w-[1400px] mx-auto px-6 flex items-center justify-between h-16">
          <div>
            <h1 className="text-base font-bold tracking-tight leading-tight">NTT DATA</h1>
            <p className="text-[10px] text-blue-300 tracking-widest uppercase">Supply Risk Management</p>
          </div>
          <nav className="flex items-center gap-6 text-sm">
            <NavLink label="Home" active={page === 'landing'} onClick={() => setPage('landing')} />
            <NavLink label="Risk Analysis" active={page === 'analysis'} onClick={() => setPage('analysis')} />
          </nav>
        </div>
      </header>

      {page === 'landing' && (
        <LandingTab overview={overview} onNavigate={setPage} onReloadOverview={reloadOverview} />
      )}
      {page === 'analysis' && (
        <AnalysisTab overview={overview} onReloadOverview={reloadOverview} />
      )}
    </div>
  )
}

function NavLink({ label, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative pb-1 transition-colors font-medium ${
        active ? 'text-white' : 'text-blue-300 hover:text-white'
      }`}
    >
      {label}
      {active && <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-400 rounded-full" />}
    </button>
  )
}
