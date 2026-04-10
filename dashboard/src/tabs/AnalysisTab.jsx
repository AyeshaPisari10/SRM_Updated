import { useState, useMemo, useEffect, useCallback } from 'react'
import axios from 'axios'
import RiskBarChart from '../components/RiskBarChart'
import KpiPanel from '../components/KpiPanel'
import MethodologyPanel from '../components/MethodologyPanel'
import OverallWeightsPanel from '../components/OverallWeightsPanel'

const RISK_TYPES = [
  { id: 'overall', label: 'Overall risk', color: '#0f172a' },
  { id: 'performance', label: 'Operational risk', color: '#2563eb' },
  { id: 'financial', label: 'Financial risk', color: '#7c3aed' },
  { id: 'geopolitical', label: 'Geopolitical risk', color: '#d97706' },
  { id: 'dependency', label: 'Dependency risk', color: '#dc2626' },
]

const SCORE_FIELD = {
  overall: 'overall_risk_score',
  performance: 'performance_risk_score',
  financial: 'financial_risk_score',
  geopolitical: 'geopolitical_risk_score',
  dependency: 'dependency_risk_score',
}

const LEVEL_FIELD = {
  overall: 'overall_risk_level',
  performance: 'performance_risk_level',
  financial: 'financial_risk_level',
  geopolitical: 'geopolitical_risk_level',
  dependency: 'dependency_risk_level',
}

const METH_KEY = {
  overall: 'overall',
  performance: 'performance',
  financial: 'financial',
  geopolitical: 'geopolitical',
  dependency: 'dependency',
}

