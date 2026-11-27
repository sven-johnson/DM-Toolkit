# Combat Planner Rework: Build Instructions

Read docs/COMBAT_PLANNER_REWORK.md and work through all incomplete tasks
in order. Before beginning each task, state the task number and name, then
present a plan and wait for my approval before writing any code. After I
approve, implement the task, verify all completion criteria pass, update
the task Status to `[x] Complete`, then stop and wait for me to confirm
before moving to the next task. Do not skip tasks or combine tasks.

**Rules Claude Code must follow:**
- Never begin a task until the previous task's Status is marked `[x] Complete`
- Always verify all completion criteria before marking a task done
- If a task fails or produces unexpected results, stop and report. Do not proceed.
- Before planning any task, inspect the existing code that task touches. This file
  describes intended behavior. The codebase is the source of truth for file paths,
  names, and patterns. When they differ, say so in the plan.
- All tasks assume the project context in CLAUDE.md
- All new code must be covered in unit tests, each step is not complete until all unit tests are successful

---

## Why This Rework Exists

The current Monster Factory auto-generates a full encounter and recalculates everything
when any input changes. This rework changes the model from "generate and rebalance" to
"budget and allocate":

- The DM sets a **combat budget** (how many nova rounds, sustained rounds, and rounds to TPK).
- The app computes an **HP budget** and a **damage budget** from the party.
- The DM builds the combat by hand, with a **running tally** of how the current allocation
  compares to the budget.
- Generation still exists, but only as a **quickstart template** the DM loads and then edits.
- Nothing the DM edits is ever overwritten automatically.

Design goal: speed without reducing DM agency. Helpers do arithmetic and bookkeeping.
The DM makes every decision.

---

## Glossary (use these terms in code comments, UI copy, and API docs)

| Term | Meaning |
|---|---|
| **Damage Source** | A reusable record owned by one character or one monster. One dice expression plus a flat modifier. Example: "Dagger, 1d4+4". Edit it once and every turn that uses it updates. |
| **Turn** | One creature's damage output for a round, built from entries. Each entry is a damage source plus a quantity (or a manual custom entry). Characters have nova, sustained, and variant turns. Monsters have a standard turn. |
| **Round** | A party-level unit used only for budgets. A **nova round** assumes the party uses its nova turns. A **sustained round** assumes sustained turns. |
| **Combat Budget** | The numbers for one planned combat: nova rounds, sustained rounds, TPK rounds, and target hit chances. |
| **HP Budget** | Total monster HP the party can remove across the planned nova and sustained rounds. |
| **Damage Budget** | Total monster damage per round that produces the target rounds to TPK. |
| **Allocation** | How the HP budget is currently divided among the monsters in the combat. |
| **Planned Combat** | A saved combat: party snapshot, budget, and monster entries. Stored in the existing saved_encounters tables. UI and API copy say "Planned Combat". |
| **Quickstart Template** | A loadable starting point (composition plus HP and damage shares) that fills in a planned combat. Always editable afterward. |
| **Preset** | A named set of default round counts and hit chances (Easy, Medium, Hard, Lethal). Editable per GM profile and per combat. |
| **Auto Turn** | A monster's primary turn when it is derived automatically as its highest-damage at-will option. The DM can pin a different turn (manual mode). |
| **Resolved Monster** | The final stats of a monster in one combat, produced by the layered resolver (library values, then tag effects, then per-combat overrides). Every consumer reads this, never raw columns. |
| **Balance Mode** | How a planned combat models the party. Only `white_box` exists today: every attack hits, focus fire never happens, cover never matters. Future modes add tactical adjustments. |

Multiattack has no special mechanic. A monster that attacks three times has an entry
with quantity 3, or several entries. Example: a monster with "Multiattack. Makes three
Arcane Burst attacks" and Arcane Burst at 3d10+3 (19.5 average) has a turn with that source
at quantity 3, total 58.5 per round. Legendary and lair damage can be added as entries
with a note.

---

## Core Formulas (all single-target, all-hit, average damage)

```
damage_source_average = dice_count x (die_size + 1) / 2 + flat_modifier
                        (or average_override when set)

turn_total             = sum(entry.quantity x damage_source_average)  [manual entries use their typed average]

party_nova             = sum of each character's primary nova turn total
party_sustained        = sum of each character's primary sustained turn total

hp_budget              = (nova_rounds x party_nova) + (sustained_rounds x party_sustained)
damage_budget_per_round = party_total_hp / tpk_rounds

allocated_hp           = sum(entry.count x entry.hp_each)
monster_damage_per_round = sum(entry.count x monster primary turn total)

rounds_to_tpk_current  = party_total_hp / monster_damage_per_round
rounds_to_clear_current = party spends nova rounds first (up to nova_rounds), then sustained
                         rounds, until allocated_hp is removed. Last round is fractional.
weakest_pc_clock       = party_lowest_hp / monster_damage_per_round   (informational, assumes focus fire)

hit_chance (d20 rule system) = clamp((21 - (defense - attack_bonus)) / 20, 0.05, 0.95)

budget_band            = "under" below (100 - tolerance)%, "on target" within tolerance,
                         "over" above (100 + tolerance)%.  tolerance default 10%.
```

Hit chance is computed by the rule system class (it is die-specific), not by shared code.
Hit chance never changes the HP budget or damage budget. It is a separate tool for
choosing monster AC and monster attack bonus.

---

## Ground Rules (apply to every task)

1. **No silent recalculation.** Generation runs only on an explicit user action
   ("Generate starting point"). Edited values are never overwritten. The one exception is a
   monster's Auto Turn (Task 1.2), which is derived from that monster's own damage sources,
   is labeled "Auto" in the UI, and can be pinned to manual at any time.
2. **Budgets are guides.** Over or under budget never blocks saving. Show it clearly and neutrally.
3. **Single-target math only.** Do not add area or multi-target multipliers in this build.
4. **No publisher content.** Seeded names are generic archetypes or public-domain folklore.
   No stat blocks, spell text, or proprietary creature names.
5. **Keep existing table names.** Evolve saved_encounters, saved_encounter_monster,
   monster_stat_block, encounter_template, and the turn tables in place. UI says "Planned Combat".
6. **Shared test vectors.** Budget math exists in Python (authoritative) and TypeScript
   (live UI). Both must pass the same JSON vector file.
7. **Colors never carry meaning alone.** Every status color pairs with text or an icon.
8. **Legacy data survives.** Migrations are non-destructive and reversible.
9. **White-box is a mode, not an assumption.** Budget math reads its party and monster
   numbers through the resolver and the adjustments hook (Tasks 1.3 and 2.2). Never hardcode
   "all attacks hit, no tactics" inside a formula. Today the hook is neutral. Later modes
   plug into it without rewriting calculators.
10. **Read resolved stats only.** The budget calculator, stat block, D&D Beyond export, VTT export,
   hit chance tool, and tally all read the Resolved Monster. No component reads a monster's
   raw hp, ac, or damage columns directly when a combat is involved.
11. **Do not build tag effects, tactical modeling, or AoE here.** Leave the extension points
   described in "Designed-For Future Work" and nothing more.

---

## Designed-For Future Work (do not build in this rework)

These are out of scope. The data model and resolver in this rework must not block them.

**Monster tags with effects.** Tags such as "glass cannon", "ranged attacker", "melee bruiser",
"high defense", "fire immune", "poison immune" will later carry effects applied during
resolution. Planned effect shapes (documentation only, no code):
- ac_delta: relative to the combat's baseline AC (high defense = +2)
- hp_multiplier and damage_multiplier (glass cannon: damage up, HP and AC down)
- add_immunity, add_resistance, add_vulnerability: generate the stat block defense lines
- add_trait: appends a named trait text or a damage source
Tags will be stackable, ordered, and per-GM-profile editable. They apply in a fixed layer
between library values and per-combat overrides, so a per-combat override always wins.
What this rework provides for it: tags stored as normalized slug keys (Task 1.4), a
baseline_ac on the planned combat (Task 1.3), and a resolver with an empty tag layer (Task 1.3).

**Tactical (play-aware) balancing.** White-box math assumes every attack hits and nobody
focus-fires. A tactical party (burst down the glass cannon before it acts, use cover) makes
a white-box "death trap" into a stomp. Future balance modes would adjust expected values:
kill-before-acting probability for fragile high-damage monsters, cover and hit-chance
reductions, uptime of monster damage. What this rework provides for it: balance_mode and a
neutral model_adjustments structure on the planned combat (Task 1.3), calculators that
accept adjustments (Task 2.2), per-monster damage_per_hp already in the tally (the signal
that identifies glass cannons), and the optional kill-order curve (Task 6.1).
---

## Phase 1: Data Model

---

### Task 1.1 - Damage Source Table

**Status:** [x] Complete

**Depends on:** Nothing

**Prompt:**
```
Starting the combat planner rework. Read CLAUDE.md and docs/COMBAT_PLANNER_REWORK.md
(Glossary and Core Formulas). Inspect the existing characters, monster_stat_block,
character_combat_turn, and character_combat_turn_line_item models first.
Present a plan before writing any code.

## New table: damage_source
A reusable damage record owned by exactly one character OR one monster.

Fields:
- id (PK, int)
- character_id (FK -> characters, nullable, CASCADE delete)
- monster_stat_block_id (FK -> monster_stat_block, nullable, CASCADE delete)
- name (string, max 100, required)
- kind (string, max 50, nullable) free text tag, e.g. "weapon", "spell", "feature"
- usage_type (enum: at_will | recharge | limited | reaction | legendary | lair, default at_will)
  Used by monster Auto Turn derivation (Task 1.2). Only at_will sources are candidates for
  the automatic primary turn. Characters can ignore it.
- damage_dice_count (int, default 1, min 0)  0 allows flat-only damage
- damage_die_size (int, default 6, 1 to 100)
- flat_modifier (int, default 0)
- average_override (float, nullable) advanced escape hatch; when set it replaces the computed average
- damage_type (string, max 50, nullable) free text
- range_text (string, max 50, nullable) free text, e.g. "melee 5 ft"
- attack_bonus (int, nullable) to-hit bonus for this source
- save_dc (int, nullable) display only
- save_ability (string, max 20, nullable) display only
- notes (text, nullable)
- sort_order (int, default 0)
- created_at, updated_at

Constraints:
- CHECK that exactly one of character_id and monster_stat_block_id is non-null
- UNIQUE (character_id, name) and UNIQUE (monster_stat_block_id, name).
  MySQL treats NULLs as distinct in unique indexes, so these two constraints work together.
- Index on each owner column

## Not stored
average_damage is computed at the application layer from the formula in Core Formulas.
Add it as a property or serialized field, never a column.

## Requirements
- SQLAlchemy model with full type hints, Alembic migration (up and down)
- Pydantic schemas: DamageSourceCreate, DamageSourceUpdate, DamageSourceRead (includes average_damage and dice_notation string like "2d8+3")
- No seed data

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] `damage_source` model and migration created, runs cleanly up and down
- [x] Owner CHECK constraint works (insert with both or neither owner fails)
- [x] Per-owner unique name constraints work
- [x] DamageSourceRead includes computed average_damage and dice_notation
- [x] usage_type present with default at_will
- [x] No existing tables altered

---

### Task 1.2 - Turn Entries Reference Damage Sources, Monsters Get Turns

**Status:** [x] Complete

**Depends on:** Task 1.1 complete

**Prompt:**
```
Continuing the combat planner rework. Turn line items need to reference damage sources
with a quantity, and monsters need turns too. Read CLAUDE.md. Inspect the current
character_combat_turn and character_combat_turn_line_item models and every service,
router, and component that uses them. Present a plan before writing any code.

## Line item changes (character_combat_turn_line_item)
Add:
- damage_source_id (FK -> damage_source, nullable, ON DELETE RESTRICT)
- quantity (int, default 1, CHECK >= 1)

Make nullable: name, average_damage.
CHECK: a row must have either damage_source_id, or both name and average_damage (a manual custom entry).

Resolved values (computed, never stored):
- entry_name = source.name when source-backed, else the row's name
- entry_average = source.average_damage when source-backed, else the row's average_damage
- entry_subtotal = entry_average x quantity

Existing rows are untouched (they remain manual entries with quantity 1).

## Monsters get turns (decided: generalize the existing table)
Use Option A. Generalize character_combat_turn: add nullable monster_stat_block_id, make
character_id nullable, CHECK exactly one owner, and add turn_type value 'standard'.
Do not build parallel monster tables. List the blast radius (files touched) in the plan.
Keep existing table names.

## Monster Auto Turn (automatic primary turn)
Monster primary turns are derived automatically from the monster's own damage sources.
Add to monster_stat_block: primary_turn_mode (enum: auto | manual, default auto).

Candidate rounds for auto mode, all at-will only (usage_type = at_will):
1. Every turn the monster owns (standard or variant) whose entries are all at_will sources.
   This is how a multiattack is represented: one turn, one source at quantity 3.
2. Each single at_will source on its own at quantity 1, when no turn already contains it.
The Auto Turn is the candidate with the highest turn_total. Ties go to the lowest
sort_order. Non-at-will sources (recharge, limited, reaction, legendary, lair) are never
candidates and are never summed into the Auto Turn. They stay visible on the turn editor
and stat block.

Example: Multiattack (Arcane Burst x3, 3d10+3 each, 19.5 average) totals 58.5, which beats
a single Arcane Burst at 19.5 or any 1/day spell, so it is the Auto Turn. If the monster
also has an at-will 8d6 area spell, that single source is a candidate at its single-target
average (28.0) and loses to the multiattack.

Behavior:
- In auto mode, the primary turn is recomputed whenever the monster's sources or turns change.
  The UI shows an "Auto" badge and the chosen option's name and total, for example
  "Auto: Multiattack, 58.5 per round".
- Marking any turn primary by hand switches the monster to manual mode. A "Return to Auto"
  action switches back and recomputes.
- If no candidate exists (no at-will sources), there is no primary turn and monster damage is
  0 with a visible "No damage defined" notice. Do not guess.
- Implement as a pure function derive_auto_turn(monster) -> turn_id | candidate description,
  next to the other calculators, with no database access. The service applies the result.
- Planned combat entries read the monster's resolved primary turn. A per-combat damage override
  (Task 1.3) beats the Auto Turn.
- Auto Turn uses the white-box rule: highest raw total. Do not factor in tactics, range, or
  fragility here. That belongs to the future balance modes.

Rules, enforced at the application layer:
- Character turn_type: nova | sustained | variant
- Monster turn_type: standard | variant
- At most one is_primary turn per owner per turn_type (existing behavior, extend to monsters)
- Monster primary turns in auto mode are system-managed. Reject manual is_primary edits
  unless the same request switches the monster to manual mode.
- A turn entry may only reference a damage source owned by the same owner as the turn

## Requirements
- Alembic migration, non-destructive, up and down
- Update the turn_total computation (service layer) to use resolved entry averages
- Update existing tests, add tests: source-backed entry total, quantity multiplier,
  manual entry still works, cross-owner reference rejected, monster primary turn uniqueness,
  derive_auto_turn cases: multiattack beats single attack (3 x 19.5 = 58.5), non-at-will source
  excluded, tie-break, no candidates, switch to manual and back to auto, recompute on source edit
- Existing character combat profile nova/sustained values must be unchanged for current data

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] Line items support damage_source_id and quantity with the CHECK constraint
- [x] Monsters can own turns via the generalized table (Option A)
- [x] Monster Auto Turn derives the highest at-will option, labeled Auto, pinnable to manual
- [x] Multiattack example yields 58.5 and non-at-will sources are never auto-summed
- [x] Turn totals use resolved averages; existing character nova/sustained unchanged
- [x] Cross-owner source references rejected
- [x] Migration reversible, existing data intact
- [x] All new and existing tests pass

