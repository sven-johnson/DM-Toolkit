# DM Toolkit — Claude Context

## Project Overview
A Dungeon Master's toolkit for D&D sessions. Local server accessible from other devices on the network.

## Architecture
- Frontend: React + TypeScript (Vite), port 3000
- Backend: Python FastAPI, port 8000  
- Database: MySQL via Docker Compose, port 3306
- Target: Local network access (0.0.0.0 binding)

## Coding Standards
- TypeScript: strict mode, no `any` types
- Python: type hints required, PEP 8
- API: RESTful, versioned under /api/v1/
- All async where applicable

## React / TypeScript Patterns
- `useParams` returns `string | undefined` for all values. Always use `!` non-null assertions when passing params to hooks or functions that require `string` (e.g. `useWikiArticle(articleId!)`, `mutate(articleId!)`). Hooks that intentionally accept optional IDs (like `useCharacters(campaignId?)`) are the exception and don't need `!`.
- All entity IDs are UUIDs stored as `string` (VARCHAR 36) — never use `number` for IDs anywhere in the frontend.

## Key Decisions
- All primary keys are UUIDs (string), migrated from integer auto-increment in revision 0008.
- Active campaign is stored in `CampaignContext` (persisted to `sessionStorage`), not in the URL. Routes are flat: `/sessions`, `/storylines`, `/characters`, `/wiki`, etc. — no `/campaigns/:campaignId/` prefix. Read campaign ID in pages via `useCampaignId()` from `src/context/CampaignContext.tsx`. Never parse campaign ID from the URL.

## What NOT to do
- Don't use Create React App
- Don't use SQLite (MySQL only)
- Don't hardcode localhost (use env vars)

## Combat & Rule System Architecture

### Rule System Abstraction

All rule-system-specific logic lives in `backend/app/rule_systems/`:
- `base.py` — abstract base class `AbstractRuleSystem`, shared enums (`StatType`, `SkillProficiency`, `AbilityCategory`), and frozen dataclasses (`StatDefinition`, `SkillDefinition`, `CombatAbilityDefinition`, `CharacterCombatProfile`)
- `dnd_5_5e.py` — D&D 5.5e concrete implementation (`DnD55eRuleSystem`)
- `loader.py` — `get_rule_system(slug)` factory and `get_default_rule_system()`

**To add a new rule system:**
1. Create `backend/app/rule_systems/your_system.py` and extend `AbstractRuleSystem`
2. Implement all abstract methods (`compute_modifier`, `compute_proficiency_bonus`, `build_character_combat_profile`)
3. Register in `loader.py` `_REGISTRY` dict with a unique slug
4. Seed definitions via `backend/app/seed_rule_systems.py` (idempotent, runs at startup)

Note: The rule system no longer computes nova or sustained damage. Those values are passed in as floats from the service layer. The rule system only handles modifier computation, proficiency bonus, and skill bonus calculations.

### Nova and Sustained Damage — Turn Templates

Nova and sustained damage are stored as user-defined turn templates, not computed from structured ability records. Each character has one or more `CharacterCombatTurn` records (`turn_type`: nova | sustained | variant). Each turn contains `CharacterCombatTurnLineItem` records with user-entered `average_damage` values. The service layer sums line items for the **primary** nova and **primary** sustained turns to populate `CharacterCombatProfile`.

The rule system (`DnD55eRuleSystem`) no longer participates in damage calculation. It handles modifier computation, proficiency bonus, and skill bonus only. `nova_damage` and `sustained_damage` are passed into `build_character_combat_profile()` as pre-computed floats.

This design is intentionally rule-system-agnostic: the DM enters the damage math for their specific character build, including conditional combos and multi-action sequences that cannot be expressed as structured ability records without encoding rulebook logic.

**Primary turn rule:** At most one turn per `turn_type` per character can have `is_primary=True`. Only primary turns feed Monster Factory calculations. Enforced at the application layer via `PUT /combat/turns` endpoint (not a DB constraint).

### Three-Layer Data Flow

