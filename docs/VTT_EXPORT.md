# VTT Export

A planned combat can be exported for import into a VTT (virtual tabletop).
This is file-first: the same JSON shape is returned by the HTTP endpoint
below, so a future first-class API can serve it unchanged.

## Schema version

`dmtoolkit.planned_combat.v1`

The `schema_version` field identifies the payload shape. Any breaking change
to the fields below ships as a new version string (`...v2`), never a silent
change to `v1`.

## Delivery

```
GET /api/v1/monster-factory/encounters/{encounter_id}/export/vtt
```

Query parameters:

| Param           | Default  | Values        | Meaning |
|------------------|----------|---------------|---------|
| `format`         | `json`   | `json`, `zip` | `json` returns the payload below alone. `zip` returns the same payload (as `combat.json`) bundled with an `images/` folder containing every monster image referenced in the JSON, keyed by the same filename the JSON's `image.filename` uses. |
| `include_notes`  | `false`  | `true`, `false` | See **Privacy** below. |

The UI's "Export for VTT" button (on a planned combat's page) offers both
downloads, plus a checkbox for `include_notes`.

## Privacy

- **No party data is ever included.** The payload has no party composition,
  HP, AC, or damage fields anywhere.
- **`combat.notes` (the DM's own planning notes on the combat) is omitted
  (`null`) unless `include_notes=true` is passed.** This is the one field in
  the payload gated behind an explicit opt-in.
- Each monster's own `notes` field is always included -- it's flavor text
  meant for the token/stat block, not a private planning note.

## Payload shape

```jsonc
{
  "schema_version": "dmtoolkit.planned_combat.v1",
  "combat": {
    "id": "combat-uuid",
    "name": "Goblin Ambush",
    "notes": null,                        // see Privacy above
    "difficulty_preset_name": "Medium",    // null if the combat has no preset
    "budget": {
      "expected_rounds": 4.0,
      "hp_budget": 180.0,
      "damage_budget_per_round": 23.3
    }
  },
  "monsters": [
    {
      "entry_id": "entry-uuid",            // this combat's copy of the monster
      "external_id": "monster-external-uuid", // stable across combats/libraries
      "name": "Goblin Boss",               // effective name (name_override if set)
      "count": 1,
      "hp_each": 21,                       // effective (per-combat override if set)
      "ac": 17,                            // effective
      "attack_bonus": 4,                   // effective
      "damage_per_round": 11.5,            // effective, from damage sources + primary turn
      "speed": 30,
      "tags": ["goblinoid", "boss"],
      "notes": "Always included -- flavor text for the token.",
      "image": {
        "filename": "monster-external-uuid.png",
        "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        "source_url": "https://cdn.example.com/monsters/abc123.png"
      }
    },
    {
      "entry_id": "entry-uuid-2",
      "external_id": "monster-external-uuid-2",
      "name": "Goblin",
      "count": 3,
      "hp_each": 7,
      "ac": 15,
      "attack_bonus": 4,
      "damage_per_round": 5.0,
      "speed": 30,
      "tags": [],
      "notes": null,
      "image": null
    }
  ]
}
```

### Field notes

- **`monsters` has one entry per planned combat entry, not one per unique
  monster.** A combat with 3 goblins from the same library monster is one
  `monsters[]` row with `count: 3`, not three rows.
- **`entry_id`** identifies this specific combat's copy of the monster --
  use it to correlate back to the DM Toolkit combat if the VTT round-trips
  anything. **`external_id`** identifies the underlying monster itself and
  is stable across every combat that uses it (including library monsters
  reused in several combats).
- **Effective values** (`name`, `hp_each`, `ac`, `attack_bonus`,
  `damage_per_round`) are already resolved through this combat's own
  overrides -- the same three-layer resolution (library value, then this
  entry's override if set) the budget tally and stat block view use. There
  is no separate "base" value in this payload; a VTT import only ever needs
  what this combat actually uses.
- **`image`** is `null` whenever the monster has no image, or the image
  couldn't be fetched to hash at export time (a transient failure never
  fails the whole export -- the monster is still exported, just without an
  image). When present, `filename` is the exact path to look for under
  `images/` in the `.zip` download, and `sha256` lets the VTT (or any
  consumer) verify the bundled file, or skip re-downloading an image it
  already has cached under that hash.

## Example file

A complete example payload lives at
[`docs/examples/vtt_export_example.json`](examples/vtt_export_example.json).

## Zip bundle layout

```
goblin-ambush.vtt.zip
├── combat.json          # the exact payload above
└── images/
    └── monster-external-uuid.png   # one file per monster with an image,
                                     # named to match its image.filename
```