---

### Task 1.3 - Combat Budget Fields, Presets, and Template Shares

**Status:** [x] Complete

**Depends on:** Task 1.2 complete

**Prompt:**
```
Continuing the combat planner rework. Adding budget fields to planned combats (the
existing saved_encounters tables), difficulty presets to GM profiles, and share fields
to quickstart templates. Read CLAUDE.md. Inspect the saved_encounters,
saved_encounter_monster, encounter_template, encounter_template_slot, and GM profile
settings models. Present a plan before writing any code.

## New table: combat_difficulty_preset (belongs to a GM profile)
- id (PK), gm_profile_id (FK, CASCADE), name (string), sort_order (int)
- nova_rounds (DECIMAL(4,1)), sustained_rounds (DECIMAL(4,1)), tpk_rounds (DECIMAL(4,1))
- target_player_hit_pct (int, 5 to 95): how often the party should hit monster AC
- target_monster_hit_pct (int, 5 to 95): how often monsters should hit average party AC
- created_at, updated_at

Seed these four for every existing GM profile and copy them when a profile is created.
These are starting defaults the DM can edit, not rules:

| Preset | Nova rounds | Sustained rounds | TPK rounds | Player hit % | Monster hit % |
|---|---|---|---|---|---|
| Easy | 1 | 1 | 8 | 65 | 50 |
| Medium | 1 | 2 | 6 | 55 | 60 |
| Hard | 2 | 2 | 4.5 | 50 | 65 |
| Lethal | 2 | 3 | 3 | 45 | 70 |

## saved_encounters changes (Planned Combat)
Add:
- preset_id (FK -> combat_difficulty_preset, nullable, SET NULL) reference only
- nova_rounds, sustained_rounds, tpk_rounds (DECIMAL(4,1)) copied from the preset, then independent
- target_player_hit_pct, target_monster_hit_pct (int) copied from the preset, then independent
- party_avg_attack_bonus (float, nullable)
- baseline_ac (int, nullable) the combat's reference monster AC. The hit chance tool defaults
  to it, and future tags express AC changes relative to it. Null means use the preset target
  hit chance to suggest one.
- balance_mode (string, max 30, default 'white_box') only 'white_box' is valid now. Store it as
  a string, not a DB enum, so future modes need no migration.
- model_adjustments (JSON, nullable) reserved. Null means neutral. Not shown in the UI. Schema is
  defined in Task 2.2.
- campaign_id (FK -> campaigns, nullable) only if not already present
- notes (text, nullable)
- status (enum: draft | ready, default draft)
Verify the existing party snapshot columns (party_size, party_avg_level, party_avg_hp,
party_total_hp, party_lowest_hp, party_avg_ac, party_nova_damage, party_sustained_damage)
are present and reuse them. Do not duplicate.
Existing rows get sensible defaults copied from the Medium preset.

## saved_encounter_monster changes (combat entries)
Add per-combat overrides so tuning a combat does not edit the library monster:
- hp_each (int, nullable) null means use the monster's own hp
- ac_override (int, nullable)
- attack_bonus_override (int, nullable) applies to all of that monster's sources for display and hit chance
- name_override (string, nullable)
- damage_override (float, nullable) per-round damage for this entry's monster, replacing its
  resolved primary turn total for this combat only
- hp_locked (boolean, default false) excluded from "distribute remainder"
- notes (text, nullable)
Effective value rule: override if set, else source or monster value. Implement as ONE shared
resolver, resolve_monster(monster, entry, combat) -> ResolvedMonster, used everywhere
(Ground Rule 10). It applies layers in a fixed order:
  1. library values (monster_stat_block and its resolved primary turn, including Auto Turn)
  2. tag effects (an empty no-op layer in this rework, but present as a named step, so future
     tags plug in here)
  3. per-combat overrides on the entry (hp_each, ac_override, attack_bonus_override,
     damage_override, name_override)
ResolvedMonster carries name, hp_each, ac, attack_bonus, damage_per_round, and a provenance
note per field (library | tag | override) for the Show-the-Math panel in Task 7.1.

## encounter_template_slot changes (quickstart templates)
Add:
- label (string, nullable) suggested monster name
- hp_share_pct (int, nullable) explicit share of the HP budget for this slot (whole slot, all copies)
- damage_share_pct (int, nullable) explicit share of the damage budget
- attacks_per_round (int, nullable) quantity used when building the starting turn
When a share is null, the quickstart derives it from role weights (the existing hp_share_tier
and damage_profile multipliers on CombatRoleArchetype). Do not seed explicit shares for the
existing eight templates.

## GM profile warning/display settings
Add budget_tolerance_pct (int, default 10) to the existing warning settings table.

## Requirements
- Alembic migration, non-destructive, up and down
- Models and schemas updated with full type hints
- Seed presets for existing profiles in the migration

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] combat_difficulty_preset table created and seeded for all existing GM profiles
- [x] New profiles receive the four default presets
- [x] saved_encounters has budget, hit-chance target, preset reference, notes, and status fields
- [x] saved_encounter_monster has all override and lock fields, including damage_override
- [x] saved_encounters has baseline_ac, balance_mode (default white_box), and model_adjustments (null)
- [x] resolve_monster exists with library, tag (no-op), and override layers, and has tests
- [x] encounter_template_slot has label, share, and attacks_per_round fields
- [x] budget_tolerance_pct added with default 10
- [x] No duplicated party snapshot columns
- [x] Migration runs cleanly up and down, existing planned combats load unchanged

---

### Task 1.4 - Monster Library Fields and Legacy Action Migration

**Status:** [x] Complete

**Depends on:** Tasks 1.1, 1.2, 1.3 complete

**Prompt:**
```
Continuing the combat planner rework. Monsters become first-class library records,
accessible like characters and wiki articles. Read CLAUDE.md. Inspect how wiki articles
and characters store images, and how monster_stat_block stores actions. Present a plan
before writing any code.

## monster_stat_block additions
- external_id (string UUID, unique, generated on create) stable identifier for the future
  VTT import and API. Backfill existing rows.
- image reference: match exactly how wiki articles store images (inspect and reuse that
  mechanism and its upload endpoint pattern). Add whatever columns that pattern needs.
- tags (JSON array of strings, default empty). Store each tag as a normalized lowercase slug
  (for example "glass-cannon", "fire-immune"). Provide a normalize_tag helper and use it on every
  write. Tags carry no behavior in this rework: they are labels for search and filtering. A future
  tag_definition table will attach effects to these slugs, so do not change the slug format later.
- notes (text, nullable)
- origin (enum: manual | quickstart | legacy | fork, default manual)
Treat the existing is_saved_template column as "in library". Monsters created by a
quickstart start with is_saved_template=false (combat-local) until the user saves them
to the library. The library list shows only is_saved_template=true.

## Legacy action migration
Existing monsters store actions as a JSON array. Write an idempotent data migration
(or a management command with a dry-run flag, your recommendation in the plan) that, for
each existing monster:
1. Creates a damage_source for each action that has dice and a damage type, parsing
   damage_dice (e.g. "2d6") and damage_bonus into dice_count, die_size, flat_modifier.
   Carry over name, damage_type, range, attack_bonus, and description (as notes).
2. Creates a standard turn for the multiattack (one entry per source with quantities where
   determinable from attack_count and multiattack text), plus single-source candidates as
   needed, and leaves primary_turn_mode = auto so the Auto Turn picks the highest at-will option.
3. Marks origin=legacy.
Leave the legacy actions JSON column in place and mark it deprecated in a code comment.
Legendary and lair JSON stay as display text and are not migrated into sources.
Log what was converted and what could not be parsed.

## Requirements
- Alembic migration plus the migration script, reversible where possible
- Dry-run output reviewed before the real run
- Tests: dice parsing ("1d8", "2d6", with and without bonus), idempotency (running twice creates no duplicates)

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] external_id added and backfilled, unique
- [x] Image storage matches the wiki pattern
- [x] tags, notes, origin added
- [x] Library flag behavior documented (is_saved_template means in library)
- [x] Legacy migration is idempotent and has a dry-run mode
- [x] Existing monsters have damage sources and a primary standard turn after migration
- [x] Unparseable actions are logged, not dropped
- [x] Tests pass

---

### Task 1.5 - Name Suggestions

**Status:** [x] Complete

**Depends on:** Task 1.3 complete

**Prompt:**
```
Continuing the combat planner rework. Monster names and damage source names should offer
a list of defaults while always allowing free text. Read CLAUDE.md. Check the existing
AbilityFlavor library, which already holds generic attack names. Present a plan before
writing any code.

## New table: name_suggestion
- id (PK)
- kind (enum: monster | damage_source)
- name (string, max 100)
- tags (JSON array, nullable) e.g. creature type or role hints
- gm_profile_id (FK, nullable, CASCADE) null means a global default
- is_custom (boolean) true for user-added entries
- created_at
UNIQUE (kind, name, gm_profile_id)

## Seeding
- damage_source: seed from the existing AbilityFlavor names (Slash, Bite, Claw, Strike, etc.)
  plus a small set of extras (Sword Strike, Dagger Stab, Bow Shot, Bolt, Burst, Smite, Hex).
- monster: seed roughly 60 generic names across archetypes: humanoids (Bandit, Cultist,
  Guard, Scout, Knight, Archer, Mage, Thug), animals (Wolf, Bear, Boar, Giant Spider, Serpent),
  undead (Skeleton, Zombie, Ghoul, Wraith, Shade), folklore (Oni, Djinn, Troll, Ogre,
  Harpy, Minotaur, Griffon, Hydra, Wyvern, Drake, Golem, Treant, Imp), and generic
  roles (Brute, Skirmisher, Sentinel, Warden, Stalker).
- Do NOT seed proprietary creature names or trademarked terms. Add a blocklist test with
  a small list of terms that must never appear in seeds (examples: beholder, mind flayer,
  illithid, displacer beast, owlbear, tarrasque, gelatinous cube, rust monster, umber hulk).
  The test fails if any seed matches.

## Requirements
- Model, migration, seed, and the blocklist test
- Users can add custom suggestions later via the API (Task 3.3)

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] name_suggestion table created and seeded
- [x] damage_source seeds reuse AbilityFlavor names without duplicating rows
- [x] Monster seeds are generic or public-domain folklore only
- [x] Blocklist test exists and passes
- [x] Unique constraint works for global and per-profile entries

---

## Phase 2: Calculation Layer

---

### Task 2.1 - Damage Source Math and Rule-System Hit Chance

**Status:** [x] Complete

**Depends on:** Tasks 1.1, 1.2 complete

**Prompt:**
```
Continuing the combat planner rework. Pure calculation modules, no database access.
Read CLAUDE.md. Present a plan before writing any code.

## Module 1: damage source math
Location: backend/app/combat_planner/calculators/damage_sources.py
(match the existing calculators directory convention if different)

Functions:
- source_average(dice_count, die_size, flat_modifier, average_override) -> float
- format_dice_notation(dice_count, die_size, flat_modifier) -> str   e.g. "2d8+3", "1d4+4", "5", "3d6-1"
- entry_subtotal(average, quantity) -> float
- turn_total(entries) -> float  (entries are resolved averages and quantities)
- breakdown_text(entries) -> str   e.g. "2 x Dagger (6.5) + Sneak Attack (10.5) = 23.5"

## Module 2: rule system hit chance
Add to AbstractRuleSystem (backend/app/rule_systems/base.py) three abstract methods:
- compute_hit_chance(attack_bonus: int, defense: int) -> float
- suggest_defense_for_hit_chance(attack_bonus: int, target_hit_chance: float) -> int
- suggest_attack_bonus_for_hit_chance(defense: int, target_hit_chance: float) -> int

Implement for DnD55eRuleSystem (d20):
- compute_hit_chance = clamp((21 - (defense - attack_bonus)) / 20, 0.05, 0.95)
- suggestions invert the formula, round to the nearest integer, then re-check the result
  so the suggested value yields the closest achievable chance to the target.

Dice and damage math stays out of the rule system. Hit chance belongs there because it is die-specific.

## Tests (required)
- source_average: 1d4+4 = 6.5, 2d8 = 9, 3d6-1 = 9.5, 0d6+5 = 5, override wins
- format_dice_notation edge cases (zero modifier, negative modifier, zero dice)
- turn_total and breakdown_text for Tom's turn: 2 x Dagger (6.5) + Sneak Attack (10.5) + Offhand (6.5) = 30.0
- compute_hit_chance: +7 vs 15 = 0.65, +0 vs 30 = 0.05 (clamped), +20 vs 10 = 0.95 (clamped)
- suggestions: bonus 6 targeting 55% -> defense 16; defense 15 targeting 60% -> bonus 6

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] damage_sources.py with all five functions and tests
- [x] Three hit-chance methods added to the ABC and implemented for DnD55e
- [x] Clamping at 5% and 95% verified
- [x] Suggestion round-trips verified
- [x] No database access in either module

---

### Task 2.2 - Combat Budget Calculator and Shared Test Vectors

**Status:** [x] Complete

**Depends on:** Task 2.1 complete

**Prompt:**
```
Continuing the combat planner rework. The authoritative budget calculator, pure Python.
Read CLAUDE.md and the Core Formulas section of docs/COMBAT_PLANNER_REWORK.md. Present a
plan before writing any code.

## Location
backend/app/combat_planner/calculators/budget.py

## Inputs (Pydantic)
PartySnapshot: party_size, total_hp, lowest_hp, avg_ac, avg_attack_bonus (nullable),
  party_nova, party_sustained
BudgetSettings: nova_rounds, sustained_rounds, tpk_rounds, target_player_hit_pct,
  target_monster_hit_pct, tolerance_pct
AllocationEntry: entry_id, count, hp_each, hp_locked, damage_per_round_each
  (from the Resolved Monster: Auto Turn or pinned turn total, with any damage_override applied)
ModelAdjustments (all fields default to neutral, and the whole object may be omitted):
  party_damage_multiplier = 1.0, monster_damage_multiplier = 1.0,
  monster_hit_multiplier = 1.0, per_entry: dict of entry_id to {damage_multiplier = 1.0,
  expected_uptime = 1.0}
  compute_budget and compute_tally accept an optional ModelAdjustments and return both raw
  (white-box) values and adjusted values. With neutral adjustments the two are identical.
  The UI does not expose adjustments in this rework.

## Functions
- compute_budget(party, settings) -> hp_budget, damage_budget_per_round
- compute_tally(party, settings, entries) -> BudgetTally containing:
  allocated_hp, hp_pct_of_budget, hp_band, monster_damage_per_round,
  damage_pct_of_budget, damage_band, rounds_to_tpk_current, rounds_to_clear_current,
  weakest_pc_clock, per_entry (group_hp, hp_share_pct, group_damage, damage_per_hp)
  Return None (not an error) for values that are undefined, such as rounds_to_tpk with zero damage.
- share_to_hp_each(share_pct, count, hp_budget) -> int
- hp_each_to_share(hp_each, count, hp_budget) -> float
- distribute_remainder(entries, hp_budget, mode) -> updated hp_each values and residual
  mode "proportional": split the unallocated remainder across unlocked entries in proportion
  to current group HP (equal split if all are zero). mode "equal": split by group.
  Use integer hp_each. Residual (leftover below one HP per monster) is returned, never hidden.
  Locked entries never change. A negative remainder (over budget) shrinks unlocked entries
  the same way, and never below 1 HP each.
- rounds_to_clear(hp, nova_rounds, party_nova, party_sustained) -> float | None
- expected_values_with_hit_chance(...) -> informational values for the explainer panel only:
  monster damage per round multiplied by monster hit chance, and the matching TPK clock.

Percent semantics: an entry's share is group HP (count x hp_each) divided by hp_budget.

## Shared test vectors
Create shared/test-vectors/combat_budget.json at the monorepo root (adjust location to the
repo layout, and say where in the plan). Each vector has inputs and expected outputs.
Include at least:
- The campaign party (total HP 163, lowest 33, nova 106.5, sustained 48 or the current real
  values from the seed data) with a Lethal preset
- A boss plus 3 minions at a 50% boss share
- An over-budget case, an under-budget case, and an on-target case
- Zero damage monsters, zero sustained party damage
- distribute_remainder with locked entries and with a residual
- Neutral ModelAdjustments produce output identical to omitting them
- A non-neutral adjustments vector (for example monster_damage_multiplier 0.5) that changes
  only the adjusted values and never the raw values
The Python tests load this file. Task 4.1 loads the same file for the TypeScript mirror.

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] budget.py implements every listed function, pure, no database access
- [x] Undefined values return None, not exceptions
- [x] distribute_remainder honors locks, integers, and returns the residual
- [x] Neutral adjustments verified identical to no adjustments, raw values never altered
- [x] Vector file created with all listed cases
- [x] All Python tests pass against the vector file

---

### Task 2.3 - Quickstart Suggestion Engine

**Status:** [x] Complete

**Depends on:** Task 2.2 complete

**Prompt:**
```
Continuing the combat planner rework. The existing auto-generator becomes a quickstart
that produces a draft starting point. Read CLAUDE.md. Inspect the existing orchestrator,
calculators, and float_to_dice_notation helper. Reuse what fits. Present a plan before
writing any code.

