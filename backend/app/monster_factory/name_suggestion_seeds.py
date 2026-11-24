"""Literal seed data for the name_suggestions table (Combat Planner rework Task 1.5).

Single source of truth, imported by both the migration (which writes the rows)
and the blocklist test (which checks the content without needing a live DB).
No trademarked/proprietary creature names — public-domain mythology and
generic fantasy archetype names only.
"""

# "Hex" is deliberately omitted here: it already exists as an AbilityFlavor
# name, and the migration seeds those separately (queried live from the
# ability_flavors table, not duplicated here).
DAMAGE_SOURCE_EXTRA_SEEDS: list[str] = [
    "Sword Strike",
    "Dagger Stab",
    "Bow Shot",
    "Bolt",
    "Burst",
    "Smite",
]

MONSTER_NAME_SEEDS: list[str] = [
    # Humanoids
    "Bandit", "Cultist", "Guard", "Scout", "Knight", "Archer", "Mage", "Thug",
    "Raider", "Marauder", "Soldier", "Assassin", "Apprentice", "Acolyte",
    "Brigand", "Outlaw",
    # Animals
    "Wolf", "Bear", "Boar", "Giant Spider", "Serpent", "Giant Rat",
    "Dire Wolf", "Panther", "Hawk", "Viper", "Lizard", "Crocodile",
    # Undead
    "Skeleton", "Zombie", "Ghoul", "Wraith", "Shade", "Specter", "Revenant",
    "Mummy", "Banshee",
    # Folklore
    "Oni", "Djinn", "Troll", "Ogre", "Harpy", "Minotaur", "Griffon", "Hydra",
    "Wyvern", "Drake", "Golem", "Treant", "Imp", "Giant", "Cyclops", "Satyr",
    "Centaur", "Gargoyle", "Werewolf", "Vampire", "Naga", "Basilisk", "Chimera",
    # Generic roles
    "Brute", "Skirmisher", "Sentinel", "Warden", "Stalker", "Reaver",
    "Vanguard", "Berserker", "Ambusher",
]

# Terms that must never appear (case-insensitive substring) in MONSTER_NAME_SEEDS.
MONSTER_NAME_BLOCKLIST: list[str] = [
    "beholder",
    "mind flayer",
    "illithid",
    "displacer beast",
    "owlbear",
    "tarrasque",
    "gelatinous cube",
    "rust monster",
    "umber hulk",
]
