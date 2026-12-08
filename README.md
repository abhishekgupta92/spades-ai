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

All of it from `sim/simulate.js`, playing full games to 500 with the seats swapped
every other game. Two baselines: **random** plays a uniformly random legal card, and
**naive** is a plausible beginner — bids its aces and guarded kings, grabs a trick
whenever it can, leads its highest card. Both are honest opponents in the sense that
they follow the rules; neither counts anything.

`expert` is the engine as shipped. `strong` is the same heuristics with the search
layer switched off, which is how we can price the search.

| Matchup | Games | Win rate | Points per hand |
|---|---|---|---|
| expert vs **random** | 400 | **99.0%** | 39.1 vs 9.8 |
| expert vs **naive** | 400 | **93.3%** | 44.8 vs 23.6 |
| strong vs random | 4,000 | 97.2% | 37.7 vs 11.3 |
| strong vs naive | 4,000 | 88.1% | 42.7 vs 26.1 |
| **expert vs strong** | 700 | **62.2%** | 37.0 vs 29.9 |

That last row is the one worth dwelling on. The two sides bid identically and share
every heuristic; the only difference is that one of them samples and rolls out when
the top two candidates are close. It wins 62.2% of games against itself. It also
makes its own nils far more often (63.1% against 53.7%) and takes fewer bags, which
is where you would expect a search that scores rollouts with the real scoring
function to show up.

Measured at a fixed 40 samples per decision so the runs are reproducible. The app
allows up to 400 within a 120 ms budget, so the shipped engine is at least this
strong.

### Against an equal

Win rates against weak bots flatter everyone. These are the rates in self-play,
which is the honest picture of how it handles a hand:

| | per hand |
|---|---|
| Set (failed its contract) | 11.1% |
| Bags taken | 1.44 |
| Bag penalties per *game* | 1.28 |
| Nil bid on | 16.4% of hands |
| Nil made | 53.1% |
| Blind nil bid | never — see STRATEGY.md §1.3.5 |

A set rate near 11% and 1.4 bags a hand is roughly what good players run at. Nil at
53% against an engine that knows exactly how to attack one is honest rather than
impressive: a strong defence breaks nils, which is also why the same engine makes
75–78% of its nils against the baselines — and why that 53% fell from 54.5% once
§4.1b and §4.6b taught *both* sides to hunt a nil harder.

One number looks wrong and is not: against `random` the engine takes 2.5 bags a hand
and nearly three bag penalties a game. That is structural, not a leak. Random bots are
set on a third of their hands, and the tricks they fail to take have to go somewhere.
Against opponents who can hold their contract the same engine takes 1.4.

### What the measurements changed

Three rules in STRATEGY.md exist because the simulator contradicted either the
published advice or my own first draft:

- **Blind nil is not worth bidding, even when you are losing** (§1.3.5). The usual
  argument is that it is a bad bet you take because the hand is lost anyway. Properly
  guarded it fires on 1% of hands, is made 26% of the time, costs 1.4 points a hand —
  and the win rate does not move. It buys no wins, so the engine declines it.
- **Do not chase a set you cannot reach** (§6.2). Entering "set them" mode whenever
  the opponents had not yet made their bid cost three bag penalties a game, 300 points
  thrown away per game, for sets that were never reachable.
- **Duck under an opponent's live nil, but only under a small card** (§4.6). Ducking
  under anything at all is worth nothing; ducking only when an 8 or lower holds the
  trick is worth 2.3 points a hand and drops their nil success from 63.9% to 59.9%.

- **Attack a nil by where its escapes have gone, not just by leading low** (§4.1b,
  §4.6b). "Lead low" says nothing about which suit. Scoring each suit by the lowest
  rank neither in your hand nor yet played — the best card anyone left could duck with
  — and attacking the highest one, then widening the duck rule by the same count,
  is worth half a point a hand and takes their nil success down again.

Three more ideas were measured and thrown away, which is the point of having a
simulator:

- **Bidding up when an opponent goes nil.** Only three players are contesting thirteen
  tricks, so the books say bid one more. It costs about a third of a point a hand at
  every setting tried and does not dent their nil success.
- **Leading where the nil's partner is void**, so they cannot overtake and rescue it.
  Monotonically worse the harder it was applied.
- **Stopping once your contract is in, to save bags.** This is the one that sounds
  most obviously right. It does cut bags — four different versions cut bag penalties
  by 9% to 25% — and every one of them lost points, from 0.17 to 1.31 a hand. A set is
  worth ten times the bid plus the contract it denies, and that outruns the bags it
  costs to chase. The numbers are in STRATEGY.md §6.2.

And two tuned constants came out against the guides: do not shade the first bidder
down, and do not bid up behind a partner's nil. Both are explained where they appear.

---

## Running it

Nothing to install.

```bash
git clone https://github.com/abhishekgupta92/spades-ai.git
```

Open `index.html`. Everything loads as ordinary classic scripts — no modules, no
`fetch`, no external resources of any kind — so it runs from the filesystem as well as
over HTTP. The service worker is the one part that needs HTTP, so installing it to a
home screen means using the hosted copy or a local server.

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

```bash
node sim/review.js games.json --worst 15
```

`simulate.js` takes `--a` and `--b` from `expert` (heuristics + search), `strong`
(heuristics only), `naive` (a plausible beginner) and `random`, plus `--games`,
`--target`, `--samples` and `--seed`. `tune.js` does coordinate descent over the
constants in STRATEGY.md, seating each candidate against the current reference and
scoring it by points per hand. `review.js` takes the games the app exports and asks,
of every one of your turns, what the engine would have done and which numbered rule it
was following — see [docs/REVIEW.md](docs/REVIEW.md).

---

## Layout

| File | What it is |
|---|---|
| `STRATEGY.md` | The strategy specification. Start here. |
| `docs/REVIEW.md` | How finished games are kept, exported and reviewed |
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
| `sim/simulate.js`, `sim/tune.js` | Headless measurement and tuning |
| `sim/review.js` | Replays your own finished games and prices every decision |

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