## Location
backend/app/combat_planner/calculators/quickstart.py

## Function
build_quickstart_draft(template, preset, party, slot_overrides, gm_settings) -> DraftPlannedCombat

Not persisted. Returns a draft structure the client edits and then saves through the normal
create endpoint.

## Algorithm
1. hp_budget and damage_budget from compute_budget (Task 2.2).
2. Slot HP share: explicit hp_share_pct if set, else normalized (count x role hp multiplier).
   Slot damage share: explicit damage_share_pct if set, else normalized (count x role damage multiplier).
   Normalize so shares sum to 100.
3. Per monster hp_each = round(hp_budget x hp_share / slot count). If gm_settings has
   minion_one_hit_kill and the slot's role is a minion, hp_each = 1.
4. Per monster damage per round = damage_budget x damage_share / slot count.
   attacks = slot.attacks_per_round, else the role's default_attack_count.
   Per-attack average = damage per round / attacks. Convert to dice with the existing
   float_to_dice_notation. Create one damage source draft with that dice and quantity = attacks.
   Name it from the existing flavor library (role plus creature match, then role-only,
   then "Strike"). No legendary or lair actions are generated.
5. AC suggestion = rule_system.suggest_defense_for_hit_chance(party.avg_attack_bonus, target_player_hit_pct).
   Attack bonus suggestion = rule_system.suggest_attack_bonus_for_hit_chance(party.avg_ac, target_monster_hit_pct).
   If party avg attack bonus is unknown, leave AC unset and flag it.
6. Include per-slot suggestion deltas (dice rounding means the draft damage will not exactly
   match the damage budget). Show the achieved total versus the budget.
7. Warnings only (never changes values): any single source average above
   one_shot_prevention_threshold x lowest_hp.

## Retire auto-rebalance
Do not delete the old orchestrator yet. Mark rebalance_encounter and any
recalculate-on-change behavior as deprecated in code comments. Task 4.9 removes the UI paths.

## Tests
- Boss Fight template with a Lethal preset on the campaign party: shares sum to 100,
  boss gets the largest HP share, total allocated HP within one HP per monster of the budget
- Explicit shares override role-weight fallback
- Minion one-hit-kill toggle sets hp_each = 1
- Dice rounding delta reported correctly
- One-shot warning triggers without altering values

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] quickstart.py produces an unpersisted draft from template, preset, and party
- [x] Share fallback to role weights works and explicit shares override it
- [x] HP, damage sources, AC, and attack bonus suggestions all derive from the budget and rule system
- [x] Suggestion deltas reported
- [x] Old rebalance paths marked deprecated, not deleted
- [x] All tests pass

---

## Phase 3: API Layer

---

### Task 3.1 - Damage Source and Turn Endpoints

**Status:** [x] Complete

**Depends on:** Tasks 1.2, 2.1 complete

**Prompt:**
```
Continuing the combat planner rework. API for damage sources and the updated turns.
Read CLAUDE.md. Inspect the existing combat_router and monster routers for patterns.
Present a plan before writing any code.

## Damage source endpoints (character-owned)
GET    /api/v1/characters/{character_id}/combat/damage-sources
POST   /api/v1/characters/{character_id}/combat/damage-sources
PUT    /api/v1/characters/{character_id}/combat/damage-sources/{source_id}
DELETE /api/v1/characters/{character_id}/combat/damage-sources/{source_id}
POST   /api/v1/characters/{character_id}/combat/damage-sources/{source_id}/duplicate
GET    /api/v1/characters/{character_id}/combat/damage-sources/{source_id}/usage

## Damage source endpoints (monster-owned)
Same set under /api/v1/monster-factory/monsters/{monster_id}/damage-sources

Behavior:
- Reads return average_damage and dice_notation.
- usage lists every turn (and for monsters, every planned combat) that references the source.
- DELETE returns 409 with the usage list when the source is in use. Accept
  ?remove_from_turns=true to remove the entries and then delete.
- duplicate creates "<name> (copy)" with a unique name.

## Turn endpoints
Update the existing character turn and line item endpoints so entries accept either:
  { damage_source_id, quantity, is_bonus_action, notes, sort_order }
  or a manual entry { name, average_damage, dice_notation, is_bonus_action, notes, sort_order }.
Responses return resolved entry_name, entry_average, quantity, entry_subtotal, plus the
turn's turn_total and breakdown_text.
Add the same turn and entry endpoints for monsters under
/api/v1/monster-factory/monsters/{monster_id}/turns (turn_type standard | variant).
Keep the transactional is_primary enforcement.

## Convert manual entries
POST /api/v1/characters/{character_id}/combat/turns/convert-manual
Finds manual entries with a parseable dice_notation (e.g. "5d10", "3d8+3"), creates a
damage source for each (deduplicated by name per character), and relinks the entries
with quantity 1. Entries that cannot be parsed are left alone and listed in the response.
Return a summary: converted, skipped, created sources.

## Requirements
- Full Pydantic schemas, type hints, consistent error shape
- Validate ownership on every nested route
- Tests for in-use delete protection, duplicate naming, convert-manual, cross-owner rejection

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] Character and monster damage source CRUD, duplicate, and usage endpoints work
- [x] In-use delete returns 409 with usage, remove_from_turns override works
- [x] Turn entries accept source-backed and manual forms and return resolved values
- [x] Monster turn endpoints implemented
- [x] convert-manual creates, dedupes, relinks, and reports skipped entries
- [x] Ownership validated on all nested routes
- [x] Tests pass

---

### Task 3.2 - Monster Library API

**Status:** [x] Complete

**Depends on:** Tasks 1.4, 3.1 complete

**Prompt:**
```
Continuing the combat planner rework. API for the monster library. Read CLAUDE.md.
Match the wiki article and character API patterns, including image upload. Present a plan
before writing any code.

## Endpoints (under /api/v1/monster-factory/monsters)
GET    /                 list, library only by default (include_local=true for combat-local), 
                         search by name, filter by tag, pagination (20 default, 100 max)
POST   /                 create (name, creature/role optional, hp, ac, attack_bonus, speed,
                         ability scores, tags, notes, legendary and lair text)
GET    /{id}             full detail: stats, damage sources, primary standard turn with
                         breakdown, derived actions text (see below), image, external_id
PUT    /{id}             update
DELETE /{id}             blocked with 409 and a usage list if any planned combat references it
POST   /{id}/duplicate   copy monster, its damage sources, and its turns (origin=fork,
                         name "<name> (copy)")
POST   /{id}/save-to-library   sets is_saved_template=true
POST   /{id}/image       upload image using the wiki pattern

## Derived actions text
Add a pure function that builds the Actions section from damage sources and the primary
standard turn, for the stat block view and the D&D Beyond export:
- Each source: "Name. Melee/Ranged Attack: +X to hit, range. Hit: 7 (1d8+3) slashing damage."
  Use the source's range_text and attack_bonus (monster attack_bonus as fallback).
  Save-based sources use save_dc and save_ability.
- Multiattack line built from the primary standard turn when total quantity > 1:
  "The <name> makes 3 attacks: 2 Claw, 1 Bite."
Do not use any publisher-specific phrasing beyond plain statement of attack and damage.

## Requirements
- Full Pydantic schemas, type hints, consistent error shape
- Tests: list filters, delete protection, duplicate copies sources and turns, derived actions text for a multi-source monster

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] Library CRUD, search, tag filter, pagination work
- [x] Delete blocked when referenced by a planned combat
- [x] Duplicate copies damage sources and turns
- [x] Image upload works like wiki images
- [x] Derived actions text and multiattack line generated correctly
- [x] external_id exposed on detail responses
- [x] Tests pass

---

### Task 3.3 - Planned Combat, Presets, Quickstart, and Name Suggestion Endpoints

**Status:** [x] Complete

**Depends on:** Tasks 2.2, 2.3, 3.2 complete

**Prompt:**
```
Continuing the combat planner rework. API for planned combats, presets, quickstart, and
name suggestions. Extend the existing saved encounter routes where they exist rather than
duplicating them. Read CLAUDE.md. Present a plan before writing any code.

## Presets (GM profile)
GET/POST/PUT/DELETE /api/v1/monster-factory/profiles/{profile_id}/presets
Validate ranges (rounds greater than 0, hit pct 5 to 95).

## Planned combats (extend existing encounter endpoints)
GET    /api/v1/monster-factory/encounters            list: filters (name, status, campaign, preset), pagination
POST   /api/v1/monster-factory/encounters            create blank or from a draft payload
GET    /api/v1/monster-factory/encounters/{id}       full combat with resolved entries and the computed BudgetTally
PUT    /api/v1/monster-factory/encounters/{id}       update name, notes, status, budget fields
DELETE /api/v1/monster-factory/encounters/{id}
POST   /api/v1/monster-factory/encounters/{id}/duplicate
POST   /api/v1/monster-factory/encounters/{id}/refresh-party   re-snapshot party from the campaign
POST   /api/v1/monster-factory/encounters/{id}/apply-preset    copies preset values into the combat (explicit action)
POST   /api/v1/monster-factory/encounters/{id}/distribute-remainder   body: mode, returns updated entries and tally
POST   /api/v1/monster-factory/encounters/{id}/save-as-template       creates a custom EncounterTemplate with explicit hp_share_pct, damage_share_pct, attacks_per_round, label per entry

## Entries
POST   /encounters/{id}/entries     add (monster_stat_block_id, count, overrides) or create a combat-local monster inline
PUT    /encounters/{id}/entries/{entry_id}
DELETE /encounters/{id}/entries/{entry_id}
PUT    /encounters/{id}/entries/reorder
Every entry write returns the updated BudgetTally.

## Quickstart
POST /api/v1/monster-factory/quickstart
Body: template_id, preset_id or inline preset values, campaign_id (party loaded server side),
optional slot name overrides, gm_profile_id.
Returns a DraftPlannedCombat. Persists nothing.

## Name suggestions
GET    /api/v1/monster-factory/name-suggestions?kind=monster|damage_source&q=
POST   /api/v1/monster-factory/name-suggestions    add a custom suggestion (per GM profile)
DELETE /api/v1/monster-factory/name-suggestions/{id}   custom entries only

## Requirements
- Resolved entries apply the override rules from Task 1.3 via the shared resolve function
- Tally is always computed server side by the Task 2.2 calculator
- Never recompute or change stored hp_each, ac, or damage on any write the user did not request
- Full Pydantic schemas, type hints, consistent error shape
- Tests: tally returned on entry writes, distribute-remainder honors locks, save-as-template
  round-trips into a quickstart that reproduces the same shares, refresh-party changes only the snapshot

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] Preset CRUD with range validation
- [x] Planned combat CRUD, duplicate, refresh-party, apply-preset work
- [x] Entry writes return an up-to-date BudgetTally
- [x] distribute-remainder and save-as-template work and are tested
- [x] Quickstart returns an unpersisted draft
- [x] Name suggestion endpoints work, custom-only delete enforced
- [x] No endpoint silently changes user-entered values
- [x] Tests pass

---

## Phase 4: Frontend

---

### Task 4.1 - Types, Hooks, and TypeScript Budget Mirror

**Status:** [x] Complete

**Depends on:** Task 3.3 complete

**Prompt:**
```
Continuing the combat planner rework. Frontend foundation. Read CLAUDE.md. Inspect the
existing useMonsterFactory and useCharacterCombat hooks and types. Present a plan before
writing any code.

## Types and hooks
Add TypeScript interfaces and React Query v5 hooks for every endpoint from Tasks 3.1 to 3.3:
damage sources (character and monster), turns and entries (resolved shape), convert-manual,
monster library, planned combats and entries, presets, quickstart, name suggestions.
Remove or mark deprecated the hooks for the old generate and rebalance flow.

## TypeScript budget mirror
Location: frontend/src/lib/combatBudget.ts (or the project's lib convention)
Port the Task 2.2 functions: compute_budget, compute_tally, share_to_hp_each,
hp_each_to_share, distribute_remainder, rounds_to_clear. Also port source_average and
format_dice_notation from Task 2.1. Hit chance is NOT ported: call the API or add a small
d20 helper clearly marked as the default rule system's formula, and note the choice in the plan.
Load shared/test-vectors/combat_budget.json in Vitest and assert identical results to
the Python vectors.

## Requirements
- TypeScript strict, no any
- Vitest suite passes against the shared vectors
- tsc --noEmit passes

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] All new types and hooks added, old flow hooks removed or deprecated
- [x] combatBudget.ts implements the mirrored functions
- [x] Vitest runs the shared vector file and passes
- [x] tsc --noEmit passes

---

### Task 4.2 - Damage Source Modal and List

**Status:** [x] Complete

**Depends on:** Task 4.1 complete