function normalizeLevel(raw) {
  if (raw == null || raw === '') return ''
  const s = String(raw).trim().toUpperCase()
  if (['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(s)) return s
  return ''
}

function numOrNull(v) {
  if (v == null || Number.isNaN(Number(v))) return null
  return parseFloat(Number(v).toFixed(1))
}

function kpiHelpText(riskType) {
  if (riskType === 'performance') {
    return 'Each row is the average of that sub-score across filtered suppliers. Sub-scores are delivery_risk, quality_risk, fill_rate_risk, and rejection_risk from PO history (see backend risk_api.get_performance_risk).'
  }
  if (riskType === 'dependency') {
    return 'Averages of spend concentration, single-source, geographic concentration, volatility, and lead-time sub-scores from PO history (risk_api.get_dependency_risk).'
  }
  if (riskType === 'overall') {
    return 'Each pillar shows the average pillar score for suppliers matching your filters. Financial and geopolitical come from merged batch CSVs under analytics_output/; operational and dependency are computed live from POs in the API. Overall distribution uses each supplier’s overall_risk_level from the same merge.'
  }
  if (riskType === 'financial' || riskType === 'geopolitical') {
    return 'Batch column shows the average pillar score from analytics_output. Use Fetch live for API component detail for one supplier.'
  }
  return ''
}

export default function AnalysisTab({ overview, onReloadOverview }) {
  const [riskType, setRiskType] = useState('performance')
  const [selSupplier, setSelSupplier] = useState('')
  const [selCountry, setSelCountry] = useState('')
  const [selMaterialClass, setSelMaterialClass] = useState('')
  const [selMaterialSubclass, setSelMaterialSubclass] = useState('')
  const [cascadeOpts, setCascadeOpts] = useState(null)
  const [liveResult, setLiveResult] = useState(null)
  const [liveFetching, setLiveFetching] = useState(false)
  const [methodology, setMethodology] = useState(null)
  const [syncing, setSyncing] = useState(false)

  useEffect(() => {
    axios.get('/api/methodology').then(r => setMethodology(r.data)).catch(() => {})
  }, [])

  useEffect(() => {
    const body = {}
    if (selSupplier) body.supplier_id = selSupplier
    if (selCountry) body.country = selCountry
    if (selMaterialClass) body.material_class = selMaterialClass
    if (selMaterialSubclass) body.material_subclass = selMaterialSubclass
    axios.post('/api/filters/cascade', body).then(r => setCascadeOpts(r.data)).catch(() => {})
  }, [selSupplier, selCountry, selMaterialClass, selMaterialSubclass])

  const handleSync = useCallback(() => {
    if (!onReloadOverview || syncing) return
    setSyncing(true)
    Promise.resolve(onReloadOverview())
      .catch(() => {})
      .finally(() => setSyncing(false))
  }, [onReloadOverview, syncing])

  const suppliers = cascadeOpts?.suppliers || overview?.suppliers?.map(s => ({
    supplier_id: s.supplier_id, supplier_name: s.supplier_name, country: s.country,
  })) || []
  const countriesOpts = cascadeOpts?.countries || overview?.summary?.countries || []
  const classOpts = cascadeOpts?.material_classes?.length
    ? cascadeOpts.material_classes
    : (overview?.summary?.material_classes || [])
  const subclassOpts = cascadeOpts?.material_subclasses || []

  const filteredRows = useMemo(() => {
    let rows = overview?.suppliers || []
    if (selSupplier) rows = rows.filter(r => strEq(r.supplier_id, selSupplier))
    if (selCountry) rows = rows.filter(r => r.country === selCountry)
    if (selMaterialClass) rows = rows.filter(r => r.material_classes?.includes(selMaterialClass))
    if (selMaterialSubclass) rows = rows.filter(r => r.material_subclasses?.includes(selMaterialSubclass))
    return rows
  }, [overview, selSupplier, selCountry, selMaterialClass, selMaterialSubclass])

  const scoreField = SCORE_FIELD[riskType]
  const levelField = LEVEL_FIELD[riskType]

  const distribution = useMemo(() => {
    const dist = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 }
    for (const r of filteredRows) {
      const lv = normalizeLevel(r[levelField])
      if (lv in dist) dist[lv]++
    }
    return dist
  }, [filteredRows, levelField])

  const kpiComponents = useMemo(() => {
    if (riskType === 'performance') {
      return extractAgg(filteredRows, 'perf_components', [
        { key: 'delivery_risk', label: 'Delivery risk' },
        { key: 'quality_risk', label: 'Quality risk' },
        { key: 'fill_rate_risk', label: 'Fill rate risk' },
        { key: 'rejection_risk', label: 'Rejection risk' },
      ])
    }
    if (riskType === 'dependency') {
      return extractAgg(filteredRows, 'dep_components', [
        { key: 'spend_concentration_risk', label: 'Spend concentration' },
        { key: 'material_single_source_risk', label: 'Single source' },
        { key: 'geographic_concentration_risk', label: 'Geo concentration' },
        { key: 'spend_volatility_risk', label: 'Spend volatility' },
        { key: 'lead_time_risk', label: 'Lead time' },
      ])
    }
    if (riskType === 'overall') {
      return [
        { key: 'op', label: 'Operational (avg)', value: numOrNull(avgNum(filteredRows, 'performance_risk_score')) },
        { key: 'fin', label: 'Financial (avg)', value: numOrNull(avgNum(filteredRows, 'financial_risk_score')) },
        { key: 'geo', label: 'Geopolitical (avg)', value: numOrNull(avgNum(filteredRows, 'geopolitical_risk_score')) },
        { key: 'dep', label: 'Dependency (avg)', value: numOrNull(avgNum(filteredRows, 'dependency_risk_score')) },
      ]
    }
    if (riskType === 'financial') {
      const v = avgNum(filteredRows, 'financial_risk_score')
      return v === null ? [] : [{ key: 'fin', label: 'Financial score (avg)', value: numOrNull(v) }]
    }
    if (riskType === 'geopolitical') {
      const v = avgNum(filteredRows, 'geopolitical_risk_score')
      return v === null ? [] : [{ key: 'geo', label: 'Geopolitical score (avg)', value: numOrNull(v) }]
    }
    return null
  }, [filteredRows, riskType])

  const fetchLive = () => {
    if (riskType === 'overall' || riskType === 'financial') {
      if (!selSupplier) return
    }
    if (riskType === 'geopolitical' && !selSupplier && !selCountry) return

    setLiveFetching(true)
    setLiveResult(null)
    const body = { risk_type: riskType === 'overall' ? 'overall' : riskType }
    if (selSupplier) body.supplier_id = selSupplier
    if (selCountry) body.country = selCountry
    axios.post('/api/risk', body)
      .then(r => { setLiveResult(r.data); setLiveFetching(false) })
      .catch(e => { setLiveResult({ error: e.response?.data?.error || 'Failed' }); setLiveFetching(false) })
  }

  const liveComponents = useMemo(() => {
    if (!liveResult || liveResult.error) return null
    if (riskType === 'overall') {
      return {
        Performance: liveResult.performance?.performance_risk_score,
        Financial: liveResult.financial?.financial_risk_score,
        Geopolitical: liveResult.geopolitical?.geopolitical_risk_score,
        Dependency: liveResult.dependency?.dependency_risk_score,
      }
    }
    return liveResult.components || liveResult.financial_components || null
  }, [liveResult, riskType])

  const showFetchBtn = riskType === 'financial' || riskType === 'geopolitical' || riskType === 'overall'
  const fetchDisabled = liveFetching || (
    riskType === 'geopolitical' ? (!selSupplier && !selCountry) : !selSupplier
  )

  const totalInDist = Object.values(distribution).reduce((a, b) => a + b, 0)
  const chartDistribution = totalInDist > 0 ? distribution : null

  const dominantLevel = chartDistribution ? topLevel(chartDistribution) : (liveResult?.overall_risk_level || liveResult?.risk_level || '—')

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-8 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="bg-[#0a1a3a] rounded-xl px-4 py-3 flex flex-wrap items-center gap-2 shadow-sm flex-1">
          <span className="text-[10px] text-blue-300 uppercase tracking-wider font-semibold mr-1">Risk view</span>
          {RISK_TYPES.map(rt => (
            <button
              key={rt.id}
              type="button"
              onClick={() => { setRiskType(rt.id); setLiveResult(null) }}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                riskType === rt.id
                  ? 'bg-blue-500 text-white shadow-md'
                  : 'text-blue-200 hover:text-white hover:bg-blue-800/50'
              }`}
            >
              {rt.label}
            </button>
          ))}
        </div>
        {onReloadOverview && (
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="text-xs font-semibold px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50 shrink-0"
          >
            {syncing ? 'Syncing…' : 'Sync batch scores'}
          </button>
        )}
      </div>

      {riskType === 'overall' && <OverallWeightsPanel />}

      <div className="flex items-center gap-3 flex-wrap bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
        <Select
          value={selCountry}
          onChange={(v) => { setSelCountry(v); setSelSupplier(''); setLiveResult(null) }}
          placeholder="All countries"
          options={countriesOpts.map(c => ({ v: c, l: c }))}
        />
        <Select
          value={selSupplier}
          onChange={(v) => { setSelSupplier(v); setLiveResult(null) }}
          placeholder="All suppliers"
          options={suppliers.map(s => ({ v: s.supplier_id, l: `${s.supplier_id} — ${s.supplier_name}` }))}
          wide
        />
        <Select
          value={selMaterialClass}
          onChange={(v) => { setSelMaterialClass(v); setSelMaterialSubclass(''); setLiveResult(null) }}
          placeholder="All material classes"
          options={classOpts.map(c => ({ v: c, l: c }))}
          wide
        />
        <Select
          value={selMaterialSubclass}
          onChange={(v) => { setSelMaterialSubclass(v); setLiveResult(null) }}
          placeholder="All material subclasses"
          options={subclassOpts.map(c => ({ v: c, l: c }))}
          wide
        />
        {(selCountry || selSupplier || selMaterialClass || selMaterialSubclass) && (
          <button
            type="button"
            onClick={() => {
              setSelCountry('')
              setSelSupplier('')
              setSelMaterialClass('')
              setSelMaterialSubclass('')
              setLiveResult(null)
            }}
            className="text-xs text-blue-600 hover:underline font-medium ml-auto"
          >
            Clear all
          </button>
        )}
        {showFetchBtn && (
          <button
            type="button"
            onClick={fetchLive}
            disabled={fetchDisabled}
            className="ml-auto px-5 py-2 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-sm"
          >
            {liveFetching ? 'Fetching…' : (
              riskType === 'overall' ? 'Fetch live overall (all pillars)' : `Fetch live ${riskType === 'financial' ? 'financial' : 'geopolitical'}`
            )}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Stat label="Suppliers shown" value={filteredRows.length} />
        <Stat label="Countries" value={new Set(filteredRows.map(r => r.country)).size} />
        <Stat label="Dominant level" value={dominantLevel} level={typeof dominantLevel === 'string' && dominantLevel !== '—' ? dominantLevel : null} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-gray-500 mb-4 uppercase tracking-wider">
            {RISK_TYPES.find(r => r.id === riskType)?.label} distribution
          </h3>
          {chartDistribution ? (
            <RiskBarChart distribution={chartDistribution} color={RISK_TYPES.find(r => r.id === riskType)?.color} />
          ) : liveComponents && Object.values(liveComponents).some(v => v != null && typeof v === 'number') ? (
            <RiskBarChart components={liveComponents} color={RISK_TYPES.find(r => r.id === riskType)?.color} />
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-gray-400 text-sm text-center px-6 gap-2">
              <p>No level data for the current filters.</p>
              {riskType === 'overall' && (
                <p className="text-xs text-gray-500 max-w-md">
                  Click <strong>Sync batch scores</strong> after running{' '}
                  <code className="bg-gray-100 px-1 rounded text-[11px]">python3 -m analytics.run_analytics</code>, or restart the Flask app.
                </p>
              )}
              {showFetchBtn && riskType !== 'overall' && (
                <p className="text-xs">Try narrowing filters or use Fetch live.</p>
              )}
            </div>
          )}
        </div>
        <div className="lg:col-span-2 bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-gray-500 mb-4 uppercase tracking-wider">KPI components</h3>
          {kpiComponents && kpiComponents.length > 0 ? (
            <KpiPanel components={kpiComponents} />
          ) : liveComponents ? (
            <KpiPanel components={Object.entries(liveComponents).map(([k, v]) => ({
              key: k,
              label: k,
              value: typeof v === 'number' && !Number.isNaN(v) ? v : null,
            }))} />
          ) : (
            <div className="h-48 flex items-center justify-center text-gray-400 text-sm">
              {showFetchBtn ? 'Fetch live for full component breakdown where APIs apply.' : 'No KPI rows for this view.'}
            </div>
          )}
          <p className="text-[11px] text-gray-500 mt-4 leading-relaxed border-t border-gray-100 pt-3">
            <strong className="text-gray-600">How these values are calculated:</strong> {kpiHelpText(riskType)}
          </p>
          {(riskType === 'financial' || riskType === 'geopolitical') && kpiComponents?.length === 1 && (
            <p className="text-[11px] text-gray-500 mt-2">Use <strong>Fetch live</strong> for full component scores from APIs.</p>
          )}
        </div>
      </div>

      {liveResult && !liveResult.error && riskType === 'overall' && (
        <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-gray-500 mb-3">
            Live overall result
            <span className="ml-2 text-xs text-gray-400 font-normal">{liveResult.fetched_at || ''}</span>
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Mini label="Overall score" value={liveResult.overall_risk_score != null ? String(liveResult.overall_risk_score) : '—'} />
            <Mini label="Overall level" value={liveResult.overall_risk_level || '—'} />
            <Mini label="Country" value={liveResult.country || '—'} />
            <Mini label="Supplier" value={liveResult.supplier_id || '—'} />
          </div>
        </div>
      )}

      {liveResult && !liveResult.error && riskType !== 'overall' && (
        <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-gray-500 mb-3">
            Live fetch result
            <span className="ml-2 text-xs text-gray-400 font-normal">{liveResult.fetched_at || new Date().toISOString()}</span>
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {liveResult.composite_score != null && <Mini label="Composite score" value={liveResult.composite_score.toFixed(1)} />}
            {liveResult.risk_level && <Mini label="Risk level" value={liveResult.risk_level} />}
            {liveResult.ticker && <Mini label="Ticker" value={liveResult.ticker} />}
            {liveResult.country && <Mini label="Country" value={liveResult.country} />}
          </div>
        </div>
      )}
      {liveResult?.error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">{liveResult.error}</div>
      )}

      {methodology && riskType !== 'overall' && (
        <MethodologyPanel methodology={methodology} activeRisk={METH_KEY[riskType]} />
      )}
    </div>
  )
}

function strEq(a, b) {
  return String(a).trim() === String(b).trim()
}

function Select({ value, onChange, placeholder, options, wide }) {
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className={`bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 focus:ring-2 focus:ring-blue-500 focus:outline-none ${wide ? 'min-w-[200px]' : ''}`}
    >
      <option value="">{placeholder}</option>
      {options.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
    </select>
  )
}

function Stat({ label, value, highlight, level }) {
  const levelColors = { LOW: 'text-green-600', MEDIUM: 'text-yellow-600', HIGH: 'text-orange-600', CRITICAL: 'text-red-600' }
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
      <p className="text-xs text-gray-400 mb-1 font-medium">{label}</p>
      <p className={`text-xl font-bold ${highlight ? 'text-blue-700' : level ? (levelColors[level] || 'text-gray-800') : 'text-gray-800'}`}>{value}</p>
    </div>
  )
}

function Mini({ label, value }) {
  return (
    <div className="bg-gray-50 rounded-lg p-3">
      <p className="text-xs text-gray-400">{label}</p>
      <p className="text-sm font-semibold text-gray-800">{value}</p>
    </div>
  )
}

function extractAgg(rows, compField, defs) {
  const sums = {}
  let n = 0
  for (const r of rows) {
    const comp = r[compField]
    if (!comp || typeof comp !== 'object') continue
    const hasAny = defs.some(d => {
      const x = comp[d.key]
      return x != null && !Number.isNaN(Number(x))
    })
    if (!hasAny) continue
    n++
    for (const d of defs) {
      const x = comp[d.key]
      sums[d.key] = (sums[d.key] || 0) + (x != null && !Number.isNaN(Number(x)) ? Number(x) : 0)
    }
  }
  if (n === 0) return []
  return defs.map(d => ({ ...d, value: parseFloat(((sums[d.key] || 0) / n).toFixed(1)) }))
}

function avgNum(rows, field) {
  const vals = rows.map(r => r[field]).filter(v => v != null && v !== '' && !Number.isNaN(Number(v)))
  if (!vals.length) return null
  return vals.reduce((a, b) => a + Number(b), 0) / vals.length
}

function topLevel(dist) {
  if (dist.CRITICAL > 0) return 'CRITICAL'
  if (dist.HIGH > dist.MEDIUM && dist.HIGH > dist.LOW) return 'HIGH'
  if (dist.MEDIUM > 0) return 'MEDIUM'
  return 'LOW'
}
