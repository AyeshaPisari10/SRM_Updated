import { useState, useMemo } from 'react'
import RiskMap from '../components/RiskMap'
import SummaryCards from '../components/SummaryCards'
import SolutionCarousel from '../components/SolutionCarousel'

const MAP_METRICS = [
  { id: 'overall', label: 'Overall risk (map)' },
  { id: 'performance', label: 'Operational risk' },
  { id: 'financial', label: 'Financial risk' },
  { id: 'geopolitical', label: 'Geopolitical risk' },
  { id: 'dependency', label: 'Dependency risk' },
]

const LEVEL_FIELDS = {
  overall: 'overall_risk_level',
  performance: 'performance_risk_level',
  financial: 'financial_risk_level',
  geopolitical: 'geopolitical_risk_level',
  dependency: 'dependency_risk_level',
}

function modeLevel(arr) {
  const counts = {}
  for (const x of arr) {
    if (!x || String(x).trim() === '') continue
    counts[x] = (counts[x] || 0) + 1
  }
  const pairs = Object.entries(counts)
  if (!pairs.length) return ''
  pairs.sort((a, b) => b[1] - a[1])
  return pairs[0][0]
}

export default function LandingTab({ overview, onNavigate, onReloadOverview }) {
  const [filterCountry, setFilterCountry] = useState('')
  const [filterRisk, setFilterRisk] = useState('')
  const [mapMetric, setMapMetric] = useState('overall')
  const [syncing, setSyncing] = useState(false)

  const countries = overview?.summary?.countries || []

  const handleSync = () => {
    if (!onReloadOverview || syncing) return
    setSyncing(true)
    Promise.resolve(onReloadOverview())
      .catch(() => {})
      .finally(() => setSyncing(false))
  }

  const filtered = useMemo(() => {
    let rows = overview?.suppliers || []
    if (filterCountry) rows = rows.filter(r => r.country === filterCountry)
    if (filterRisk) {
      const lk = LEVEL_FIELDS[mapMetric] || 'performance_risk_level'
      rows = rows.filter(r => r[lk] === filterRisk)
    }
    return rows
  }, [overview, filterCountry, filterRisk, mapMetric])

  const countryAgg = useMemo(() => {
    const m = {}
    for (const r of filtered) {
      const c = r.country
      if (!m[c]) {
        m[c] = {
          count: 0,
          totalPerf: 0,
          totalDep: 0,
          totalOverall: 0,
          totalFin: 0,
          totalGeo: 0,
          nPerf: 0,
          nDep: 0,
          nOverall: 0,
          nFin: 0,
          nGeo: 0,
          lvPerf: [],
          lvDep: [],
          lvOverall: [],
          lvFin: [],
          lvGeo: [],
        }
      }
      m[c].count++
      if (r.performance_risk_score != null) {
        m[c].totalPerf += r.performance_risk_score
        m[c].nPerf++
      }
      if (r.dependency_risk_score != null) {
        m[c].totalDep += r.dependency_risk_score
        m[c].nDep++
      }
      if (r.overall_risk_score != null) {
        m[c].totalOverall += r.overall_risk_score
        m[c].nOverall++
      }
      if (r.financial_risk_score != null) {
        m[c].totalFin += r.financial_risk_score
        m[c].nFin++
      }
      if (r.geopolitical_risk_score != null) {
        m[c].totalGeo += r.geopolitical_risk_score
        m[c].nGeo++
      }
      if (r.performance_risk_level) m[c].lvPerf.push(r.performance_risk_level)
      if (r.dependency_risk_level) m[c].lvDep.push(r.dependency_risk_level)
      if (r.overall_risk_level) m[c].lvOverall.push(r.overall_risk_level)
      if (r.financial_risk_level) m[c].lvFin.push(r.financial_risk_level)
      if (r.geopolitical_risk_level) m[c].lvGeo.push(r.geopolitical_risk_level)
    }
    return Object.entries(m).map(([country, v]) => ({
      country,
      suppliers: v.count,
      avgPerf: v.nPerf ? v.totalPerf / v.nPerf : null,
      avgDep: v.nDep ? v.totalDep / v.nDep : null,
      avgOverall: v.nOverall ? v.totalOverall / v.nOverall : null,
      avgFinancial: v.nFin ? v.totalFin / v.nFin : null,
      avgGeo: v.nGeo ? v.totalGeo / v.nGeo : null,
      levelPerf: modeLevel(v.lvPerf),
      levelDep: modeLevel(v.lvDep),
      levelOverall: modeLevel(v.lvOverall),
      levelFinancial: modeLevel(v.lvFin),
      levelGeo: modeLevel(v.lvGeo),
    }))
  }, [filtered])

  const riskDistribution = useMemo(() => getRiskDist(filtered, mapMetric), [filtered, mapMetric])

  return (
    <div>
      <section className="bg-[#0a1a3a] text-white">
        <div className="max-w-[1400px] mx-auto px-6 py-16 grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
          <div>
            <h2 className="text-4xl lg:text-5xl font-extrabold leading-tight">
              Supplier Risk<br />Management
            </h2>
            <p className="text-blue-200/80 mt-5 text-lg leading-relaxed max-w-lg">
              Transform supply chain resilience with our AI-powered platform that combines
              multi-agent intelligence, real-time external monitoring, and predictive analytics
              to identify, assess, and mitigate supplier risks before they impact your business operations.
            </p>
            <div className="mt-8">
              <button
                type="button"
                onClick={() => onNavigate('analysis')}
                className="px-6 py-3 bg-blue-500 hover:bg-blue-400 text-white font-semibold rounded-lg transition-colors shadow-lg shadow-blue-500/30"
              >
                Get Dashboard
              </button>
            </div>
          </div>
          <SolutionCarousel />
        </div>
      </section>

      <section className="max-w-[1400px] mx-auto px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 bg-white border border-gray-200 rounded-2xl p-4 shadow-sm">
            <div className="flex flex-col gap-3 mb-3">
              <h3 className="text-sm font-semibold text-gray-500 uppercase tracking-wider">Geographic risk map</h3>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-gray-400 uppercase font-semibold">Map metric</span>
                <select
                  value={mapMetric}
                  onChange={e => { setMapMetric(e.target.value); setFilterRisk('') }}
                  className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:ring-2 focus:ring-blue-500 focus:outline-none max-w-[200px]"
                >
                  {MAP_METRICS.map(opt => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
                <span className="text-[11px] text-gray-400 uppercase font-semibold ml-2">Country</span>
                <select
                  value={filterCountry}
                  onChange={e => setFilterCountry(e.target.value)}
                  className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                >
                  <option value="">All</option>
                  {countries.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <span className="text-[11px] text-gray-400 uppercase font-semibold">Risk level</span>
                <select
                  value={filterRisk}
                  onChange={e => setFilterRisk(e.target.value)}
                  className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                >
                  <option value="">All levels</option>
                  {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map(l => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
                {(filterCountry || filterRisk) && (
                  <button
                    type="button"
                    onClick={() => { setFilterCountry(''); setFilterRisk('') }}
                    className="text-xs text-blue-600 hover:underline font-medium"
                  >
                    Clear
                  </button>
                )}
                {onReloadOverview && (
                  <button
                    type="button"
                    onClick={handleSync}
                    disabled={syncing}
                    className="ml-auto text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    {syncing ? 'Syncing…' : 'Sync batch scores'}
                  </button>
                )}
              </div>
              <p className="text-[11px] text-gray-500">
                Country and level filters update the map <strong>instantly</strong> from the supplier list already loaded.
                Scores come from PO data (operational + dependency) plus merged files under{' '}
                <code className="text-[10px] bg-gray-100 px-1 rounded">analytics_output/</code>.
                After <code className="text-[10px] bg-gray-100 px-1 rounded">python3 -m analytics.run_analytics</code>, click{' '}
                <strong>Sync batch scores</strong> (or restart the API) so financial, geopolitical, and overall values appear.
              </p>
            </div>
            <RiskMap data={countryAgg} highlight={filterCountry} mapMetric={mapMetric} />
          </div>

          <div className="lg:col-span-2">
            <SummaryCards
              totalSuppliers={filtered.length}
              totalCountries={new Set(filtered.map(r => r.country)).size}
              totalMaterials={overview?.summary?.total_materials || 0}
              riskDistribution={riskDistribution}
              distributionTitle={MAP_METRICS.find(x => x.id === mapMetric)?.label || 'Risk distribution'}
            />
          </div>
        </div>
      </section>
    </div>
  )
}

function normalizeLevel(raw) {
  if (raw == null || raw === '') return ''
  const s = String(raw).trim().toUpperCase()
  if (['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(s)) return s
  return ''
}

function getRiskDist(rows, mapMetric) {
  const lk = LEVEL_FIELDS[mapMetric] || 'performance_risk_level'
  const dist = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 }
  for (const r of rows) {
    const lv = normalizeLevel(r[lk])
    if (lv in dist) dist[lv]++
  }
  return dist
}