```
DB tables (character_combat_turn + line_items, character_stats, etc.)
  ↓ character_combat_service.py
  ↓ sums primary turn totals → nova_damage, sustained_damage
  ↓ rule system: build_character_combat_profile(nova_damage, sustained_damage)
  ↓ CharacterCombatProfile (in-memory object used by Monster Factory)
  ↓ GET /campaigns/{id}/combat/party-summary endpoint
  ↓ PartyProfileInput auto-load (Monster Factory wizard Step 1)
```

The service layer (`backend/app/monster_factory/services/character_combat_service.py`) is the only place that touches the database in this pipeline. The rule system layer is pure Python with no DB access.

### Scene Enemy Stat Block Linking

`scene_enemies.saved_encounter_monster_id` is an optional FK to `saved_encounter_monsters.id` (SET NULL on cascade).

When set:
- `GET /scenes/{id}` returns `stat_block_summary: { id, name, hp, ac, is_boss, combat_role_name }` alongside each enemy
- `GET /scenes/{scene_id}/enemies/{enemy_id}/stat-block` returns the full `MonsterStatBlock`
- The scene editor shows a "Stat Block" button per linked enemy
- Enemies are created with this FK by the "Monster Factory" and "Attach Saved Encounter" flows in the scene editor

## Combat Planner

### Glossary

- **Damage Source** — A reusable damage record owned by one character or one monster: one dice expression plus a flat modifier (e.g. "Dagger, 1d4+4"). Edit it once and every turn that uses it updates.
- **Turn** — One creature's damage output for a round, built from entries (a damage source plus a quantity, or a manual custom entry). Characters have nova, sustained, and variant turns; monsters have a standard turn.
- **Round** — A party-level unit used only for budgets. A **nova round** assumes the party uses its nova turns; a **sustained round** assumes sustained turns.
- **Budget terms** — **Combat Budget**: nova rounds, sustained rounds, TPK rounds, and target hit chances for one planned combat. **HP Budget**: total monster HP the party can remove across the planned nova and sustained rounds. **Damage Budget**: total monster damage per round that produces the target rounds to TPK. **TPK Rounds**: how many rounds of monster damage it should take to remove the whole party, if nothing else changed — the input the damage budget is derived from.
- **Planned Combat** — A saved combat: party snapshot, budget, and monster entries. Stored in the existing `saved_encounters` tables; UI and API copy always say "Planned Combat", never "saved encounter".
- **Quickstart Template** — A loadable starting point (composition plus HP and damage shares) that fills in a planned combat. Always editable afterward, never a live link back to the template.
- **Preset** — A named set of default round counts and hit chances (Easy, Medium, Hard, Lethal). Editable per GM profile and per combat.

### Core Formulas

```
damage_source_average = dice_count x (die_size + 1) / 2 + flat_modifier   (or average_override when set)
turn_total             = sum(entry.quantity x damage_source_average)
hp_budget              = (nova_rounds x party_nova) + (sustained_rounds x party_sustained)
damage_budget_per_round = party_total_hp / tpk_rounds
rounds_to_tpk_current  = party_total_hp / monster_damage_per_round
hit_chance (d20 rule system) = clamp((21 - (defense - attack_bonus)) / 20, 0.05, 0.95)
```

Full formula set (including rounds-to-clear, weakest-PC clock, and the kill-order simulation) is in `docs/COMBAT_PLANNER_REWORK.md`'s Core Formulas section. Python is authoritative; TypeScript is a bit-for-bit mirror for the live UI. Both must pass the same shared JSON vector file — never change one without re-running both suites:

| Concern | Python | TypeScript | Shared vectors |
|---|---|---|---|
| Budget/tally/dice math | `backend/app/monster_factory/calculators/budget.py`, `damage_sources.py` | `frontend/src/lib/combatBudget.ts` | `shared/test-vectors/combat_budget.json` |
| Kill-order curve (optional, Task 6.1) | `backend/app/monster_factory/calculators/kill_order.py` | `frontend/src/lib/killOrder.ts` | `shared/test-vectors/kill_order.json` |

