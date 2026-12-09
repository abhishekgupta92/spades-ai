# Reviewing your own games

The app keeps every finished game, so that later you can ask what you should
have done differently. Nothing leaves the device unless you ask it to.

## What is stored

Two keys, kept apart on purpose:

| key | holds |
|---|---|
| `spades-ai.v1` | the game in progress, so a reload resumes it |
| `spades-ai.log.v1` | the last 60 games |

They are separate so that starting a new game never throws a record away.

A game is kept when it reaches the target *and* when it is abandoned or
replaced by a new one, marked `end: "target"` or `end: "abandoned"`. Keeping
only the games that finish would quietly bias the record towards long games
and games that were going well — and most games never reach 500. The reviewer
prints how many of a batch were left part-played, because their last hand is
ordinary play rather than a push for the target.

A record is small because a hand does not need its deal:

```json
{ "v": 1, "id": "gm4x1a2b3", "at": "2026-12-09T04:05:00.000Z",
  "target": 500, "end": "target", "winner": "us", "scores": [503, 274], "seat": 0,
  "hands": [ { "n": 1, "first": 1, "bids": [3, "nil", 4, 2],
               "tricks": [3, 0, 5, 5], "delta": [30, -100],
               "bagsIn": [0, 0], "moves": [12, 25, 3, 40, ...] } ] }
```

`first` is who led trick one and `moves` is all 52 cards in the order they
fell. Four cards make a trick, the trick's winner leads the next, so who
played each card is implied — and from that, every player's thirteen. That is
the whole replay. No deal, no seed, no RNG state.

## Getting the games out

At the bottom of the menu, under the finished-game count:

- **Copy** — the whole log as JSON on the clipboard.
- **Download** — the same as `spades-games-YYYY-MM-DD.json`.
- **Sync…** — reveals a field for an endpoint URL.

The count beside them reads `6 games kept · not syncing` while no URL is set,
so a game going nowhere says so rather than looking filed.

Sync is **off until you paste a URL**, and the URL lives only in this
browser's localStorage. It is never in the repository, because the repository
is public. The app makes no other network call of its own; it must keep
working from `file://` with the wifi off. A URL that is not `https://` is
refused rather than sent in the clear.

## Sending finished games to a spreadsheet

Make a Google Sheet, then **Extensions → Apps Script**, and paste:

```js
function doPost(e) {
  var rec = JSON.parse(e.postData.contents);
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  if (sh.getLastRow() === 0) sh.appendRow(['id', 'at', 'winner', 'us', 'them', 'hands', 'json']);
  sh.appendRow([rec.id, rec.at, rec.winner, rec.scores[0], rec.scores[1],
                rec.hands.length, JSON.stringify(rec)]);
  return ContentService.createTextOutput('ok');
}
```

Deploy → New deployment → **Web app**, execute as yourself, access **Anyone**,
and paste the `https://script.google.com/macros/s/.../exec` URL into the
Sync… field. The app posts `mode: 'no-cors'`, so it neither needs nor reads a
reply; a failed post costs nothing, because the game stays in the local log
either way.

Keep that URL to yourself. Anyone who has it can append rows.

## Asking what you should have done

```bash
node sim/review.js games.json              # a summary
node sim/review.js games.json --worst 15   # the costliest decisions
pbpaste | node sim/review.js -             # straight from Copy
```

It asks two different questions of every hand.

1. **Per decision.** At each of your turns it rebuilds the position you
   actually faced — your cards, what had been played, what you could know —
   and asks the engine to choose. Where you differed, it records the rule the
   engine was following. Disagreement is not a mistake; a *pattern* in the
   rules is the signal. Six most-disagreed rules are printed, keyed to the
   numbered rules in [STRATEGY.md](../STRATEGY.md).
2. **Per hand.** The counterfactual: deal the same cards again, keep the same
   bids, and let the engine play your seat against the same three opponents.
   The difference in hand points is what the seat was worth in each pair of
   hands. That is the "points the seat cost you" line.

### Reading the agreement number honestly

The engine's search is sampled, so it does not even agree with *itself* every
time. Replaying two engine-played games through the reviewer:

| samples per decision | agreement with the engine |
|---|---|
| 5 | 74.5% |
| 40 (the default) | 79.3% |
| 200 | 83.3% |

So ~80% is the ceiling, not 100%. A human seat measured at 25% is 25 against
a ceiling of 80 — still a long way below, but not as far as it looks. Compare
runs at the same `--samples`, never across.

A naive seat (always the highest legal card) through the same reviewer, for
scale:

```
agreed with the engine      24.5%  (506 real choices)
points the seat cost you    10.7 per hand
bid exactly right           32.7%
bid under / over            23.1% / 44.2%
set                         17.3% of hands
their nils you broke         0.0% of 2
```

## A standing review

The useful version of this is not running it once. A scheduled task — in
Claude Code, `/schedule` — every three days, roughly:

> Read the games sheet. Take the rows added since last time, feed their `json`
> column to `node sim/review.js`, and tell me the pattern: which numbered rule
> I keep playing against, whether I am bidding over or under, and the three
> hands worth replaying. If nothing is new, say so in one line.

Three days is roughly right because a handful of games is too few to tell a
leak from a bad deal — the per-hand counterfactual is noisy over ten hands and
steady over a hundred. Have it keep the timestamp of the last row it read, and
write that only *after* the report, so a failed run repeats rather than skips.

Two things the prompt has to say, or the report comes out wrong: that the
agreement figure has a ceiling near 80% and is not a grade, and that under
about five games the points-per-hand number is indicative only.