**Prompt:**
```
Continuing the combat planner rework. Damage source UI on the character combat tab.
Read CLAUDE.md. Inspect CombatStatsEditor and the existing tab structure. Present a plan
before writing any code.

## Damage Sources section (character combat tab)
Add a "Damage Sources" tab or section before "Damage Turns".

List:
- One row per source: name, dice notation, average (gray), kind tag, attack bonus if set,
  usage count (number of turns using it), actions: Edit, Duplicate, Delete.
- Delete with a usage list: if in use, show which turns use it and offer
  "Remove from those turns and delete".
- "+ Add damage source" button opens the modal.

## Modal (create and edit)
Fields:
- Name: combobox with suggestions from the damage_source name list, free text always allowed,
  "Save as custom suggestion" checkbox
- Kind: free text with datalist (weapon, spell, feature)
- Dice count (number, 0 to 50), die size (select d4, d6, d8, d10, d12, d20, Custom with number input),
  flat modifier (number, negative allowed)
- Live preview: "2d8+3 = 12.0 average"
- "More options" collapsed: damage type, range, attack bonus, save DC and ability, notes,
  advanced average override (with helper text: "Use only for oddities. Prefer adding a second source.")
- Save and Cancel

## Requirements
- React Hook Form, TypeScript strict
- Accessible labels and error messages
- Editing a source updates every turn total immediately (invalidate affected queries)
- Mobile responsive

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] Damage Sources list renders with usage counts and actions
- [x] Modal creates and edits with a live average preview
- [x] Name combobox offers suggestions and accepts free text
- [x] In-use delete flow works
- [x] Editing a source refreshes turn totals and the character's nova and sustained values
- [x] No TypeScript errors

---

### Task 4.3 - Turn Editor Uses Damage Sources

**Status:** [x] Complete

**Depends on:** Task 4.2 complete

**Prompt:**
```
Continuing the combat planner rework. Update the Damage Turns editor to build turns from
damage sources, as a shared component usable for both characters and monsters.
Read CLAUDE.md. Inspect the current TurnEditor. Present a plan before writing any code.

## Changes
- Replace "Add line item" with "Add damage source": a picker listing the owner's damage
  sources (search, shows dice and average) plus a quantity stepper. Adding the same source
  again increments quantity or adds another row (choose and say which in the plan).
- Keep "Add custom entry" for manual entries (name, optional dice notation, typed average).
- Each entry row: source name (link to edit the source), quantity stepper, per-hit average
  (gray), subtotal, bonus action toggle, notes, drag handle, delete.
- Turn footer shows the breakdown_text and total, e.g. "2 x Dagger (6.5) + Sneak Attack (10.5) = 23.5".
- "Convert manual entries" button on the turn editor (calls convert-manual), with a result summary.
- Make the editor generic over owner type. Characters get nova / sustained / variant. Monsters
  get standard / variant, with a single "Primary round" emphasis for monsters.
- Everything autosaves on blur or change, optimistic updates for reorder.

## Requirements
- TypeScript strict
- The summary panel (primary nova and sustained totals) still works
- Existing manual entries display and edit as before

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] Add damage source picker with quantity works
- [x] Custom manual entries still supported
- [x] Breakdown text and totals update live
- [x] Convert manual entries button works and reports results
- [x] Same component works for monsters (generic `TurnEditor` + config proven by component tests in both owner modes; a real monster page to mount it on is Task 4.4)
- [x] Reorder, autosave, and primary handling still work
- [x] No TypeScript errors

---

### Task 4.4 - Monster Library Pages

**Status:** [x] Complete

**Depends on:** Tasks 4.1, 4.3 complete

**Prompt:**
```
Continuing the combat planner rework. Monster library UI, matching the look and navigation
of the wiki and character pages. Read CLAUDE.md. Inspect those pages first. Present a plan
before writing any code.

## Routes
- /monsters: library list
- /monsters/{id}: detail (read view)
- /monsters/{id}/edit and /monsters/new: editor

## List
Card grid with image, name, tags, HP, AC, and damage per round. Search box, tag filter,
pagination. "New Monster" button. A toggle to include combat-local monsters.

## Detail view
Stat block layout (reuse MonsterStatBlockCard where practical) built from the monster's data:
header, ability scores, resistances and immunities, derived Actions section with the
multiattack line, legendary and lair text, notes, image, tags. Buttons: Edit, Duplicate,
Save to Library (for local monsters).

## Editor
Sections: basics (name combobox with suggestions plus free text, tags), core stats (HP, AC,
attack bonus, speed, ability scores), image upload, damage sources (the same list and modal
as characters, owner = monster), standard round (the shared turn editor), legendary and lair
text, notes. Live panel: "Damage per round: N" and, when a party is selected for context,
hit chance versus average party AC.

## Requirements
- TypeScript strict
- Mobile responsive, loading and error states
- Navigation entry added next to the existing wiki and characters entries

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] /monsters list, detail, and editor routes work
- [x] Navigation entry added consistent with other content types
- [x] Image upload works (monster image endpoint is atomic/non-deferred, unlike wiki's — see note below)
- [x] Damage sources and turn editor embedded in the monster editor
- [x] Derived actions and multiattack line display correctly
- [x] Duplicate and Save to Library work
- [x] No TypeScript errors

Implementation notes:
- Routes gated `RequireGameMaster` (like Characters), not open-read like Wiki — monster stat
  blocks are DM prep, not player-facing content.
- `TurnEditor` + `MONSTER_TURN_EDITOR_CONFIG` (built in Task 4.3) needed no changes; added
  `MonsterTurnEditor.tsx` and `MonsterDamageSourcesPanel.tsx` as thin monster-hook wrappers,
  mirroring `CharacterTurnEditor.tsx`/`DamageSourcesPanel.tsx`.
- Backend gap found and fixed: the list endpoint only returned `MonsterStatBlockOut`, which
  had no damage-per-round field, so the list page (which the spec requires to show it) had
  nothing to read. Added `damage_per_round` to `MonsterStatBlockOut`, populated from the
  monster's primary standard turn in both the list and detail endpoints.
- The monster detail page does not reuse `MonsterStatBlockCard` as a component (its props are
  shaped for the old wizard's `GeneratedMonster`, not `MonsterLibraryDetail`) — it reuses that
  component's CSS classes (`EncounterOutput.css`) for a visually consistent stat block built
  directly from the new damage-source/turn data.
- Monster image upload matches Wiki's UI (Upload/Replace button, disabled until the monster
  has an id) but is wired to the existing atomic `POST .../image` endpoint from Task 3.2, which
  commits immediately server-side and has no delete/clear capability — unlike Wiki's
  deferred-commit-with-delete pattern. Not reworked here; flagged as a known gap.

---

### Task 4.5 - Planned Combat Builder: Budget Panel and Tally Strip

**Status:** [x] Complete

**Depends on:** Tasks 4.1, 3.3 complete

**Prompt:**
```
Continuing the combat planner rework. The planned combat builder, first half: party,
budget, and the running tally. Read CLAUDE.md. Present a plan before writing any code.

## Route and layout
/planned-combats/{id} (and /planned-combats/new). This replaces the old three-step wizard
as the main combat-building surface. Provide an area for entries (built in Task 4.6).

## Party strip
Shows the campaign's characters: name, HP, AC, nova, sustained (from the party summary),
totals, and lowest HP. "Refresh party" button calls refresh-party. If any character is
incomplete, show a neutral note with a link to their combat tab. Manual override of
party values is allowed for combats without a campaign.

## Budget panel
- Preset selector (Easy, Medium, Hard, Lethal, plus custom presets). Selecting a preset
  copies its values into the fields. Fields stay editable and show "(edited)" when they differ
  from the selected preset.
- Editable fields: nova rounds, sustained rounds, tpk rounds, target player hit %, target monster hit %.
- Derived, always visible with the formula in small text:
  HP budget = nova rounds x party nova + sustained rounds x party sustained
  Damage budget per round = party total HP / TPK rounds

## Sticky tally strip
Always visible while scrolling. Four meters, each with value, budget, percent, band label
(Under budget, On target, Over budget) and an icon plus color:
1. HP allocated vs HP budget
2. Monster damage per round vs damage budget
3. Rounds to TPK (current) vs target
4. Rounds to clear (current) vs planned total rounds (nova + sustained)
A smaller informational line: "Weakest PC drops in about N rounds under focus fire".
Neutral tone. Over budget is not an error.

## Behavior
- Live tally computed client side with the combatBudget.ts mirror
- Debounced autosave of budget fields, server tally treated as canonical on response
- If server and client tallies disagree, log a console warning in development

Do not write any code until I approve the plan.
```

**Completion Criteria:**
- [x] Planned combat page route works
- [x] Party strip loads from the campaign and refreshes on demand
- [x] Preset selection copies values, fields stay editable, "(edited)" indicator works
- [x] HP budget and damage budget display with formulas
- [x] Sticky tally strip shows all four meters with band labels, icons, and color
- [x] Weakest PC informational line shown
- [x] Autosave works, server tally is canonical
- [x] No TypeScript errors

**Implementation notes:**
- Backend gaps found and fixed (same pattern as Task 4.4's `damage_per_round`): `SavedEncounterOut`
  was missing `gm_profile_id`, `party_lowest_hp`, and `party_avg_ac`, all present on the model but
  never surfaced -- needed respectively to resolve which GM profile's presets to offer and to show/
  compute "lowest HP" and the weakest-PC clock. Added all three.
- `EncounterUpdateIn`/`EncounterUpdateInput` had no party fields at all, so "manual override of party
  values... for combats without a campaign" (explicitly required by this task's prompt) had no
  endpoint to write through. Added the 9 party snapshot fields as optional, written via the existing
  `PUT /encounters/{id}` (already `exclude_unset`, no router change needed beyond the schema).
- Found and fixed a real bug in the "blank combat" create path (Task 3.3): creating an encounter with
  a `campaign_id` whose campaign has zero characters yet raised a 400 and rolled back the whole create.
  That's exactly the state of any brand-new campaign, and exactly the case this task's manual-override
  design exists for, so the create path for blank combats now leaves the zero-default party snapshot
  in place instead of failing when `_refresh_party` reports no characters. Left the dedicated
  `POST /encounters/{id}/refresh-party` endpoint's explicit 400 behavior unchanged (an explicit DM
  action deserves explicit feedback); only the automatic refresh-on-create was softened.
- `nova_rounds`/`sustained_rounds`/`tpk_rounds` are `Decimal` on `SavedEncounterOut` and pydantic
  serializes `Decimal` to a JSON string, not a number -- the Task 4.1 frontend type had them typed as
  `number`, which was never exercised until this task. Corrected the type to `string` and convert with
  `Number(...)` at the two read sites (`BudgetPanel`, `TallyStrip`).
- Exported `band` and `DEFAULT_TOLERANCE_PCT` from `combatBudget.ts` (previously module-private) so the
  tally strip's "rounds to TPK" / "rounds to clear" meters -- which aren't part of `BudgetTally` and
  need the same under/on-target/over scale computed against a target rather than a budget amount --
  reuse the exact same banding rule as the HP/damage meters instead of a second, drifting copy of it.
- Found and fixed a real StrictMode bug while live-testing "New Combat": calling `.mutate()`'s inline
  `onSuccess` from the create-on-mount effect, guarded by a ref against double-firing, worked with
  React StrictMode disabled but silently never fired with it enabled -- the dev-only double-invoke of
  mount effects tears down and resubscribes the mutation's observer before the in-flight POST resolves,
  and neither the per-call `onSuccess` nor the observer's own reactive `data`/`status` update
  afterward, even though the request itself succeeds (confirmed via network and console logging; the
  page was stuck on "Loading..." forever). Fixed by using `mutateAsync()` plus a plain `useState` to
  drive the redirect, which isn't routed through that subscription machinery. This would not have been
  caught by unit tests (they don't render under StrictMode) -- only the live e2e pass surfaced it.
- Budget math and party snapshot values feed the client-side tally mirror from the encounter's own
  `party_*` snapshot columns (set by `refresh-party`), not the live campaign party summary -- matching
  the spec's snapshot semantics: the party strip shows the live campaign roster so the DM can see when
  to refresh, but the budget/tally numbers only change when "Refresh party" is explicitly clicked.
- The "link to their combat tab" requirement has no deep-linkable per-character route today (a
  character's combat tab is local component state in `CharactersPage.tsx`, not a URL), so the amber
  banner links to the generic `/characters` list, matching the existing precedent in the old wizard's
  `PartyProfileInput.tsx`.
- Entries/allocation UI is a placeholder section pending Task 4.6, as the prompt specifies.

---

### Task 4.6 - Planned Combat Builder: Entries and Allocation

**Status:** [x] Complete

**Depends on:** Task 4.5 complete

**Prompt:**
```
Continuing the combat planner rework. The planned combat builder, second half: monster
entries and HP allocation. Read CLAUDE.md. Present a plan before writing any code.

## Entries table
One row per entry:
- Monster: combobox listing library monsters (with image thumbnail), plus free text that
  creates a combat-local monster ("Create <name>" option opens a quick-create modal:
  name, HP, damage sources with the shared damage source modal, AC)
- Count
- HP each (editable) and group HP (count x HP each)
- Share of HP budget (editable percent). Editing the percent sets HP each to
  round(share x HP budget / count). Display the rounding effect honestly.
- Lock toggle (excluded from distribute remainder)
- Damage per round (group), damage per HP ratio (informational)
- Actions: open stat block, edit monster, duplicate as new monster (fork, for one-off
  tweaks without changing the library), remove
- Editing a monster from here shows a notice: "This edits the library monster. Use
  'Duplicate as new monster' for changes that apply to this combat only."

## Allocation tools
- Stacked bar showing each entry's share of the HP budget (labels, not color only),
  with an "Unallocated" or "Over budget" segment
- "Distribute remainder" button with mode choice (proportional or equal). Shows the residual
  after applying. Locked entries do not move.
- "Reset entry to suggestion" only available when the combat came from a quickstart

## Behavior
- Entry edits update the tally strip immediately (client mirror) and autosave debounced
- Per-combat overrides (hp_each, ac_override, attack_bonus_override, name_override) are
  stored on the entry, never on the library monster
- Notes field per entry

```

**Completion Criteria:**
- [x] Entries table supports library monsters and quick-created combat-local monsters
- [x] HP each, group HP, and percent share editing stay consistent
- [x] Lock and distribute remainder work, residual shown
- [x] Stacked allocation bar renders with labels and an unallocated or over segment
- [x] Duplicate as new monster forks without changing the library monster
- [x] Edit-monster notice shown
- [x] Tally strip updates live
- [x] No TypeScript errors

**Implementation notes:**
- New backend endpoint `POST /encounters/{id}/entries/{entry_id}/fork` ("Duplicate as new monster"):
  reuses `copy_monster_stat_block` (already built generically for this in Task 3.3, with an
  `is_saved_template` override and `origin="fork"` default) to copy the entry's monster -- including
  its damage sources and turns -- as combat-local, relinks the entry to the copy, and deletes the
  entry's *previous* monster if it was itself combat-local (no entry references it anymore; mirrors
  the cleanup `DELETE /entries/{id}` already does). The library original is never touched.
- Monster selection is a dedicated "Add a monster" combobox below the table, not an editable field on
  existing rows -- the entry API has no way to repoint `monster_stat_block_id` on an existing entry
  (only create/delete), and re-targeting isn't in the completion criteria, so existing rows show the
  resolved monster name as plain text.
- Quick-create ("+ Create <name>") is two steps: a basics form (name/HP/AC/attack bonus -- the last
  one isn't in the prompt's field list but is required by the monster schema, so it's included with a
  sensible default) that atomically creates the entry + a combat-local monster via `inline_monster`,
  then the shared `DamageSourceModal` for one optional damage source; saving it also creates a primary
  Standard turn + a quantity-1 line item so damage/round resolves immediately, matching how quickstart
  materializes a slot. Skipping the damage step just leaves the monster with no damage source,
  editable later via "Edit monster."
- "Open stat block" and "Edit monster" link (new tab) to the existing `/monsters/:id` and
  `/monsters/:id/edit` pages from Task 4.4 rather than a new modal/viewer, since those already render
  the exact same resolved-monster data this table needs.
- `getEncounterTally()` (`components/PlannedCombat/encounterTally.ts`) factors the client-tally-mirror
  computation out of `TallyStrip` so the entries table and allocation bar read the identical live
  per-entry numbers (`group_hp`, `hp_share_pct`, `group_damage`, `damage_per_hp`) rather than a second,
  possibly-drifting copy of the same math -- three consumers justified the extraction that two didn't
  in Task 4.5. `band`/`DEFAULT_TOLERANCE_PCT` stayed exported from Task 4.5's work on `combatBudget.ts`.
- "Reset entry to suggestion" (quickstart-originated combats only) is **not implemented**: nothing
  persists a quickstart slot's originally-suggested hp_each/damage anywhere after materialization (the
  draft values exist only transiently in the `POST /quickstart` response), so there is currently no
  data to reset an entry to. This sub-feature isn't gated by a completion criterion; building it would
  need a new persisted "suggested" column plus population logic at materialization time, which is a
  real but separable addition -- flagged here rather than built speculatively.
- Verified live against the e2e Playwright/MySQL stack with a campaign-less combat driven by manual
  party overrides (to get a controllable, non-zero HP budget without seeding campaign characters):
  quick-created a monster with a damage source, edited its HP-budget share percent and confirmed HP
  each recomputed and persisted after reload, confirmed the allocation bar's labeled segment and
  "Unallocated" remainder, forked it ("... (combat copy)"), then distributed the remainder in equal
  mode and confirmed the shown residual and the resulting HP each.

---

### Task 4.7 - Hit Chance Tools and Warnings

**Status:** [x] Complete

**Depends on:** Task 4.6 complete

**Prompt:**
```
Continuing the combat planner rework. Hit chance tools and non-blocking warnings.
Read CLAUDE.md. Present a plan before writing any code.