Hit chance itself is computed by the rule system class (it's die-specific), not shared code — it never changes the HP or damage budget; it's a separate tool for choosing monster AC and attack bonus.

### Ground Rules

- **No silent recalculation.** Generation only runs on an explicit user action. Edited values are never overwritten (the one exception: a monster's Auto Turn, labeled "Auto" in the UI and pinnable to manual at any time).
- **Budgets are guides.** Over or under budget never blocks saving — show it clearly and neutrally.
- **Single-target math only.** No area or multi-target multipliers.
- **No publisher content.** Seeded names are generic archetypes or public-domain folklore — no stat blocks, spell text, or proprietary creature names.
- **Keep existing table names.** `saved_encounters`, `saved_encounter_monster`, `monster_stat_block`, `encounter_template`, and the turn tables evolved in place rather than being replaced; UI and API copy say "Planned Combat".

### Table Map

- `damage_source` — reusable dice expression, owned by exactly one character or one monster.
- `character_combat_turn` (+ `character_combat_turn_line_item`) — generalized in place to also own monster turns (`monster_stat_block_id`, nullable `character_id`, `turn_type` adds `standard`) rather than a parallel monster-turn table.
- `saved_encounters` — the Planned Combat model: party snapshot, budget fields, status.
- `saved_encounter_monster` — one combat entry; carries the per-combat overrides (`hp_each`, `ac_override`, `attack_bonus_override`, `name_override`, `damage_override`) resolved through `resolve_monster()`.
- `combat_difficulty_preset` — a GM profile's own editable Easy/Medium/Hard/Lethal rows (distinct from the static built-in `Preset` bundles used to seed a whole GM profile).
- `name_suggestion` — reusable monster/damage-source name suggestions, seeded plus per-GM-profile custom entries.

### Deprecated

- `monster_stat_block.actions` (legacy JSON) — superseded by damage sources + the primary standard turn; `legendary_actions`/`lair_actions` stay as plain `{name, description}` text entries (no embedded combat math).
- Legacy GM profile settings (`threat_turns_*`, `target_rounds_*`, action-economy multipliers, both hit-rate tiers, `damage_smoothing`, `hp_smoothing`, `boss_nova_multiplier`) — collapsed under "Legacy Settings (no longer used)" in the GM profile editor, kept only so old profile data isn't silently dropped.
- The old "generate and rebalance" flow — `POST /generate`, `POST /rebalance`, `EncounterWizard`, `GeneratedEncounter`/`GeneratedMonster` and siblings — fully removed. Monster creation now goes through the Planned Combat builder and the quickstart suggestion engine; `GeneratedMonster` (the type) survives only as the D&D Beyond export's input shape.

### Deferred Work

Area and multi-target damage; accuracy factors; healing in the TPK clock; per-character focus fire; a live VTT API (the file-first VTT export already ships a static payload — a running, two-way connection is a separate, later effort); monster tags with effects; tactical (play-aware) balance modes.

### Extension Points for Deferred Work

- `resolve_monster()`'s library → tag → override layering (`backend/app/monster_factory/calculators/resolve_monster.py`) — the tag layer is an intentional no-op today.
- `balance_mode` and `model_adjustments` on a planned combat (only `white_box` exists today; adjustments are neutral by default).
- `baseline_ac` on a planned combat.
- Normalized tag slugs on `monster_stat_block.tags` (via `normalize_tag()`).
- `usage_type` on damage sources (`at_will | recharge | limited | reaction | legendary | lair`).
- The "Designed-For Future Work" section of `docs/COMBAT_PLANNER_REWORK.md`, which documents the planned effect shapes and tactical-mode design in full.

## Build Files

- Monster Factory build instructions: `docs/MONSTER_FACTORY_BUILD.md` — All tasks complete.
- Combat update build instructions: `docs/COMBAT_UPDATE.md` — All tasks complete.
- Combat damage refactor: `docs/COMBAT_DAMAGE_REFACTOR.md` — All tasks complete.
- Combat planner rework: @docs/COMBAT_PLANNER_REWORK.md. All tasks complete.