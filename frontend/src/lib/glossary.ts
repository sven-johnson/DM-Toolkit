/** Combat Planner glossary (Combat Planner rework Task 7.1), wording taken
 * from docs/COMBAT_PLANNER_REWORK.md's own Glossary table so the in-app
 * tooltips and the written spec never drift apart. */
export const GLOSSARY = {
  nova_round: 'A round in which the party uses its nova (burst) turns, for budget purposes.',
  sustained_round: 'A round in which the party uses its sustained turns, for budget purposes.',
  tpk_rounds: 'How many rounds of monster damage it should take to remove the whole party, if nothing else changed. Used to derive the damage budget.',
  hp_budget: 'Total monster HP the party can remove across the planned nova and sustained rounds.',
  damage_budget: 'Total monster damage per round that produces the target rounds to TPK.',
  allocation: 'How the HP budget is currently divided among the monsters in this combat.',
  damage_source: 'A reusable record owned by one character or one monster: one dice expression plus a flat modifier. Edit it once and every turn that uses it updates.',
  turn: "One creature's damage output for a round, built from entries (a damage source plus a quantity).",
  preset: 'A named set of default round counts and hit chances (Easy, Medium, Hard, Lethal), editable per GM profile and per combat.',
} as const

export type GlossaryTermKey = keyof typeof GLOSSARY
