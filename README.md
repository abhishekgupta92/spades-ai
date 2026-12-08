# Spades

Partnership Spades against an AI that counts cards, plays to a real objective
function, and searches when the heuristics are close. One page, no build step, no
network, no accounts. Add it to your home screen and it works with the radio off.

**Play it: https://abhishekgupta92.github.io/spades-ai/**

You sit South and partner Ivo; Rhea and Mara are the opposition. All three AI seats
play the full strength described in [STRATEGY.md](STRATEGY.md) — there are no
difficulty levels and nobody is holding back.

---

## What is actually in here

The game is the easy part. The point of this repository is the engine, and
[STRATEGY.md](STRATEGY.md) is its specification: bidding arithmetic, nil play from
both sides of the table, the leading and following rules, ruffing, bag management,
and the endgame. Every rule there is numbered, and the numbers appear in the code, so
you can read a line like `'5.4.3 shed the king when partner has already won it'` in
`js/play.js` and go find out why.

Three things make it play well rather than merely legally:

**It prices every decision in points.** Not "avoid bags" but: a bag is worth `+1`
when the team has fewer than six, about `-4` from six to eight, and `-99` when it is
the tenth. Setting a 4-bid is worth a 80-point swing. Those numbers decide, for
instance, whether to take a trick you do not need in order to deny the opponents
theirs.

**It counts.** Every card played, every void the moment a player fails to follow
suit, the highest outstanding spade, how many tricks each side still needs. From that
it picks one of six modes before each card — covering a partner's nil, attacking an
opponent's, chasing the contract, chasing a set, or ducking everything — and plays
the rules for that mode.

**It searches when it is unsure.** The heuristics return a *ranked* list. If the top
choice is clearly best it is played immediately. If it is close, the engine samples
complete deals of the unseen cards consistent with every void it has inferred, plays
each candidate out to the end of the hand, and scores the result with the real
scoring function — bag penalty and all. The sampler never sees another player's
cards; it draws only from cards that seat genuinely has not seen.

---

## Measured strength

<!--RESULTS-->

---

## Running it

Nothing to install.

```bash
git clone https://github.com/abhishekgupta92/spades-ai.git
```

Open `index.html`. The scripts are plain classic scripts, so it works straight off
the filesystem as well as over HTTP.

Tests and simulations need Node (any recent version), and have no dependencies:

```bash
node test/run-tests.js
```

```bash
node sim/simulate.js --games 2000 --a expert --b random
```

```bash
node sim/tune.js --games 4000 --rounds 2
```

`simulate.js` takes `--a` and `--b` from `expert` (heuristics + search), `strong`
(heuristics only), `naive` (a plausible beginner) and `random`, plus `--games`,
`--target`, `--samples` and `--seed`. `tune.js` does coordinate descent over the
constants in STRATEGY.md, seating each candidate against the current reference and
scoring it by points per hand.

---

## Layout

| File | What it is |
|---|---|
| `STRATEGY.md` | The strategy specification. Start here. |
| `js/cards.js` | Card encoding, shuffling, a seeded RNG |
| `js/rules.js` | Legal plays, trick resolution, scoring — no strategy |
| `js/counting.js` | The public record: cards played, voids, what is outstanding |
| `js/bidding.js` | Hand evaluation and the bid (STRATEGY.md §1) |
| `js/play.js` | Card selection (§2–§6) — the heart of it |
| `js/search.js` | Consistent-deal sampling and rollouts (§7) |
| `js/engine.js` | The hand state machine, shared by UI, simulator and rollouts |
| `js/game.js` | A match: hands, scores, bags, `localStorage` |
| `js/ui.js`, `js/avatars.js` | The table and the four characters |
| `test/run-tests.js` | Unit tests for the rules and scoring |
| `sim/` | Headless measurement and tuning |

---

## House rules

Standard partnership Spades, 13 tricks, spades must be broken before they can be led.
Make your bid for `10 x bid` and `+1` per overtrick; miss it and lose `10 x bid`.
Ten bags costs 100 points and resets the count. Nil is `±100`, blind nil `±200` and is
only offered when your team is 100 or more behind. When one partner bids nil, the
other's contract is scored on their own tricks, and any trick the nil bidder steals
lands on the team as a bag. First to the target — 200, 300 or 500 — wins.

## Licence

MIT.