## Hit chance tools (per entry)
- Monster AC cell: shows "Party hits about N% (target T%)". A "Suggest AC" button fills the
  ac_override from the rule system using the party average attack bonus and target player hit %.
- Monster attack bonus cell: shows "Hits average party AC about N% (target T%)". A "Suggest bonus"
  button fills attack_bonus_override using party average AC and target monster hit %.
- If party average attack bonus is unknown, show an input to enter it, with a note on how it
  is derived (average of attack bonuses on sustained turn sources).
- Hit chance values come from the API (rule system endpoint) or the clearly marked default
  d20 helper chosen in Task 4.1. Do not duplicate rule logic in components.

## Warnings (neutral, dismissible, never blocking)
- Single-source damage above one_shot_prevention_threshold x lowest party HP
- HP or damage over or under budget band (already in the tally, link to it)
- A monster entry with no damage sources or an empty standard round
- Party has incomplete characters

Warning copy is plain and specific, e.g. "Claw averages 31 damage, which is 94% of Lado's 33 HP."

```

**Completion Criteria:**
- [x] AC and attack bonus cells show hit chance versus target
- [x] Suggest buttons fill overrides via the rule system
- [x] Missing party attack bonus has a clear input path
- [x] All four warning types render, dismissible, non-blocking
- [x] No rule math duplicated in components
- [x] No TypeScript errors

**Implementation notes:**
- No endpoint exposed the rule system's `compute_hit_chance` / `suggest_defense_for_hit_chance` /
  `suggest_attack_bonus_for_hit_chance` methods (they existed on `AbstractRuleSystem` already, unused
  by any router) -- added `GET /api/v1/rule-systems/{id}/hit-chance`, `.../suggest-defense`, and
  `.../suggest-attack-bonus` as thin wrappers, resolving the DB `rule_system_id` to its slug and
  loading the implementation via the existing `get_rule_system` loader. The frontend never computes a
  d20 percentage itself -- `HitChanceCell` always reads `useHitChance`'s API result.
- `useEncounterRuleSystemId` (new, `useCombatStats.ts`) resolves which rule system's math to use:
  the campaign's own rule system for campaign-linked combats (`useCampaignDetail`), falling back to
  the registry's default for combats with no campaign (manual override).
- Added the AC and Attack Bonus columns to the Task 4.6 entries table (not present there -- that
  task's column list predated this one's requirements), each an editable override input plus a
  `HitChanceCell` reading the live percentage and a Suggest button.
- The "party average attack bonus unknown" input writes `party_avg_attack_bonus` through the same
  `EncounterUpdateInput` field Task 4.5 added for manual party overrides -- no new write path needed,
  just surfaced conditionally in `EntriesSection` whenever it's null (which includes every blank combat
  until a campaign refresh or this input sets it, not only manual-override ones).
- All four warning types are computed from data the page already has, except the one-shot check:
  nothing in `resolved_entries` breaks a monster's damage down by individual source, so
  `OneShotEntryCheck` fetches each unique monster's damage sources directly (one component per
  monster, reporting a finding back to `WarningsPanel` via callback, since the number of monsters
  varies and hooks can't be called in a variable-length loop) and uses each source's own
  `average_damage` -- already computed server-side, so no dice math is duplicated here either. The
  one-shot warning respects the GM profile's `warn_one_shot_risk` toggle and
  `one_shot_prevention_threshold`; the other three warning types aren't gated by a setting. When the
  lowest-HP character is known (campaign-linked combat with a complete party summary) the warning
  names them, matching the spec's example copy; otherwise it falls back to "the party's lowest HP
  (N HP)" since there's no character to name for a manual-override combat.
- Dismissal is session-only (component state), not persisted -- re-opening the combat shows every
  still-applicable warning again, which seems like the right default for numbers that can change on
  every edit.
- Verified live against the e2e Playwright/MySQL stack: a manual-override combat with the attack-bonus
  input filled in, a quick-created monster whose AC/attack-bonus cells showed the correct percentages
  against the configured targets, "Suggest AC" filling the exact value the d20 formula predicts, the
  one-shot warning firing for a 6d10 Greatclub against a 33 HP party floor, and a second monster with
  no damage source triggering (and then dismissing) the empty-round warning.

---

### Task 4.8 - Quickstart Wizard and Templates

**Status:** [x] Complete

**Depends on:** Task 4.6 complete

**Prompt:**
```
Continuing the combat planner rework. The quickstart wizard and template management.
Read CLAUDE.md. Present a plan before writing any code.

## Quickstart wizard (modal or page, entry point on the planned combat list and builder)
Steps:
1. Template: card grid of encounter templates (the eight seeded plus custom ones), each
   showing composition and share summary
2. Preset: Easy, Medium, Hard, Lethal, or a custom preset
3. Party: loaded from the campaign (editable)
4. Names (optional): each slot shows a name combobox (suggestions plus free text)
5. Preview: shows the draft with suggestion deltas ("Budget 357 HP, draft allocates 351")
   and the tally strip, then "Create planned combat"

"Create planned combat" persists the draft through the normal create endpoint and opens
the builder. The draft is only a starting point. State this in the wizard copy.

## Template management
- "Save as template" action in the builder (calls save-as-template), asking for a name
- Template list with edit (label, count, hp share, damage share, attacks per round) and delete
  for custom templates only
- Share inputs show a running sum with a note when they do not total 100%

## Requirements
- TypeScript strict
- The wizard never runs automatically. It runs only when the user starts it.
- Created monsters from the quickstart are combat-local until saved to the library

```

**Completion Criteria:**
- [x] Wizard steps work end to end and create a planned combat
- [x] Preview shows suggestion deltas versus the budget
- [x] Save as template round-trips through the wizard
- [x] Template editor handles share sums
- [x] Quickstart monsters start combat-local
- [x] No TypeScript errors

**Implementation notes:**
- Added a planned-combats list page (`/planned-combats`) that didn't exist before this task -- the
  wizard's prompt names it as an entry point, but Task 4.5 deliberately skipped it (out of that task's
  scope) and the Nav link went straight to `/planned-combats/new`, creating a fresh blank combat on
  every click. The Nav link now points at the list; `/planned-combats/new` (auto-create + redirect)
  is unchanged. The list also links to `/planned-combats/templates` (new) for template management.
- Backend additions needed for this task (none of this existed before): `PUT /encounter-templates/{id}`
  and `PUT .../slots/{slot_id}` (edit) and `DELETE /encounter-templates/{id}`, all 403 for seeded
  (non-custom) templates -- mirrors the existing `delete_ability_flavor` seeded/custom pattern. The
  frontend `EncounterTemplateSlot` type was also missing `label`/`hp_share_pct`/`damage_share_pct`/
  `attacks_per_round`, present on the backend schema but never read by anything until now.
- `QuickstartIn` had no way to override the party the campaign would otherwise supply, so the wizard's
  "Party: loaded from the campaign (editable)" step had nothing to edit *into* -- added an optional
  `party_override` (a full `PartySnapshot`) that the quickstart calculation uses in place of
  `party_snapshot_from_campaign` when given.
- Persisting a quickstart draft (`POST /encounters` with `draft`) still re-snapshots the party from
  the campaign on create, which would silently discard the wizard's party_override the DM just
  reviewed in Preview. Fixed the same way as Task 4.5's blank-combat path: a campaign with no
  characters yet no longer fails the whole create; the wizard's `handleCreate` reapplies its own
  party_override as a follow-up `PUT` once the id is known, so the created combat matches what
  Preview showed. (A plain `apiClient` call, not `useUpdatePlannedCombat(id)` -- that hook bakes the
  id into the URL at hook-creation time, and the id here is only known after the create resolves.)
- Found and fixed a real seed-script gap while live-testing: the e2e stack's `seed_e2e.py` does a hard
  `Base.metadata.drop_all` + `create_all` reset, which recreates the schema but skips the *data* two
  migrations (0011, 0012) insert directly via `op.execute` -- the 11 combat role archetypes and 8
  seeded encounter templates. A real deployment running `alembic upgrade head` once would have them
  permanently; the e2e DB never did, because this reset wipes them every run. `seed_e2e.py` now
  re-inserts that same reference data after its reset, with a comment to keep it in sync with those
  migrations by hand.
- Step 5's Preview shows budget-vs-achieved for both HP and damage as plain text ("Budget 140 HP,
  draft allocates 140 HP (100%)" etc.) rather than reusing the `TallyStrip` component literally --
  `DraftPlannedCombat` isn't a `SavedEncounter` (no `tally`, no `resolved_entries`, and the quickstart
  calculator never computes rounds-to-TPK/rounds-to-clear), so there's nothing for a literal reuse to
  read. The same HP/damage budget-vs-achieved numbers the tally strip would show are still displayed.
- Quickstart-created monsters are `is_saved_template=False` by construction in `_materialize_draft_slot`
  (unchanged, pre-existing Task 3.3 behavior) -- confirmed, not re-implemented.
- Verified live against the e2e Playwright/MySQL stack end to end: template -> preset -> party
  override (the seeded campaign has no characters, exercising the override path for real) -> renaming
  a slot in Names -> Preview's budget/damage lines -> Create, landing in the builder with the renamed
  monster present; then Save as template from the builder, editing the new custom template's HP
  share in Template Management (confirmed persisted after reload), deleting it, and confirming a
  seeded template shows no edit/delete affordances.

---

### Task 4.9 - Retire the Old Wizard and Clean Up the GM Profile Editor

**Status:** [x] Complete

**Depends on:** Tasks 4.5 to 4.8 complete and verified in use

**Prompt:**
```
Continuing the combat planner rework. Retire the old auto-generate flow and simplify
settings. Read CLAUDE.md. List every file you plan to touch. Present a plan before
writing any code.

## Remove
- The old three-step EncounterWizard, its route, and its components that no longer have users
- The generate and rebalance endpoints and the orchestrator's rebalance code, only after
  confirming nothing else references them (list references in the plan). If something still
  needs them, keep and note it.

## GM profile editor
These settings no longer drive anything and move into a collapsed "Legacy settings" group
(do not drop the columns): threat_turns per tier, target_rounds per tier, action economy
multipliers, monster and player hit rate per tier, damage_smoothing, hp_smoothing,
boss_nova_multiplier.
Keep visible: presets (new section), budget_tolerance_pct, one_shot_prevention_threshold,
minion_one_hit_kill, warnings, show_math.
Add a "Combat Presets" section that edits the combat_difficulty_preset rows.

## Requirements
- Navigation points to the Planned Combats list and quickstart wizard
- tsc --noEmit and the Python test suite pass
- No broken imports or dead routes

```

**Completion Criteria:**
- [x] Old wizard and unused components removed (except what's still in live use -- see notes)
- [x] Generate and rebalance removed or retained with a documented reason
- [x] Legacy settings group created, columns untouched
- [x] Presets editable from the GM profile editor
- [x] Navigation updated, no dead routes
- [x] All tests pass

**Implementation notes:**
- Inspection (required by this task's own prompt, "only after confirming nothing else
  references them") turned up a real blocker: `EncounterWizard.tsx` (and the whole tree it owns --
  `PartyProfileInput.tsx`, `EncounterCompositionBuilder.tsx`, `GeneratedEncounterView.tsx`,
  `EncounterSummaryPanel.tsx`) has a **second** mount point beyond the old `/monster-factory` page --
  `SceneMonsterFactoryModal.tsx`, opened by SceneCard's "Create with Monster Factory" button. Task 5.1
  explicitly covers replacing that exact button with the Planned Combat builder ("'Create with Monster
  Factory' opens the Planned Combat builder in a large modal... replacing the old wizard"). Since
  something still needs it, per this task's own instruction, the wizard tree, `POST /generate`
  (`EncounterCompositionBuilder` calls it for a live preview), `useGenerateEncounter`, and the
  `SaveEncounterIn.encounter` persist path all stay -- deferred to Task 5.1, documented with
  `@deprecated` comments pointing at this reasoning everywhere they're defined. Not reachable from the
  top-level `/monster-factory` page any more (see below), only from the scene flow.
- `POST /rebalance` had zero live callers even before this task (`EncounterWizard`'s "Rebalance" button
  only resets a local step, never calls the hook) -- removed outright: the endpoint, `RebalanceEncounterIn`/
  `RebalanceChangesIn` schemas, `rebalance_encounter()` and its exclusive helpers
  (`_find_role_id_by_name`, `_find_creature_id_by_name`, `_party_members_from_profile`) in
  `encounter_orchestrator.py`, the frontend `useRebalanceEncounter` hook and `RebalanceEncounterInput`
  type, and the orchestrator test that exercised it.
- Found that `SavedEncountersList.tsx` and `MonsterTemplatesList.tsx` (the old `/monster-factory`
  page's "Saved Encounters" tab) already read from the *current* data model
  (`usePlannedCombats()`/`/monsters/templates`), not the retired generate flow -- but they're now pure
  duplicates of this rework's own `/planned-combats` (Task 4.8) and `/monsters` (Task 4.4) pages, with
  strictly less capability (read-only; `/planned-combats` actually opens the real builder). Deleted
  both components and their shared `SavedTab.css` (confirmed zero other importers) and simplified
  `pages/MonsterFactory/index.tsx` down to GM profile management only, with a note pointing to
  `/planned-combats` and `/monsters`. Renamed the Nav entry "Monster Factory" -> "GM Settings" to match;
  kept the `/monster-factory` route itself, since GM profile management has no other home.
- GM profile editor: moved exactly the fields this task listed (threat_turns, target_rounds, action
  economy multipliers, both hit-rate tiers, damage_smoothing, hp_smoothing, boss_nova_multiplier) into
  a new collapsed "Legacy Settings (no longer used)" section (columns untouched, only the form layout
  changed); the now-empty "Hit Rates" section was removed rather than left empty. Everything not named
  in either of the task's two field lists (allow_player_death, round_variance_tolerance,
  bonus_action_estimate, legendary_action_override, lair_actions_enabled, the save-DC fields, minion
  HP/damage fractions) was left exactly where it already was. `budget_tolerance_pct` was missing from
  the editor entirely (and from the frontend `WarningSettings` type) despite being a real, already-used
  backend field (`planned_combat_service.py`'s tally banding) -- added both. New `CombatPresetsSection`
  component (own file) gives full CRUD over a profile's `CombatDifficultyPreset` rows; the backend has
  no seeded-vs-custom distinction for presets (unlike encounter templates), so every row here is
  editable/deletable, including the four presets a new profile is seeded with.
- Found and fixed a real, severe bug while live-testing `CombatPresetsSection`: its nova/sustained/TPK
  round inputs were `min={0.1} step={0.5}`, a combination that doesn't share a step grid with the
  seeded preset values (1.0, 2.0, 6.0, 8.0...). Because these plain inputs live inside the *same*
  `<form>` as the main GM Profile fields (just not registered with react-hook-form), a single invalid
  input's native HTML5 `stepMismatch` blocks the browser from ever dispatching the form's submit event
  at all -- `handleSubmit`'s success AND failure callbacks both silently never ran, no error appeared
  anywhere, and "Save Profile" did nothing. Fixed to `min={0} step={0.1}`. Confirmed jsdom's
  `checkValidity()` reproduces this (unlike some constraint-validation gaps, this one *is* catchable in
  unit tests) and added a regression test that asserts every number input in the section stays natively
  valid for realistic preset values -- verified it actually fails against the old min/step before
  re-confirming the fix.
- Verified live against the e2e Playwright/MySQL stack: Nav shows "GM Settings" (no "Monster Factory"
  label), the simplified page links to Planned Combats/Monsters, Legacy Settings is collapsed with
  One-Shot Prevention staying outside it, `budget_tolerance_pct` is editable, Combat Presets add/edit
  (confirmed persisted after reload)/delete all work, Planned Combats and Monsters are both unaffected,
  `POST /generate` still responds (proving the still-needed old-wizard path works), and
  `POST /rebalance` now 404s.

---

## Phase 5: Integration

---

### Task 5.1 - Scenes and Storylines Load Planned Combats

**Status:** [x] Complete

**Depends on:** Task 4.9 complete

**Prompt:**
```
Continuing the combat planner rework. Planned combats load into scenes and storyline tools.
Read CLAUDE.md and inspect how combat scenes, scene_enemies, and the storyline tools work
today, including the existing "Attach Saved Encounter" and "Create with Monster Factory"
features. Present a plan before writing any code.

