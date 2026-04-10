import { memo, useMemo, useState } from 'react'
import { MapContainer, TileLayer, CircleMarker, Tooltip } from 'react-leaflet'

const COUNTRY_COORDS = {
  CHINA:     [35.8, 104.1],
  VIETNAM:   [14.0, 108.2],
  INDONESIA: [-0.7, 113.9],
  TAIWAN:    [23.7, 121.0],
  KOREA:     [37.5, 127.0],
  THAILAND:  [13.8, 100.5],
  JAPAN:     [36.2, 138.3],
  INDIA:     [20.6, 78.9],
  BRAZIL:    [-14.2, -51.9],
  SWEDEN:    [60.1, 18.6],
  USA:       [37.1, -95.7],
  UK:        [55.4, -3.4],
}

const METRIC_LABELS = {
  overall: 'Overall risk',
  performance: 'Operational risk',
  financial: 'Financial risk',
  geopolitical: 'Geopolitical risk',
  dependency: 'Dependency risk',
}

const NO_DATA_COLOR = '#94a3b8'

function riskColor(score) {
  if (score == null || Number.isNaN(score)) return NO_DATA_COLOR
  if (score >= 55) return '#dc2626'
  if (score >= 35) return '#ea580c'
  if (score >= 15) return '#ca8a04'
  return '#16a34a'
}

function riskLevelFromScore(score) {
  if (score == null || Number.isNaN(score)) return ''
  if (score >= 55) return 'CRITICAL'
  if (score >= 35) return 'HIGH'
  if (score >= 15) return 'MEDIUM'
  return 'LOW'
}

function pickScore(m, mapMetric) {
  let v
  switch (mapMetric) {
    case 'overall': v = m.avgOverall; break
    case 'performance': v = m.avgPerf; break
    case 'financial': v = m.avgFinancial; break
    case 'geopolitical': v = m.avgGeo; break
    case 'dependency': v = m.avgDep; break
    default: v = m.avgPerf
  }
  if (v == null || Number.isNaN(Number(v))) return null
  return Number(v)
}

function pickLevel(m, mapMetric, score) {
  let lv = ''
  switch (mapMetric) {
    case 'overall': lv = m.levelOverall; break
    case 'performance': lv = m.levelPerf; break
    case 'financial': lv = m.levelFinancial; break
    case 'geopolitical': lv = m.levelGeo; break
    case 'dependency': lv = m.levelDep; break
    default: lv = m.levelPerf
  }
  if (lv) return lv
  return score != null ? riskLevelFromScore(score) : ''
}

function RiskMap({ data, highlight, mapMetric = 'overall' }) {
  const [hovered, setHovered] = useState(null)
  const label = METRIC_LABELS[mapMetric] || METRIC_LABELS.overall

  const markers = useMemo(() => {
    return data
      .map(d => {
        const coords = COUNTRY_COORDS[d.country]
        if (!coords) return null
        return { ...d, lat: coords[0], lng: coords[1] }
      })
      .filter(Boolean)
  }, [data])

  return (
    <MapContainer
      center={[20, 80]}
      zoom={2}
      minZoom={2}
      maxZoom={6}
      scrollWheelZoom={true}
      style={{ height: '400px', width: '100%', borderRadius: '12px' }}
      attributionControl={false}
    >
      <TileLayer url="https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png" />
      {markers.map(m => {
        const score = pickScore(m, mapMetric)
        const level = pickLevel(m, mapMetric, score)
        const isActive = highlight === m.country || hovered === m.country
        const r = Math.max(8, Math.min(28, m.suppliers * 3))
        const color = riskColor(score)
        const hasData = score != null
        return (
          <CircleMarker
            key={m.country}
            center={[m.lat, m.lng]}
            radius={r}
            pathOptions={{
              fillColor: color,
              fillOpacity: hasData ? (isActive ? 0.88 : 0.62) : 0.35,
              color: isActive ? '#2563eb' : color,
              weight: isActive ? 3.5 : 1.5,
              opacity: isActive ? 1 : 0.85,
            }}
            eventHandlers={{
              mouseover: () => setHovered(m.country),
              mouseout: () => setHovered(null),
            }}
          >
            <Tooltip direction="top" offset={[0, -r]} opacity={1} className="!bg-white !text-gray-800 !border !border-blue-200 !shadow-lg !rounded-lg !px-3 !py-2">
              <div className="font-bold text-[#0a1a3a] text-sm">{m.country}</div>
              <div className="text-xs text-gray-600 mt-1">
                <span className="text-blue-700 font-semibold">{label}:</span>{' '}
                <b>{hasData ? score.toFixed(1) : '—'}</b>
                {level ? <span className="text-gray-500"> ({level})</span> : null}
              </div>
              <div className="text-[11px] text-gray-500 mt-0.5">Suppliers in view: {m.suppliers}</div>
              {!hasData && (
                <div className="text-[10px] text-amber-700 mt-1">No batch score — run analytics or pick another metric.</div>
              )}
            </Tooltip>
          </CircleMarker>
        )
      })}
    </MapContainer>
  )
}

export default memo(RiskMap)
