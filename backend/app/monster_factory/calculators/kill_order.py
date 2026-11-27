"""Kill-Order Curve -- Task 6.1 (optional).

Pure calculator, no database access. Simulates how target-priority strategy
changes the damage the party takes before a combat ends, supporting "kill
the glass cannons first" kind of planning. Mirrored in
frontend/src/lib/killOrder.ts; both must pass shared/test-vectors/kill_order.json.

This is explicitly an approximation, not a combat predictor: it assumes
every attack hits (no hit chance), average damage every round (no variance),
no healing, and no overkill waste (excess party damage in a round carries
over to the next living target rather than being wasted on an already-dead
one). A monster killed by the party's damage earlier in the same round does
not get to deal damage back that round -- also optimistic for the party,
since this tool has no initiative order to resolve who acts first.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from .budget import AllocationEntry

KillOrderStrategy = Literal["highest_damage_per_hp", "lowest_hp", "highest_hp"]


class KillOrderTarget(BaseModel):
    """One monster copy, expanded from an AllocationEntry's count."""

    hp: float
    damage_per_round: float


class KillOrderRoundResult(BaseModel):
    round: int
    monsters_remaining: int
    hp_remaining: float
    monster_damage_this_round: float
    cumulative_party_damage: float


_MAX_ROUNDS = 1000  # safety valve against a zero-damage party never finishing


def _expand_targets(entries: list[AllocationEntry]) -> list[KillOrderTarget]:
    """"Treat each monster copy as its own target" -- one entry with count=3
    becomes three independent HP pools, not one pool of 3x the HP."""
    targets: list[KillOrderTarget] = []
    for entry in entries:
        for _ in range(entry.count):
            targets.append(KillOrderTarget(hp=float(entry.hp_each), damage_per_round=entry.damage_per_round_each))
    return targets


def _sort_targets(targets: list[KillOrderTarget], strategy: KillOrderStrategy) -> list[KillOrderTarget]:
    if strategy == "highest_damage_per_hp":
        return sorted(targets, key=lambda t: (t.damage_per_round / t.hp) if t.hp > 0 else float("inf"), reverse=True)
    if strategy == "lowest_hp":
        return sorted(targets, key=lambda t: t.hp)
    if strategy == "highest_hp":
        return sorted(targets, key=lambda t: t.hp, reverse=True)
    raise ValueError(f"Unknown strategy: {strategy!r}")


def simulate_kill_order(
    entries: list[AllocationEntry],
    party_nova: float,
    party_sustained: float,
    nova_rounds: float,
    strategy: KillOrderStrategy,
) -> list[KillOrderRoundResult]:
    """Round-by-round simulation. Each round: the party deals its full nova
    (for the first floor(nova_rounds) rounds) or sustained damage to the
    current priority target, with any excess carrying to the next living
    target in target-priority order within that same round. Then every
    monster still alive deals its damage_per_round back to the party.
    """
    targets = _sort_targets(_expand_targets(entries), strategy)
    remaining_hp = [t.hp for t in targets]
    damage_per_round = [t.damage_per_round for t in targets]

    results: list[KillOrderRoundResult] = []
    cumulative_party_damage = 0.0
    round_num = 0

    while any(hp > 0 for hp in remaining_hp) and round_num < _MAX_ROUNDS:
        round_num += 1
        party_damage = party_nova if round_num <= nova_rounds else party_sustained

        excess = party_damage
        for i, hp in enumerate(remaining_hp):
            if excess <= 0:
                break
            if hp <= 0:
                continue
            applied = min(hp, excess)
            remaining_hp[i] -= applied
            excess -= applied

        monster_damage_this_round = sum(
            dpr for hp, dpr in zip(remaining_hp, damage_per_round) if hp > 0
        )
        cumulative_party_damage += monster_damage_this_round

        results.append(KillOrderRoundResult(
            round=round_num,
            monsters_remaining=sum(1 for hp in remaining_hp if hp > 0),
            hp_remaining=sum(hp for hp in remaining_hp if hp > 0),
            monster_damage_this_round=monster_damage_this_round,
            cumulative_party_damage=cumulative_party_damage,
        ))

    return results