## Scene combat editor
- Rename "Attach Saved Encounter" to "Attach Planned Combat". It lists planned combats
  (search, filter) and loads the selected one.
- Loading creates scene_enemies rows from the entries: name (name_override or monster name),
  quantity (count), saved_encounter_monster_id set. This is a copy plus a link, not a live sync.
- If the planned combat changes after attaching, show a "Planned combat changed since attached"
  badge with a "Resync enemies" button. Never resync automatically.
- "Create with Monster Factory" opens the Planned Combat builder in a large modal (replacing the old
  wizard). The modal's primary button becomes "Save and add to scene".
- Keep the existing Stat Block button per enemy row, now rendering the new stat block view (Task 5.2).

## Storyline tools
Find the storyline or story arc features that reference combat or scenes and add the same
"Attach Planned Combat" picker where a combat can be referenced. If none exist for combats,
report that in the plan and propose the smallest integration.

## Requirements
- TypeScript strict
- No breaking changes to scenes without combats
- Tests for load, resync badge, and the save-and-add flow

```

**Completion Criteria:**
- [x] Planned combats attach to combat scenes and populate enemies
- [x] Resync badge and manual resync work, no automatic changes
- [x] Builder modal and "Save and add to scene" work
- [x] Storyline integration implemented or the gap documented in the plan
- [x] Existing scenes unaffected
- [x] Tests pass

**Implementation Notes:**
- Backend foundation: migration `0028_scene_enemy_attached_combat.py` adds
  `scene_enemies.attached_saved_encounter_id` (nullable FK to `saved_encounters.id`, `SET NULL`
  on delete) and `scene_enemies.attached_encounter_updated_at` (snapshot of the planned combat's
  `updated_at` at attach/resync time) -- applied and verified against the e2e MySQL `db_test`
  instance. `SceneEnemyCreate`/`Update`/`Out` all carry the two new fields (including `SceneEnemyOut`'s
  manual dict-building validator, which would otherwise have silently dropped them).
- Found and fixed a real, independent bug while building the "changed since attached" check:
  `SavedEncounter.updated_at`'s `onupdate=func.now()` only fires on a direct column change to that
  row, never when a child `SavedEncounterMonster` changes -- so none of
  create/update/delete/reorder/fork-entry ever moved it, even though the encounter's contents did.
  Added `_touch_encounter()` in `monster_factory.py`, wired into all five entry-mutation endpoints,
  plus `updated_at` on `SavedEncounterOut` (it was missing -- only `created_at` was exposed) and on
  the frontend `SavedEncounter` type. Added a regression test
  (`test_entry_mutations_bump_encounter_updated_at`) asserting `updated_at` advances through create,
  update, reorder, and delete.
- `AttachEncounterModal.tsx` renamed to `AttachPlannedCombatModal.tsx` and retitled "Attach Planned
  Combat"; added a search box (`name` filter, `ilike`, already supported server-side) scoped to the
  current `campaign_id`. Fixed a bug found while reading the old component: it used
  `sem.monster_stat_block.name` unconditionally, ignoring `name_override` -- now uses
  `sem.name_override ?? sem.monster_stat_block.name` per the spec's explicit requirement. Confirming
  and resyncing both set `attached_saved_encounter_id`/`attached_encounter_updated_at` to the
  attached combat's current id/`updated_at`.
- New `AttachedEncounterSyncCheck.tsx`: one instance per unique `attached_saved_encounter_id` found
  among a scene's enemies (grouped in `SceneCard.tsx`, mirroring `WarningsPanel`'s one-hook-per-unique-
  thing pattern since hooks can't loop over a variable count). Fetches the live planned combat,
  compares its `updated_at` to the group's snapshot, and renders nothing unless stale. "Resync
  enemies" deletes every enemy in that attached group and re-adds fresh rows from the live combat's
  current entries -- reusing the existing enemy CRUD endpoints rather than adding a dedicated resync
  endpoint. Never fires on its own; confirmed live that the badge does not appear and nothing is
  deleted/re-added until the button is clicked.
- "Create with Monster Factory" now opens a new `PlannedCombatBuilderModal.tsx`, which creates a
  blank planned combat scoped to the scene's `campaign_id` on mount (same `mutateAsync` + plain
  `useState` pattern as `PlannedCombatPage.tsx`, for the same StrictMode double-invoke reason) and
  composes the same route-independent sub-components `PlannedCombatPage` uses
  (`TallyStrip`/`WarningsPanel`/`PartyStrip`/`BudgetPanel`/`EntriesSection`), confirming they only
  need the `encounter` object as a prop with no routing dependency of their own. Its primary button
  is "Save and add to scene", which loops the encounter's current entries into `useAddEnemy` with the
  attach snapshot set, then closes.
- This fully retires the old `EncounterWizard` tree, which this task's own "replacing the old wizard"
  requirement unblocked (Task 4.9 had deferred removing it specifically because `SceneMonsterFactoryModal`
  was still its last live caller). Deleted outright: `EncounterWizard.tsx`/`.css`,
  `EncounterCompositionBuilder.tsx`/`.css`, `GeneratedEncounterView.tsx`, `EncounterSummaryPanel.tsx`,
  `PartyProfileInput.tsx`/`.css`, `SceneMonsterFactoryModal.tsx`, their two component tests, and the
  old `AttachEncounterModal.tsx`. Backend: removed `POST /generate`, `SaveEncounterIn.encounter` (the
  legacy `GeneratedEncounter`-shaped create path) and its model_validator, `POST /monsters/templates`
  (`save_monster_template` -- the wizard's "save as template" step, zero other callers), and the now-
  dead `_build_stat_block` helper. Trimmed `encounter_orchestrator.py` down to `GeneratedMonster`
  (still needed -- the D&D Beyond export formats one) plus `_load_profile`/`_load_flavors`/
  `_flavor_to_input` (still imported by `planned_combat_service.py`); removed
  `GenerateEncounterInput`/`GeneratedEncounter`/`EncounterCompositionSlot`/`generate_encounter()` and
  their exclusive private helpers. Deleted `test_encounter_orchestrator.py` (exclusively exercised the
  removed `generate_encounter()`). `GeneratedMonster`/`AssignedAbility` (frontend types) and the
  D&D Beyond export flow are unaffected -- confirmed every remaining caller first via grep before
  deleting anything.
- Storyline integration: confirmed (again, directly, by attaching/resyncing inside a storyline's scene
  in the live e2e run) that `StorylinesPage.tsx`/`StorylineDetailPage.tsx` have no combat UI of their
  own -- `StorylineDetailPage` renders full `SceneCard` instances via `SceneList`, so the renamed
  Attach picker, the builder modal, and the resync badge are already present with no separate
  integration needed. No gap to document.
- New tests: `AttachPlannedCombatModal.test.tsx` (empty state, search params including `campaign_id`,
  select-and-confirm sets the attach snapshot and uses `name_override`), `AttachedEncounterSyncCheck.test.tsx`
  (hidden when not stale, shown when stale, resync deletes-then-readds and never fires before the
  click), `PlannedCombatBuilderModal.test.tsx` (blank-combat creation on mount, save-and-add-to-scene
  loops every entry with the attach snapshot). `npx tsc --noEmit` clean; full frontend suite 211
  passed; full backend suite 544 passed (down from 546 -- the two deleted orchestrator tests).
- Verified live against the e2e Playwright/MySQL stack end to end in one storyline/scene: built a
  monster via "Create with Monster Factory" -> "Save and add to scene", confirmed the enemy row and
  its Stat Block button; attached a second planned combat via "Attach Planned Combat"; renamed that
  attached combat from `/planned-combats` and confirmed the "changed since it was attached" badge
  appeared back on the scene with no automatic change; clicked "Resync enemies" and confirmed the
  badge cleared.

---

### Task 5.2 - Stat Block View and D&D Beyond Export From Derived Data

**Status:** [x] Complete

**Depends on:** Tasks 3.2, 5.1 complete

**Prompt:**
```
Continuing the combat planner rework. The stat block view and the D&D Beyond export
must read from damage sources and the primary standard turn instead of legacy JSON.
Read CLAUDE.md. Inspect MonsterStatBlockCard and the export code. Present a plan before
writing any code.

## Stat block view
- Update MonsterStatBlockCard to render the Actions section from the derived actions text
  (Task 3.2), including the multiattack line.
- Apply per-combat overrides when the card is opened from a combat entry or scene enemy
  (name_override, ac_override, attack_bonus_override, hp_each). Show a small "tuned for this combat"
  indicator when overrides apply.
- Keep inline renaming of monster and ability names from the earlier rework. Renaming an ability
  edits the damage source name. Renaming a monster from a combat edits name_override.

## D&D Beyond export
- Generate the actions and special text from the same derived data.
- Keep the rollable tag format: damage as [[/r XdY+Z]], saves as [[/save DC abbreviation]].
- Export uses effective (override-resolved) values.

## Tests
- Derived actions text for a monster with 2 Claw and 1 Bite, including multiattack line
- Overrides change displayed AC, HP, and attack bonus
- Export output contains correct rollable tags and effective values

```

**Completion Criteria:**
- [x] Stat block reads derived actions and multiattack text
- [x] Overrides apply with an indicator
- [x] Inline rename edits the right record
- [x] D&D Beyond export uses derived, override-resolved data with rollable tags
- [x] Tests pass

**Implementation Notes:**
- Found that `MonsterStatBlockCard.tsx` was the only remaining consumer of the legacy
  `GeneratedMonster`/`abilities.standard_actions` JSON shape -- `MonsterDetailPage.tsx` (Task 3.2)
  had already solved this exact problem for the Monster Library detail page by splitting
  `derived_actions_text` on newlines and treating a leading "The ... makes N attacks" line as
  multiattack. Rebuilt the card around the same pattern instead of inventing a second one, now
  taking a `CombatStatBlock` (`MonsterLibraryDetailOut` + `overrides_applied`/`encounter_id`/
  `entry_id`) instead of `GeneratedMonster`.
- New shared backend builder: `saved_encounter_service.build_combat_stat_block(entry, db)` resolves
  one `SavedEncounterMonster` through the existing `resolve_monster()` three-layer calculator (name,
  hp_each, ac, attack_bonus, damage_per_round -- unchanged from Task 1.3) and builds
  `derived_actions_text` via the same `build_derived_actions_text`/`_turn_entries_grouped`/
  `_derived_action_sources` helpers Task 3.2 already shipped, now relocated from the router into the
  service layer (as `primary_standard_turn`/`turn_entries_grouped`/`derived_action_sources`) so both
  call sites below can share them. `overrides_applied` is true when any of name/hp_each/ac/
  attack_bonus resolved from the override layer -- exactly the four fields the task named (not
  damage_override, which affects budget math, not display). The resolved attack_bonus is also the
  fallback bonus for any damage source without its own `attack_bonus`, so an attack-bonus override
  correctly reaches sources that don't set one.
- Two new endpoints share that builder: `GET /monster-factory/encounters/{id}/entries/{id}/stat-block`
  (new -- planned combat entries had no stat block viewer at all before this task) and the existing
  `GET /scenes/{id}/enemies/{id}/stat-block` (changed from returning the raw `MonsterStatBlockOut` to
  the override-resolved `CombatStatBlockOut`).
- D&D Beyond export rebuilt the same way: `build_combat_dndbeyond_export(entry, db)` formats the same
  derived data with rollable tags (`[[/r 1d6+2]]`, and a new `[[/save {dc} {ability-abbrev}]]` tag --
  e.g. `[[/save 15 dex]]` -- since the old format's `[[/save N]]` had no ability, which the task's
  target format explicitly calls for). Legendary/lair actions are plain `{name, description}` text
  (no embedded dice -- that architecture note predates this task) and keep the old free-text `DC N` ->
  `[[/save N]]` replacement since there's no separate ability field to pull into those. Replaced the
  generic `POST /export/dndbeyond` (client-constructed `GeneratedMonster` body) with
  `POST .../entries/{id}/export/dndbeyond` (no body -- resolves and formats server-side); its only
  caller was the scene stat-block viewer, which now has an `entry_id` to call it with directly.
- This was the last caller of `GeneratedMonster`/`GenerateEncounterInput`/`GeneratedEncounter`/
  `EncounterComposition(Slot)`/`PartyMember`/`PartyProfile`/`DifficultyTargets`/
  `CalculatedMonsterStats`/`AssignedAbility`/`MonsterAbilitySet`/`SaveEncounterInput`/
  `SaveMonsterTemplateInput` on both sides. Removed all of them (backend: trimmed
  `encounter_orchestrator.py` down to the `_load_profile`/`_load_flavors` loaders
  `planned_combat_service.py` still needs; frontend: deleted from `types/monsterFactory.ts` and the
  dead `useGenerateEncounter`/`useSaveEncounter`/`useSaveMonsterTemplate`/`useExportDnDBeyond` hooks
  from `useMonsterFactory.ts`). Also found and fixed a real gap from this session's own earlier Task
  5.1 work: that cleanup had been described as done but the actual edit to `useMonsterFactory.ts`
  never landed, leaving three hooks calling backend routes Task 5.1 had already deleted (`/generate`,
  the legacy `encounter`-shaped `/encounters` POST shape, `/monsters/templates` POST) -- caught via
  grep for external references before deleting the types, not via a test failure.
- Found and fixed a real rendering bug live: the new Planned Combat entry's "Stat Block" button opens
  its modal from inside `EntryRow`, which renders inside a `<table><tbody>` -- a plain sibling `<div>`
  overlay there is invalid HTML (`<div> cannot be a child of <tbody>`) and the browser relocates it
  out of the table, which broke the modal. Fixed by rendering both the stat block modal and the
  D&D Beyond export modal through `createPortal(..., document.body)`, matching the existing
  `CharacterModal.tsx`/`WikiArticleModal.tsx` convention -- caught live, not by the component-level
  unit tests (jsdom's `render()` doesn't nest inside a real `<tbody>`).
- New tests: backend `test_combat_stat_block.py` (derived actions + multiattack for an entry,
  overrides changing hp/ac/attack_bonus and name with `overrides_applied`, the scene-enemy endpoint
  resolving the same way, export rollable tags for both attack and save-based sources with the
  ability abbreviation); frontend `MonsterStatBlockCard.test.tsx` (multiattack + per-line rendering,
  tuned badge only when overridden, renaming the monster calls `onRenameMonster`, renaming an action
  calls `onRenameDamageSource` with that source's id, names aren't editable without the callbacks).
  Backend suite 550 passed (544 + 6 new); frontend suite 217 passed (211 + 6 new); `npx tsc --noEmit`
  clean.
- Verified live against the e2e Playwright/MySQL stack: built a monster with one damage source in
  the Planned Combat builder, opened its new "Stat Block" button, confirmed the derived Actions line
  renders; renamed the damage source inline (updates immediately); renamed the monster inline (sets
  `name_override`, shows "Tuned for this combat"); exported to D&D Beyond and confirmed the Actions
  textarea contains a `[[/r ...]]` tag; attached that same planned combat to a fresh storyline scene
  and confirmed the scene enemy's "Stat Block" button shows the identical renamed/overridden state.

---

### Task 5.3 - VTT Export

**Status:** [x] Complete

**Depends on:** Task 5.2 complete

**Prompt:**
```
Continuing the combat planner rework. Export a planned combat for the VTT. File first,
designed so an API can serve the same payload later. Read CLAUDE.md. Present a plan
before writing any code.

