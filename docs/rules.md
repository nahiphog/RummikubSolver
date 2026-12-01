# Classic online v1 — implementation contract

Baseline: [2025 English Classic manual](https://rummikub.com/wp-content/uploads/2025/06/4600-0236-0013-EN-_rummikub-Classic.pdf). Context: [Wikipedia](https://en.wikipedia.org/wiki/Rummikub). The application locks each room to `classic-online-v1`; it does not mix legacy rule variants.

## Online decisions

These explicit product policies settle behavior that must be deterministic in software:

- Exclude jokers from starting draws. Draw without replacement among tied leaders until one wins. Return all tiles before dealing.
- A draft is private to its owner. Other players continue to see the last committed board.
- Numbered run tiles must be ordered. The user places jokers at the intended position. A group joker does not acquire a permanent color restriction.
- Releasing a table joker is a server-validated action. All remaining sets must be valid immediately after its removal. This provides a checkable transition before reuse.
- A released joker must end in a genuinely new set, not an existing set identifier. Final validity, tile conservation and at least one rack contribution are checked independently.
- Invalid submissions return an error without ending the turn. The timer continues.
- Timeout does not automatically submit a draft. A valid unsubmitted draft is discarded with a one-tile draw. An incomplete changed draft is discarded with a three-tile draw. A reset draft is treated as unchanged.
- A player must reset the draft before choosing to draw. Drawing cannot leave draft changes committed.
- Draw all remaining pool tiles when the requested penalty exceeds the pool.
- End after a full cycle of passes with an empty pool. This is an explicit casual adaptation, not proof of absence of possible moves.
- Tied blocked winners split the positive score equally and each gain a win. Scores retain their fractional numeric values; the UI rounds only for display.
- Series standings compare wins, then score. Exact ties share victory. Each series has one game per player, with a fresh starting draw each game.
- Disconnects do not pause a game. A restart grants the interrupted turn a fresh minute. A submitted command is durable before its acknowledgment.
- Any player may abandon a room. The incomplete game receives no score.

## Invariants

Every committed game state contains all 106 distinct physical tile IDs exactly once across pool, racks and board. Every final meld is valid. Table tiles cannot be returned to a rack. Only the active player may edit. Player views include only their own tiles and the public table until game end.

## Deferred work

An exhaustive move-search engine, strict stalemate detection, richer joker-operation witnesses for arbitrary staging orders, drag interactions, custom rack ordering, and horizontally scaled room ownership are separate follow-up features.
