import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts'

const LEVEL_COLORS = {
  LOW: '#16a34a',
  MEDIUM: '#ca8a04',
  HIGH: '#ea580c',
  CRITICAL: '#dc2626',
}

export default function RiskBarChart({ distribution, components, color }) {
  if (distribution) {
    const data = Object.entries(distribution).map(([name, value]) => ({ name, value }))
    return (
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={data} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
          <XAxis dataKey="name" tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} />
          <YAxis tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} />
          <Tooltip
            contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}
            labelStyle={{ color: '#334155', fontWeight: 600 }}
            itemStyle={{ color: '#475569' }}
          />
          <Bar dataKey="value" radius={[8, 8, 0, 0]} maxBarSize={56}>
            {data.map(entry => (
              <Cell key={entry.name} fill={LEVEL_COLORS[entry.name] || color || '#2563eb'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    )
  }

  if (components) {
    const data = Object.entries(components)
      .filter(([, val]) => typeof val === 'number' && !Number.isNaN(val))
      .map(([key, val]) => ({
        name: String(key).replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()).substring(0, 22),
        value: parseFloat(Number(val).toFixed(1)),
      }))
    if (!data.length) return null
    return (
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={data} layout="vertical" margin={{ top: 5, right: 20, left: 100, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
          <XAxis type="number" domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} />
          <YAxis dataKey="name" type="category" tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} width={100} />
          <Tooltip
            contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8 }}
            labelStyle={{ color: '#334155' }}
            itemStyle={{ color: '#475569' }}
          />
          <Bar dataKey="value" radius={[0, 8, 8, 0]} maxBarSize={24} fill={color || '#2563eb'} />
        </BarChart>
      </ResponsiveContainer>
    )
  }

  return null
}