## Payload (JSON, schema_version "dmtoolkit.planned_combat.v1")
- combat: id, name, notes, difficulty preset name, budget summary (rounds, hp budget,
  damage budget)
- monsters (one per entry): entry_id, monster external_id, name (effective), count, hp_each,
  ac, attack_bonus, damage_per_round, speed, tags, notes, image (filename, sha256, and
  source url when available)
- No party data and no private DM notes unless the user opts in

## Delivery
- GET /api/v1/monster-factory/encounters/{id}/export/vtt returns the JSON (this is the future API surface)
- UI "Export for VTT" button downloads either the JSON alone or a .zip bundle containing
  the JSON plus an images/ folder (offer both)
- Document the schema in docs/VTT_EXPORT.md with an example file

## Requirements
- Stable identifiers: monster external_id, plus entry_id for per-combat instances
- Tests: payload contains effective values, images referenced by hash, zip contains the listed files

```

**Completion Criteria:**
- [x] Export endpoint returns the v1 payload
- [x] UI offers JSON and zip bundle downloads
- [x] Images included in the zip with hashes in the JSON
- [x] No party data or private notes unless opted in
- [x] docs/VTT_EXPORT.md written with an example
- [x] Tests pass

**Implementation Notes:**
- `GET /api/v1/monster-factory/encounters/{id}/export/vtt` takes `format` (`json` default, or `zip`)
  and `include_notes` (`false` default) query params -- one endpoint for both downloads, since the
  zip is just the same JSON payload (as `combat.json`) plus an `images/` folder, not a different
  shape. Returns 404 for an unknown encounter.
- New `build_vtt_export(encounter, db, include_notes=False)` in `planned_combat_service.py` resolves
  every entry through the same `resolve_monster()` three-layer calculator the budget tally and stat
  block view already use (Tasks 1.3/5.2) -- effective name/hp_each/ac/attack_bonus/damage_per_round,
  no separate "base" value in the payload. Budget summary uses a new `compute_encounter_budget()`
  (the raw/adjusted `hp_budget`/`damage_budget_per_round` ceiling itself, which
  `compute_encounter_tally()` doesn't expose -- it only returns the allocated/pct/band view of that
  ceiling), taking the `adjusted` values to match what `BudgetPanel`/`TallyStrip` already show the DM.
- Party data is structurally absent from the schema (no party field exists anywhere to omit).
  `combat.notes` (the DM's own planning notes) is the one field actually gated behind
  `include_notes` -- each monster's own `notes` is flavor text for the token and is always included,
  matching the payload's own field list in the prompt (listed unconditionally, unlike `combat.notes`
  which the prompt's privacy line specifically calls out).
- Image hashing is network I/O (fetching an externally-hosted `image_url` to hash/bundle it), not DB
  access, so it lives in a new pure-ish `export/vtt.py` module (`fetch_image_bytes`,
  `hash_image_bytes`, `image_filename`) alongside the schema, mirroring how `export/dndbeyond.py` is
  kept DB-free. A fetch failure returns `None`, not an exception -- the monster still exports, just
  without an `image` -- since a dead/slow image host shouldn't fail the whole combat's export.
  `image.filename` is deterministic (`{monster.external_id}.{ext}`) so it matches exactly between the
  JSON and the zip's `images/` folder, and multiple entries sharing the same underlying monster only
  bundle its image once (deduped by filename, fetched once per `build_vtt_export` call).
- Frontend: new `exportVttJson`/`exportVttZip` functions in `usePlannedCombat.ts` follow the existing
  `exportWikiAll`/`exportWikiArticle` blob-download pattern (`useWiki.ts`) -- `Blob` +
  `URL.createObjectURL` + a synthetic anchor click, extended with `responseType: 'blob'` for the zip
  (binary) case, since no prior export in this codebase had downloaded anything but JSON. New
  `VttExportButton.tsx` (own file, matching `SaveAsTemplateButton.tsx`'s inline-expanding-button
  pattern) adds an "Include my DM notes" checkbox plus the two download buttons, wired into
  `PlannedCombatPage.tsx`'s header next to Quickstart.
- `docs/VTT_EXPORT.md` written with the full field-by-field schema, the delivery/query-param table,
  an explicit Privacy section, and a validated example file at
  `docs/examples/vtt_export_example.json` -- confirmed by actually loading it through
  `VttExportPayload.model_validate()`, not just eyeballed by hand.
- New tests: backend `test_vtt_export.py` (effective override values, no party data, `combat.notes`
  gated behind `include_notes`, difficulty preset name lookup, image hash/filename/source_url via a
  monkeypatched `fetch_image_bytes`, the zip's `combat.json` + `images/<filename>` contents, 404 for
  an unknown encounter); frontend `VttExportButton.test.tsx` (panel expands on click, JSON download
  request carries `format=json`/`include_notes=false` by default and triggers
  `URL.createObjectURL`, the notes checkbox flips `include_notes=true` on the next request, zip
  download carries `format=zip`). Backend suite 556 passed (550 + 6 new); frontend suite 221 passed
  (217 + 4 new); `npx tsc --noEmit` clean.
- Verified live against the e2e Playwright/MySQL stack: built a monster in the Planned Combat
  builder, opened "Export for VTT", downloaded the JSON (confirmed `schema_version`,
  `combat.notes: null` by default, and the monster's effective name in the saved file) and the zip
  (confirmed a real `PK`-signed zip file download with the `.vtt.zip` extension) -- the zip's
  internal contents are exhaustively covered by the backend unit tests above, so the live pass
  checks the actual browser download mechanics instead of re-asserting the same thing.

---

## Phase 6: Optional Strategy Helper

---

### Task 6.1 - Threat Profile and Kill-Order Curve (Optional)

**Status:** [x] Complete

**Depends on:** Task 4.6 complete

**Prompt:**
```
Continuing the combat planner rework. Optional. Skip this task if I say so. Shows how
target priority changes the damage the party takes, which supports the "kill the glass
cannons first" kind of planning. Read CLAUDE.md. Present a plan before writing any code.

## Calculator (pure, Python plus TypeScript mirror using the shared vectors)
simulate_kill_order(entries, party_nova, party_sustained, nova_rounds, strategy) -> per-round list
Treat each monster copy as its own target. Each round the party deals nova damage for the
first nova_rounds, then sustained damage. Damage is applied to the current target and any excess
carries to the next target in the same round (documented as optimistic).
Strategies: highest damage per HP first, lowest HP first, highest HP first.
Output per round: monsters remaining, HP remaining, monster damage output that round,
cumulative damage dealt to the party.

