"""Pure derivation of a monster's Auto Turn (Combat Planner rework Task 1.2).

No database access. The service layer loads a monster's turns and damage
sources, converts them to the input shapes below, and applies whichever
candidate derive_auto_turn() returns.
"""
from __future__ import annotations

from pydantic import BaseModel


class AutoTurnLineItemInput(BaseModel):
    """One line item's resolved shape, as needed for auto-turn derivation."""

    damage_source_id: int | None
    is_at_will: bool
    average: float
    quantity: int = 1


class AutoTurnTurnInput(BaseModel):
    """One existing turn (standard or variant) owned by the monster."""

    turn_id: int
    sort_order: int
    line_items: list[AutoTurnLineItemInput]

    @property
    def is_all_at_will(self) -> bool:
        return len(self.line_items) > 0 and all(li.is_at_will for li in self.line_items)

    @property
    def total(self) -> float:
        return sum(li.average * li.quantity for li in self.line_items)


class AutoTurnSourceInput(BaseModel):
    """One standalone at-will damage source owned by the monster."""

    source_id: int
    sort_order: int
    average: float


class AutoTurnCandidate(BaseModel):
    """The chosen Auto Turn candidate — either an existing turn or a single source."""

    kind: str  # "turn" | "source"
    turn_id: int | None = None
    source_id: int | None = None
    total: float
    sort_order: int


def derive_auto_turn(
    turns: list[AutoTurnTurnInput],
    standalone_sources: list[AutoTurnSourceInput],
) -> AutoTurnCandidate | None:
    """Pick the monster's Auto Turn: the highest-total candidate among

    1. every turn whose line items are all at_will (this is how a
       multiattack is represented — one turn, one source at quantity 3), and
    2. every at_will source not already referenced by any of the monster's
       turns, considered on its own at quantity 1.

    Ties go to the candidate with the lowest sort_order. Returns None when
    there are no candidates at all (no at_will sources defined).
    """
    candidates: list[AutoTurnCandidate] = []
    referenced_source_ids: set[int] = set()

    for turn in turns:
        for item in turn.line_items:
            if item.damage_source_id is not None:
                referenced_source_ids.add(item.damage_source_id)
        if turn.is_all_at_will:
            candidates.append(
                AutoTurnCandidate(
                    kind="turn", turn_id=turn.turn_id, total=turn.total, sort_order=turn.sort_order,
                )
            )

    for source in standalone_sources:
        if source.source_id in referenced_source_ids:
            continue
        candidates.append(
            AutoTurnCandidate(
                kind="source", source_id=source.source_id, total=source.average, sort_order=source.sort_order,
            )
        )

    if not candidates:
        return None

    candidates.sort(key=lambda c: (-c.total, c.sort_order))
    return candidates[0]
