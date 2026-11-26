import { useEffect } from 'react'
import { useMonsterDamageSources } from '../../hooks/useMonsterLibrary'

interface Props {
  monsterId: string
  lowestHpLabel: string
  lowestHp: number
  thresholdHp: number
  onFinding: (monsterId: string, text: string | null) => void
}

/** One per unique monster in the encounter -- reports (via callback, since
 * the number of monsters varies) whether any single damage source on it
 * would one-shot the party's lowest-HP member (Combat Planner rework Task
 * 4.7). Renders nothing itself. */
export function OneShotEntryCheck({ monsterId, lowestHpLabel, lowestHp, thresholdHp, onFinding }: Props) {
  const { data: sources = [] } = useMonsterDamageSources(monsterId)

  useEffect(() => {
    const risky = sources.reduce<typeof sources[number] | null>((worst, s) => {
      if (s.average_damage <= thresholdHp) return worst
      if (!worst || s.average_damage > worst.average_damage) return s
      return worst
    }, null)
    if (risky) {
      const pct = Math.round((risky.average_damage / lowestHp) * 100)
      onFinding(monsterId, `${risky.name} averages ${risky.average_damage.toFixed(0)} damage, which is ${pct}% of ${lowestHpLabel}.`)
    } else {
      onFinding(monsterId, null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, thresholdHp, lowestHp, lowestHpLabel, monsterId])

  return null
}