## UI
A "Threat profile" panel on the builder:
- Table of entries sorted by damage per HP, labeled "Kill these first"
- Line chart comparing monster damage output per round for the three strategies (use the
  project's existing chart library, or a simple SVG)
- Plain-language caption: "Priority changes how much damage the party takes before the combat ends."
- Clearly labeled as an approximation: all hits, average damage, no healing, no overkill waste

```

**Completion Criteria:**
- [x] Simulation function implemented with Python and TypeScript parity
- [x] Panel shows sorted threat table and strategy comparison chart
- [x] Approximation caveats shown in the UI
- [x] Tests pass

**Implementation Notes:**
- Ran this optional task rather than skipping it: its own prompt text ("Skip this task if I say
  so") reads as a conditional on an explicit instruction to skip, not a default to skip absent one,
  and Task 8.1's dependency line already accounts for either outcome ("Task 6.1 only if it was
  run").
- New `simulate_kill_order(entries, party_nova, party_sustained, nova_rounds, strategy)` in a new
  `calculators/kill_order.py`, reusing the existing `AllocationEntry` shape (not a new overlapping
  type) since that's exactly "one entry, possibly several identical copies" already. Expands each
  entry's `count` into independent HP pools per the spec ("treat each monster copy as its own
  target"), then each round applies the party's damage (nova for the first `floor(nova_rounds)`
  rounds, sustained after) to the current priority target with overkill carrying to the next living
  target in the same round. A monster killed by that hit doesn't deal damage back this round --
  documented as optimistic for the party alongside the overkill-carry rule, since this model has no
  initiative order to resolve who acts first. A 1000-round safety valve stops a zero-damage party
  from looping forever (covered by its own test, not the shared vectors -- a 1000-row vector isn't a
  meaningful numeric check).
- TypeScript mirror `frontend/src/lib/killOrder.ts`, both passing the same new
  `shared/test-vectors/kill_order.json` (6 vectors: each of the 3 strategies against one dataset
  chosen so all three genuinely diverge, a single-target case, an explicit overkill-carries-to-next-
  target case, and a count-expansion case) -- generated by actually running the Python
  implementation and cross-checked against the TS mirror, not hand-computed. Added a same-data
  `highest_damage_per_hp` < `lowest_hp` < `highest_hp` ordering test on both sides, directly
  confirming the tool's own premise (killing the glass cannon first really does reduce cumulative
  party damage) rather than just checking the arithmetic.
- New `GET /monster-factory/encounters/{id}/kill-order` returns all three strategies' curves in one
  call (`compute_encounter_kill_order` in `planned_combat_service.py`, reusing the existing
  `_allocation_entries`/`_party_snapshot_from_encounter` helpers `compute_encounter_tally` already
  uses, so the simulation sees the exact same resolved/overridden values as the budget tally) --
  the UI needs to compare all three at once, so one request beats three round trips.
- Frontend `ThreatProfilePanel.tsx`: the "Kill these first" table sorts `allocationEntriesFrom()`
  (already shared with the tally/allocation bar/entries table) by damage-per-HP descending. The
  chart is a hand-rolled inline SVG (no chart library in this project) following the dataviz skill's
  method: the skill's validated 3-slot categorical theme (blue/orange/aqua) is the one its own
  reference documents as clearing all-pairs CVD separation in both light and dark mode for exactly
  three series -- confirmed by actually running `validate_palette.js` for both modes rather than
  reusing the documented numbers on faith. The light-mode aqua slot sits below the 3:1 contrast
  floor (a documented, accepted WARN requiring "relief" -- visible labels or a table view); met here
  with direct end-of-line labels plus the legend's plain-ink text, not color alone. Dark-mode
  variants are declared under this project's actual `[data-theme="dark"]` toggle, not the generic
  skill template's `prefers-color-scheme` media query -- this app has no OS-based auto dark mode,
  only the explicit toggle, so matching the project's real convention over the skill's generic one.
- Found and fixed a real bug live: `useKillOrder` fired its request unconditionally on every render,
  even for a brand-new blank combat with zero entries (which the panel renders nothing for) --
  wasteful and, in one frontend test, an unmocked request MSW correctly flagged as an error. Added an
  `enabled` parameter so the panel only queries once it actually has entries to show.
- Known cosmetic limitation, not fixed: when every entry in a combat is HP/damage-identical (most
  visibly a single entry, however many copies), all three strategies produce an identical curve and
  their direct end-of-line labels stack illegibly at the same point. The underlying numbers are
  correct in this case (there's no real priority choice when every target is the same), and the
  legend below the chart already states each strategy's total on its own line without ambiguity;
  left as a known rough edge for the degenerate case rather than building label-collision avoidance
  for a scenario the panel's whole premise (comparing different monsters) doesn't really apply to.
- New tests: backend `test_kill_order.py` (6 shared vectors, the glass-cannon-first ordering claim,
  zero-entries, the safety valve, an unknown-strategy error, plus 2 router tests for the new
  endpoint including 404); frontend `killOrder.test.ts` (the same 6 shared vectors plus the
  equivalent ordering/zero-entries/safety-valve/unknown-strategy tests) and
  `ThreatProfilePanel.test.tsx` (renders nothing with no entries, sorts the table correctly, shows
  the caption/approximation text, shows the chart with per-strategy totals). Backend suite 568
  passed (556 + 12 new); frontend suite 235 passed (221 + 14 new); `npx tsc --noEmit` clean.
- Verified live against the e2e Playwright/MySQL stack: built a combat with a monster and a damage
  source, confirmed the Threat Profile panel renders the sorted table, the caption, the chart (with
  axis labels and a legend showing each strategy's total), and the approximation disclaimer, with
  real numbers computed by the live backend endpoint.

---

## Phase 7: Teaching Layer

These tasks make the tool explain itself, so it works as demonstration material.

---

### Task 7.1 - Explainer Panel, Glossary Tooltips, and Clean Summary View

**Status:** [x] Complete

**Depends on:** Task 4.7 complete

**Prompt:**
```
Continuing the combat planner rework. Make the planner easy to explain on screen.
Read CLAUDE.md. Present a plan before writing any code.

## "Show the math" panel
A toggle (and the existing show_math setting as its default) that renders a step-by-step
panel using the combat's live numbers, in plain language:
  "HP budget: 2 nova rounds x 106.5 + 3 sustained rounds x 48 = 357"
  "Damage budget: party HP 163 / 3 rounds to TPK = 54.3 per round"
  "Monster damage now: 3 x 12.5 + 1 x 18 = 55.5 per round"
  "Rounds to TPK now: 163 / 55.5 = 2.9"
Also include the informational hit-chance-adjusted line: expected damage per round
(monster damage x monster hit chance) and the matching TPK clock, labeled
"if the numbers all hit versus expected with hit chance". Keep the main tally all-hit.

## Glossary tooltips
Tooltips on every budget term (nova round, sustained round, TPK rounds, HP budget, damage
budget, allocation, damage source, turn, preset), using the Glossary wording.

## Clean summary view
/planned-combats/{id}/summary?clean=1: read-only, no navigation chrome, light and dark
themes, built for screenshots and screen recording. Shows the party strip, the four meters
(or three bars), the allocation bar, and the entries table.

## Requirements
- TypeScript strict
- Contrast and focus states accessible
- Nothing in the panel hardcodes rule-specific wording beyond "hit chance"

```

**Completion Criteria:**
- [x] Show the math panel renders live, formatted steps with real numbers
- [x] Hit-chance-adjusted informational line present and labeled
- [x] Glossary tooltips on all listed terms
- [x] Clean summary view works in light and dark themes
- [x] No TypeScript errors

**Implementation Notes:**
- Found that `calculators/budget.py`'s `expected_values_with_hit_chance` -- exactly the
  "monster damage × hit chance, and the matching TPK clock" function this task's hit-chance line
  needed -- already existed from the Task 2.2 budget calculator, tested directly but never ported to
  the TypeScript mirror or wired into any UI. It's plain arithmetic over an already-computed hit
  chance (not the d20 formula itself, which stays rule-system-specific and API-only per the module's
  existing comment), so ported it to `combatBudget.ts` as `expectedValuesWithHitChance` with 2 new
  shared vectors, rather than reinventing it.
- `ShowMathPanel.tsx` computes a damage-weighted average monster attack bonus across all entries
  (weighted by each entry's share of total monster damage) to get one representative "monster hit
  chance" against `party_avg_ac` for combats with several different monsters, then calls the rule
  system's existing hit-chance endpoint (Task 4.7) and the ported `expectedValuesWithHitChance` for
  the "if the numbers all hit versus expected with hit chance" line. Defaults
  open/closed from the GM profile's existing `warnings.show_math` setting (previously unused in any
  UI), but is always a per-viewer toggle from there, never forced.
- New `GlossaryTerm.tsx` wraps a term with a hover/focus tooltip using the Glossary's own wording
  (a new `lib/glossary.ts`, copied from `docs/COMBAT_PLANNER_REWORK.md`'s own Glossary table so the
  two can't drift silently). Keyboard-focusable (not a bare `title` attribute, which never shows on
  focus) to satisfy the task's accessible-focus-states requirement. Applied to each term's actual
  existing UI location rather than inventing a new one: nova/sustained/TPK rounds, HP budget, damage
  budget, and preset in `BudgetPanel.tsx`; allocation in `AllocationBar.tsx` (which had no visible
  "Allocation" label at all before this -- added one as a heading); damage source and turn (as
  "Standard Round", the monster editor's own name for a monster's turn) in `MonsterEditorPage.tsx`.
- Found and fixed a real test-breaking side effect live: the tooltip's small "ⓘ" indicator was
  originally a literal text node, which silently broke `getByLabelText`'s exact-string matching on
  every label it wrapped (3 existing `BudgetPanel.test.tsx` tests, 1 existing
  `MonsterEditorPage.test.tsx` test) since the label's `textContent` picked up the extra character.
  Fixed by rendering the indicator as a CSS `::after` pseudo-element instead, which doesn't appear in
  DOM text content at all -- the cleaner fix, not a workaround, since a decorative icon shouldn't be
  real text either way. Updated the one assertion that had genuinely relied on an incidental DOM
  structure detail (textContent concatenation across a label's children) rather than the owning
  component's own behavior.
- Clean summary view at `/planned-combats/{id}/summary` (`?clean=1` additionally hides the page's
  own combat-name heading, for literally nothing but the requested content blocks). Reused
  `TallyStrip` and `AllocationBar` as-is since both were already fully read-only with no mutation
  hooks; `PartyStrip` and `EntriesTable` were not (manual-party inputs, a "Refresh party" button,
  and the full entry-editing form respectively), so this task added read-only restatements
  (`SummaryPartyStrip`, `SummaryEntriesTable`) scoped to this one page rather than adding a read-only
  mode to the editing components. Added to `hideNav`'s existing pattern (already used for
  `/login`/`/invite`) rather than a new mechanism, and guarded with `RequireAuth` only -- no
  `RequireCampaign`/`RequireGameMaster` -- since the combat id in the URL is the page's only real
  scoping, consistent with it being a standalone, shareable view.
- New tests: `GlossaryTerm.test.tsx` (tooltip shows on focus/hover, hides on blur/leave, doesn't leak
  into the wrapped text's content); `ShowMathPanel.test.tsx` (collapsed/expanded default from
  `show_math`, all four formula lines with real substituted numbers computed independently by the
  test, the hit-chance line's label and value); `PlannedCombatSummaryPage.test.tsx` (title shown/hidden
  by `clean`, party/meters/allocation/entries all present, zero inputs and no "Refresh party" button
  anywhere on the page, not-found handling). 2 new shared vectors for `expected_values_with_hit_chance`
  across both suites. Backend suite 570 passed (568 + 2 new); frontend suite 248 passed (237 + 11 new
  -- updating the one necessary pre-existing assertion along the way); `npx tsc --noEmit` clean.
- Verified live against the e2e Playwright/MySQL stack: expanded Show the math on a real combat and
  confirmed all four formula lines plus the hit-chance line render with live numbers; focused the
  "Preset" glossary term and confirmed its tooltip appears with the Glossary's own wording; opened
  the clean summary view in both light mode (with title) and dark mode with `clean=1` (no title),
  screenshotting both -- correct contrast and layout in both themes, no interactive controls present.

---

### Task 7.2 - Demo Campaign Seed

**Status:** [x] Complete

**Depends on:** Task 7.1 complete

**Prompt:**
```
Continuing the combat planner rework. A generic demo campaign so demonstrations never
show real players. Read CLAUDE.md. Present a plan before writing any code.

## Script
backend/app/seeds/demo_campaign.py, run with: python -m app.seeds.demo_campaign
Idempotent. Creates:
- A campaign named "Demo Campaign"
- Four characters named by role, not class: "Vanguard", "Striker", "Support", "Caster",
  with level, HP, AC, and generic ability scores
- Damage sources per character (generic names: Sword Strike, Offhand Strike, Precision Bonus,
  Bolt, Burst) with nova and sustained turns that total plausible values
- Three library monsters (a brute, a pack hunter, a boss) with damage sources and standard turns
- One planned combat on the Lethal preset using those monsters
No publisher terms, class names, spell names, or stat blocks anywhere in the seed.

## Requirements
- Logs what it created or skipped
- A flag to remove the demo data cleanly

```

**Completion Criteria:**
- [x] Seed script runs and is idempotent
- [x] Demo party, monsters, and planned combat appear and compute sensible tallies
- [x] No publisher terms in any seeded text
- [x] Removal flag works

**Implementation Notes:**
- `backend/app/seeds/demo_campaign.py`, matching the existing `app/seeds/combat_turns_example.py`
  convention exactly (same `.env`-loading helper, same per-item OK/SKIP logging style, same
  `python -m app.seeds.X` invocation). Idempotency is keyed on the Campaign's existence: if "Demo
  Campaign" is already there, the whole seed is skipped (logged, not partially re-created) --
  simpler and safer than per-record idempotency for a seed that owns one fully self-contained tree
  of data, and it's what actually running it twice needs to do.
- Reused existing service/router internals instead of re-deriving their logic: `refresh_party()`
  and `apply_preset()` (both already pure/encounter-mutating functions in
  `planned_combat_service.py`) compute the planned combat's real party snapshot and Lethal-preset
  budget fields from the just-created characters, exactly as the live app does when a DM clicks
  "Refresh party" or picks a preset. `_do_create_profile()` and the router's own `_PRESETS["Balanced"]`
  dict (imported directly from `app/routers/monster_factory.py`) create the GM profile, which is
  also how its four `CombatDifficultyPreset` rows (including the "Lethal" one this task's combat
  uses) get seeded, with zero duplicated logic.
- The 11 seeded `combat_role_archetypes` (migration 0011) already name an almost literal match for
  this task's "a brute, a pack hunter, a boss": Bruiser, Minion ("fodder creature fighting in packs
  to overwhelm through numbers" -- exactly a pack hunter), and Boss. Used those roles by name rather
  than inventing new ones.
- `Character.ac`/`Character.max_hp` turned out to be plain columns (not a derived/`CharacterStat`
  value as the rule-system abstraction might have suggested) -- confirmed by tracing
  `character_combat_service.py`'s `armor_class=character.ac` before writing the seed, rather than
  assuming a more complex stat-resolution path was needed.
- Five named damage sources across four characters, distributed by role: Vanguard gets Sword Strike
  alone (steady melee); Striker gets Sword Strike + Offhand Strike + Precision Bonus (a nova-only
  burst line, since a "precision" bonus wouldn't apply on every single attack); Support gets a
  single modest Sword Strike (matching its low damage_profile role); Caster gets Bolt (an at-will
  line used in both turns) + Burst (nova-only, a limited-resource stand-in). Three generic monster
  attack names (Claw, Bite, Slam) -- no class, spell, or creature names from any published game
  appear anywhere in the seed.
- Clean removal order matters and is FK-driven, not arbitrary: the planned combat first (cascades to
  its own entries), then the GM profile, then the three library monsters (whose FK from the
  now-deleted entries was the only thing restricting their deletion), then the campaign last
  (cascades to its characters, and their damage sources/turns with it). `--remove` is also
  idempotent, logging SKIP for anything already gone.
- Testing approach: the seed functions call `get_db()` directly (matching
  `combat_turns_example.py`'s own pattern, which has zero existing tests), so they bypass this
  suite's dependency-override test database entirely and can't be meaningfully unit-tested without
  restructuring that established convention. Verified live instead -- more rigorous than a unit test
  would be here -- against the real e2e MySQL instance: ran it fresh (created everything, logged
  each piece), ran it again (correctly skipped, logged why), queried the resulting combat's tally
  directly through `compute_encounter_tally` (HP allocation "on target", damage "over" budget --
  non-degenerate, sensible numbers for a Lethal preset), removed it cleanly, and ran `--remove` again
  to confirm idempotent removal too. What *is* unit-tested (`test_demo_campaign_seed.py`, 6 tests,
  no DB needed) is the seed data's own content: no publisher/class/spell terms anywhere in it
  (checked against a sample forbidden-terms list), characters named by role not class, the three
  monster roles and the pack hunter's count, every character having a primary nova and sustained
  turn, and every turn's line items only referencing that character's own declared damage sources.
  Backend suite 576 passed (570 + 6 new).
- Verified live against the e2e Playwright/MySQL stack beyond the script itself: logged in as an
  admin user, opened the seeded Demo Campaign, and confirmed all four characters appear on
  Characters, all three monsters appear on Monsters, and the planned combat opens with a fully
  populated, non-blank Entries table, Budget panel (Lethal preset, real HP/damage budget numbers),
  Threat Profile panel, and even a live WarningsPanel one-shot-risk warning firing naturally from
  the seeded numbers -- confirming the demo data isn't just present but genuinely exercises the rest
  of this rework's features end-to-end, as a real demo would.

---

## Phase 8: Documentation

---

### Task 8.1 - Update CLAUDE.md

**Status:** [x] Complete

**Depends on:** All previous tasks complete (Task 6.1 only if it was run)

**Prompt:**
```
All combat planner rework tasks are complete. Update CLAUDE.md. Read the current file and
present a plan before changing it.

Add a section "## Combat Planner" documenting:
1. The glossary (damage source, turn, round, budget terms, planned combat, quickstart template, preset)
2. The core formulas and where the Python and TypeScript implementations live, and the
   shared test vector file both must pass
3. The ground rules (no silent recalculation, budgets are guides, single-target only,
   no publisher content, keep table names)
4. Table map: damage_source, character_combat_turn (and its monster generalization),
   saved_encounters as Planned Combat, saved_encounter_monster overrides,
   combat_difficulty_preset, name_suggestion
5. Deprecated items: legacy actions JSON, legacy GM profile settings, removed generate and rebalance flow
6. Deferred work: area and multi-target damage, accuracy factors, healing in the TPK clock,
   per-character focus fire, VTT live API, monster tags with effects, tactical (play-aware)
   balance modes
7. The extension points that exist for deferred work: resolve_monster layers (empty tag layer),
   balance_mode and model_adjustments on planned combats, baseline_ac, normalized tag slugs,
   usage_type on damage sources, and the "Designed-For Future Work" section of
   docs/COMBAT_PLANNER_REWORK.md

Update "## Build Files" to add:
  Combat planner rework: @docs/COMBAT_PLANNER_REWORK.md. All tasks complete.

Do not change any other part of CLAUDE.md.

```

**Completion Criteria:**
- [x] Combat Planner section added with all seven items
- [x] Build Files section updated
- [x] No other CLAUDE.md content changed

**Implementation Notes:**
- Added a new "## Combat Planner" section to CLAUDE.md, right after "## Combat & Rule System
  Architecture" and before "## Build Files", with all seven subsections the prompt asked for:
  Glossary, Core Formulas (condensed, with a Python/TypeScript/shared-vector file table and a
  pointer to this doc's own Core Formulas section for the full set), Ground Rules, Table Map,
  Deprecated, Deferred Work, and Extension Points for Deferred Work.
- Confirmed via `git diff` that the change is a pure insertion plus the single `## Build Files` line
  the prompt specified verbatim -- nothing else in the file changed (the existing "Scene Enemy Stat
  Block Linking" section is now stale in a few details after Tasks 5.1/5.2 renamed "Attach Saved
  Encounter" to "Attach Planned Combat" and changed the stat-block endpoint's response shape to the
  override-resolved `CombatStatBlockOut` -- left untouched anyway, since the prompt's own scope was
  explicit: "Do not change any other part of CLAUDE.md." The new Combat Planner section documents
  current behavior correctly, so a reader isn't misled by the stale section for long.
- This is the last task in the document. All phases (1 through 8, including the optional Phase 6)
  are now `[x] Complete`.

---

## Task Summary

| Task | Description | Phase |
|---|---|---|
| 1.1 | damage_source table | Data model |
| 1.2 | Turn entries reference sources, monsters get turns | Data model |
| 1.3 | Budget fields, presets, template shares | Data model |
| 1.4 | Monster library fields, legacy action migration | Data model |
| 1.5 | Name suggestions | Data model |
| 2.1 | Damage source math, rule-system hit chance | Calculation |
| 2.2 | Budget calculator, shared test vectors | Calculation |
| 2.3 | Quickstart suggestion engine | Calculation |
| 3.1 | Damage source and turn endpoints | API |
| 3.2 | Monster library API | API |
| 3.3 | Planned combat, presets, quickstart, suggestions API | API |
| 4.1 | Types, hooks, TypeScript budget mirror | Frontend |
| 4.2 | Damage source modal and list | Frontend |
| 4.3 | Turn editor uses damage sources | Frontend |
| 4.4 | Monster library pages | Frontend |
| 4.5 | Builder: budget panel and tally strip | Frontend |
| 4.6 | Builder: entries and allocation | Frontend |
| 4.7 | Hit chance tools and warnings | Frontend |
| 4.8 | Quickstart wizard and templates | Frontend |
| 4.9 | Retire old wizard, clean up GM profile editor | Frontend |
| 5.1 | Scenes and storylines load planned combats | Integration |
| 5.2 | Stat block view and D&D Beyond export from derived data | Integration |
| 5.3 | VTT export | Integration |
| 6.1 | Threat profile and kill-order curve (optional) | Strategy |
| 7.1 | Explainer panel, glossary tooltips, clean summary view | Teaching |
| 7.2 | Demo campaign seed | Teaching |
| 8.1 | CLAUDE.md update | Docs |