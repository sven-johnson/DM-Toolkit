import { useMemo, useState } from 'react'
import { useKillOrder } from '../../hooks/usePlannedCombat'
import type { KillOrderRoundResult } from '../../types/plannedCombat'
import type { SavedEncounter } from '../../types/plannedCombat'
import { allocationEntriesFrom } from './encounterTally'
import './PlannedCombat.css'

type Strategy = 'highest_damage_per_hp' | 'lowest_hp' | 'highest_hp'

const STRATEGY_LABELS: Record<Strategy, string> = {
  highest_damage_per_hp: 'Kill these first',
  lowest_hp: 'Lowest HP first',
  highest_hp: 'Highest HP first',
}

// dataviz skill's validated 3-slot categorical theme (all-pairs CVD-safe in
// both modes): blue / orange / aqua, in this fixed order.
const STRATEGY_COLOR_VAR: Record<Strategy, string> = {
  highest_damage_per_hp: 'var(--tp-series-1)',
  lowest_hp: 'var(--tp-series-2)',
  highest_hp: 'var(--tp-series-3)',
}

const CHART_W = 640
const CHART_H = 220
const PAD_L = 40
const PAD_R = 100
const PAD_T = 16
const PAD_B = 28

function buildPath(rounds: KillOrderRoundResult[], xScale: (r: number) => number, yScale: (v: number) => number) {
  return rounds
    .map((r, i) => `${i === 0 ? 'M' : 'L'}${xScale(r.round)},${yScale(r.monster_damage_this_round)}`)
    .join(' ')
}

export function ThreatProfilePanel({ encounter }: { encounter: SavedEncounter }) {
  const [hovered, setHovered] = useState<{ strategy: Strategy; round: number } | null>(null)

  const sortedEntries = useMemo(() => {
    const entries = allocationEntriesFrom(encounter)
    return entries
      .map((e) => {
        const resolved = encounter.resolved_entries[e.entry_id]
        return {
          ...e,
          name: resolved ? String(resolved.name.value) : '—',
          perHp: e.hp_each > 0 ? e.damage_per_round_each / e.hp_each : Infinity,
        }
      })
      .sort((a, b) => b.perHp - a.perHp)
  }, [encounter])

  const { data: killOrder, isLoading } = useKillOrder(encounter.id, sortedEntries.length > 0)

  if (sortedEntries.length === 0) return null

  const strategies: Strategy[] = ['highest_damage_per_hp', 'lowest_hp', 'highest_hp']
  const maxRound = killOrder
    ? Math.max(1, ...strategies.map((s) => killOrder[s].length))
    : 1
  const maxDamage = killOrder
    ? Math.max(1, ...strategies.flatMap((s) => killOrder[s].map((r) => r.monster_damage_this_round)))
    : 1

  const xScale = (round: number) => PAD_L + ((round - 1) / Math.max(1, maxRound - 1)) * (CHART_W - PAD_L - PAD_R)
  const yScale = (value: number) => CHART_H - PAD_B - (value / maxDamage) * (CHART_H - PAD_T - PAD_B)

  return (
    <section className="pcb-threat-panel">
      <div className="pcb-section-header">
        <h2>Threat Profile</h2>
      </div>
      <p className="pcb-threat-caption">
        Priority changes how much damage the party takes before the combat ends.
      </p>

      <table className="pcb-threat-table">
        <caption className="pcb-threat-table-caption">Kill these first</caption>
        <thead>
          <tr>
            <th>Name</th>
            <th>HP each</th>
            <th>Damage/round each</th>
            <th>Damage per HP</th>
          </tr>
        </thead>
        <tbody>
          {sortedEntries.map((e) => (
            <tr key={e.entry_id}>
              <td>{e.name}</td>
              <td>{e.hp_each}</td>
              <td>{e.damage_per_round_each.toFixed(1)}</td>
              <td>{Number.isFinite(e.perHp) ? e.perHp.toFixed(2) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {isLoading && <p className="status-text">Loading…</p>}

      {killOrder && (
        <div className="pcb-threat-chart-wrap">
          <svg
            className="pcb-threat-chart"
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            role="img"
            aria-label="Monster damage output per round, compared across three target-priority strategies"
          >
            {/* y-axis gridlines + labels */}
            {[0, 0.5, 1].map((frac) => {
              const y = PAD_T + frac * (CHART_H - PAD_T - PAD_B)
              const value = maxDamage * (1 - frac)
              return (
                <g key={frac}>
                  <line x1={PAD_L} x2={CHART_W - PAD_R} y1={y} y2={y} className="pcb-threat-gridline" />
                  <text x={PAD_L - 6} y={y} className="pcb-threat-axis-label" textAnchor="end" dominantBaseline="middle">
                    {value.toFixed(0)}
                  </text>
                </g>
              )
            })}
            {/* x-axis label */}
            <text x={(PAD_L + CHART_W - PAD_R) / 2} y={CHART_H - 6} className="pcb-threat-axis-label" textAnchor="middle">
              Round
            </text>

            {strategies.map((strategy) => {
              const rounds = killOrder[strategy]
              if (rounds.length === 0) return null
              const last = rounds[rounds.length - 1]
              return (
                <g key={strategy}>
                  <path
                    d={buildPath(rounds, xScale, yScale)}
                    fill="none"
                    stroke={STRATEGY_COLOR_VAR[strategy]}
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                  {rounds.map((r) => (
                    <circle
                      key={r.round}
                      cx={xScale(r.round)}
                      cy={yScale(r.monster_damage_this_round)}
                      r={hovered?.strategy === strategy && hovered.round === r.round ? 5 : 3}
                      fill={STRATEGY_COLOR_VAR[strategy]}
                      onMouseEnter={() => setHovered({ strategy, round: r.round })}
                      onMouseLeave={() => setHovered(null)}
                    >
                      <title>
                        {STRATEGY_LABELS[strategy]} — round {r.round}: {r.monster_damage_this_round.toFixed(1)} damage
                        {' '}(cumulative {r.cumulative_party_damage.toFixed(1)})
                      </title>
                    </circle>
                  ))}
                  {/* direct end-of-line label -- satisfies the relief rule for
                      the lower-contrast aqua slot, and avoids a separate
                      hover-only requirement for reading series identity. */}
                  <text
                    x={xScale(last.round) + 6}
                    y={yScale(last.monster_damage_this_round)}
                    className="pcb-threat-series-label"
                    style={{ fill: STRATEGY_COLOR_VAR[strategy] }}
                    dominantBaseline="middle"
                  >
                    {STRATEGY_LABELS[strategy]}
                  </text>
                </g>
              )
            })}
          </svg>

          <ul className="pcb-threat-legend">
            {strategies.map((strategy) => (
              <li key={strategy} className="pcb-threat-legend-item">
                <span className="pcb-threat-legend-swatch" style={{ background: STRATEGY_COLOR_VAR[strategy] }} />
                {STRATEGY_LABELS[strategy]} — total {killOrder[strategy].at(-1)?.cumulative_party_damage.toFixed(1) ?? '0'} damage taken
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="pcb-threat-approximation">
        Approximation: assumes every attack hits, average damage every round, no healing, and no
        wasted overkill damage.
      </p>
    </section>
  )
}
