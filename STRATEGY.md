# Spades strategy, written as rules a machine can follow

This document is the specification for the AI in this repository. Every rule below
has a counterpart in `js/`, and the section headings are reproduced as comments in
the code so the two stay in sync.

The published Spades literature is informal and disagrees with itself on the exact
numbers (one guide counts a King as 0.5 tricks, another as 0.75; one says a void is
worth a trick, another says only if you hold three spades). So this document does two
things: it states the *principles*, which are not in dispute, and it fixes the
*constants*, which were chosen by principle and then tuned empirically with
`sim/simulate.js`. Where a constant was changed by tuning, it says so.

Scoring assumed throughout: make your bid for `10 x bid`, `+1` per overtrick ("bag"),
`-10 x bid` if set, `-100` for every 10 bags accumulated (and 10 bags are then
subtracted), nil `±100`, blind nil `±200`. Game to 500 by default.

---

## 0. The objective function

Every decision in this engine is ultimately scored by one number: the expected change
in `ourScore - theirScore` over the rest of the hand. That matters because it settles
arguments the guides leave open. Concretely the engine values:

| Event | Point swing |
|---|---|
| Making a bid of `b` instead of being set | `20 x b` |
| Setting the opponents who bid `b` | `20 x b` |
| Taking one bag, when the team has 0-5 bags | `+1` |
| Taking one bag, when the team has 6-8 bags | `-4` (it drags the 10-bag penalty closer) |
| Taking the bag that makes 10 | `-99` |
| Making nil | `+200` swing |

**Rule 0.1 — Priority order.** Make our contract first. Set the opponents second.
Shed bags third. These only conflict at the margin, and the table above resolves the
margin: a bag is worth about `-4` on average, a set is worth `20 x b`, so taking two
or three bags to set a 4-bid is always correct.

**Rule 0.2 — Bag cost function.** The engine prices a bag as
`bagCost(bags) = (bags >= 9) ? 99 : (bags >= 6 ? 4 : -1)`, where a negative cost means
the bag is a small gain. This replaces the vague advice to "avoid bags" with a number
that the play rules can compare against.

---

## 1. Bidding

### 1.1 Hand evaluation

The bid is an estimate of tricks, computed as a float and then rounded. It is the sum
of four components.

**Rule 1.1.1 — Spade honours.** Spades are trump, so a high spade is a trick unless a
higher spade is also out. Length protects an honour from being stripped.

| Card | Value | Condition |
|---|---|---|
| A♠ | 1.00 | always |
| K♠ | 0.90 | spade length >= 2 |
| K♠ | 0.50 | spade length == 1 (it will be flushed out by the ace) |
| Q♠ | 0.70 | spade length >= 3 |
| Q♠ | 0.30 | spade length < 3 |
| J♠ | 0.35 | spade length >= 4 |
| J♠ | 0.10 | spade length < 4 |

**Rule 1.1.2 — Spade length.** Low spades win tricks once the honours are gone, so
every spade past the fourth is close to a full trick. Tuned: the fourth spade alone is
worth little, the fifth and beyond are worth a lot.

```
spadeLength = (len >= 4 ? 0.25 : 0) + max(0, len - 4) * 0.85
```

**Rule 1.1.3 — Side-suit honours.** A side-suit Ace is nearly a trick but can be
ruffed; a King needs a guard.

| Card | Value | Condition |
|---|---|---|
| A | 0.95 | always |
| K | 0.65 | suit length >= 2 ("guarded") |
| K | 0.25 | singleton King |
| Q | 0.30 | suit length >= 3 |
| Q | 0.10 | suit length == 2 |
| Q | 0.00 | singleton Queen |

**Rule 1.1.4 — Side-suit length.** A long side suit produces extra tricks by
exhaustion, but only if you can regain the lead, so this is discounted heavily and
scaled by whether the hand has any spade control.

```
sideLength = sum over side suits of max(0, len - 4) * 0.20
```

*Tuned.* This started at `0.35`, which is roughly what the guides imply. Every
sweep knocked it down hard — at `0.35` the engine lost about 3.5 points per hand to
an otherwise identical opponent, at `0.50` nearly 8. Long side suits are worth much
less in Spades than in bridge, because anyone void simply ruffs them.

**Rule 1.1.5 — Shortness is only worth what you can ruff with.** This is where most
beginner bidding goes wrong. A void is worthless if you have one spade, because the
spade will be drawn. Shortness value is therefore capped by the number of *spare*
spades — spades not already counted as winners in 1.1.1/1.1.2.

```
spare = max(0, spadeLen - ceil(spadeHonourTricks))
ruffValue = min(rawShortness, spare * 0.9)
rawShortness = per side suit: void -> 1.00, singleton -> 0.50, doubleton -> 0.10
                               (each scaled by 0 if spadeLen < 2, 0.6 if spadeLen == 2, 1.0 if >= 3)
```

**Rule 1.1.6 — The raw bid** is the sum, with a small blanket discount because hand
evaluation is systematically optimistic (opponents also hold cards):

```
raw = (spadeHonours + spadeLength + sideHonours + sideLength + ruffValue) * 0.99
```

*Tuned.* The discount began at `0.95`; the sweeps preferred `0.99`. The components
above are already conservative, so a second large haircut just produced systematic
underbidding — and an underbid hand does not score less, it scores the same and
collects bags.

### 1.2 Turning the estimate into a number

**Rule 1.2.1 — Round conservatively by default.** It is better to bid 3 and take 4
(one bag, `+1`) than to bid 4 and take 3 (set, `-40`). Default rounding threshold is
`0.60`: round up only if the fraction is at least that.

**Rule 1.2.2 — Round up when bags are dangerous.** At 6 or more bags, an overtrick is
a liability, and bidding one extra converts a bag into contract points. Lower the
rounding threshold to `0.50`. At 9 bags, lower it to `0.30`.

**Rule 1.2.3 — Seat position.** The first player to bid has no information and should
shade down; the last player knows all three other bids and can shade either way.

```
seat 1 (first to bid):  no adjustment
seat 2:                 raw -= 0.05
seat 3, 4:              no adjustment
```

*Tuned.* The guides say the first bidder should shade down, having no information.
Every sweep disagreed, mildly but consistently: `-0.15` and `-0.30` both scored worse
than `0`. The explanation is Rule 1.2.1 — the rounding threshold of `0.60` is already
a conservative bias, and applying a seat discount on top of it double-counts the same
caution. The second seat keeps a token shade.

**Rule 1.2.4 — Partner's bid.** Players bidding third and fourth already know their
partner's bid. If the partner bid 5 or more they have the hand under control, so shade
down `0.15` (avoid a team total that can't be made). If the partner bid 0-1 the burden
is yours, so shade up `0.15`.

If the partner bid **nil**, shade up only `0.10`. *Tuned, and against intuition:* the
obvious move is to bid up, since you carry the contract alone. But the covering
partner spends the hand deliberately taking tricks they would otherwise duck
(section 3), so the tricks arrive anyway; bidding for them as well just turns a
comfortable contract into a set. Values of `0.35`, `0.60` and `0.90` all scored worse.

**Rule 1.2.5 — Never bid zero by accident.** A non-nil bid is at least 1. If the
evaluation says 0 and the hand does not qualify for nil (section 1.3), bid 1.

**Rule 1.2.6 — Avoid making the board total exactly 13.** When all four bids sum to
13, every trick is spoken for: nobody can take a bag, and the smallest misfit sets
somebody. The player who makes the total 13 is the one taking that risk. So the last
bidder, if their bid would make the total exactly 13, moves one off it — down if the
raw fraction is below `0.6`, up otherwise.

**Rule 1.2.7 — Board-state bidding.** Two end-of-game adjustments:
- *We can win this hand.* If `10 x (ourScore-relevant bid)` would reach the target,
  bid at least the number that gets us there, provided it is within 1 of the estimate.
- *They are about to win.* If the opponents reach the target by simply making their
  bid, we must set them. Bid up to 1 above the estimate, because taking tricks away
  from them is now worth more than our own contract.

### 1.3 Nil

**Rule 1.3.1 — Veto conditions.** Never bid nil holding the A♠. Never bid nil with 5
or more spades (you will be forced to win a trick late). Never bid nil if partner has
already bid nil.

**Rule 1.3.2 — Risk score.** Every card contributes risk. Nil is bid when the total
risk is below a threshold.

Spades:

| Card | spadeLen<=2 | spadeLen==3 | spadeLen==4 |
|---|---|---|---|
| K♠ | 0.95 | 0.60 | 0.35 |
| Q♠ | 0.60 | 0.35 | 0.15 |
| J♠ | 0.30 | 0.15 | 0.05 |

Plus `0.15` per spade beyond the third.

Side suits, where `L` is that suit's length:

| Card | L<=2 | L==3 | L>=4 |
|---|---|---|---|
| A | 1.00 | 0.90 | 0.80 |
| K | 0.80 | 0.50 | 0.30 |
| Q | 0.50 | 0.25 | 0.10 |
| J | 0.20 | 0.08 | 0.03 |
| 10 | 0.08 | 0.02 | 0.00 |

**Rule 1.3.3 — Credits.** A void in a side suit is a discard outlet: `-0.35` each.
A side suit of 5+ cards headed by a 9 or lower is a ducking machine: `-0.20`.

**Rule 1.3.4 — Threshold.** Bid nil if `risk <= 0.35`. Adjust for the board:
- behind by 150 or more: threshold `1.15` (take the gamble)
- ahead by 150 or more: threshold `0.60` (protect the lead)
- partner already bid 4 or more (strong cover): `+0.15`

*Tuned, in two passes, and the single largest change the sweeps made.* The threshold
started at `0.85`, which bid nil on about one hand in four and made it 60% of the time
against an equal opponent. A nil at 60% is close to worthless: `+100` six times
against `-100` four times is `+20` a go, while the hand gives up its share of the
contract and leaves the partner bidding alone. The first sweep moved it to `0.55`.

That sweep never tried anything tighter, which turned out to be the mistake. A second
pass over `0.25` to `0.65`, three seeds of 3,500 games each, found the peak lower
still:

| Threshold | Points per hand | Nil bid on | Made |
|---|---|---|---|
| 0.25 | +1.06 | 12.1% of hands | 62.3% |
| **0.35** | **+1.57** | **14.6%** | **62.4%** |
| 0.45 | -0.12 | 17.8% | 60.8% |
| 0.55 | -0.41 | 20.7% | 59.9% |
| 0.65 | -0.87 | 23.7% | 58.6% |

The effect is small in win-rate terms — every setting is within noise of 50% — but the
direction is consistent, so the engine takes the peak. The lesson generalises: a nil
is worth bidding only when it is close to safe, and "close to safe" is a higher bar
than it feels like at the table.

**Rule 1.3.5 — Blind nil: the engine does not bid it.** The human is still offered it
whenever the rules allow (100 or more behind), because it is their call. The engine
declines, and this is the one place where the measurements overturned the advice
outright rather than adjusting a number.

The standard argument is that a blind nil is a bad bet you take because you are losing
anyway. Both halves were tested.

*First, the bad bet is worse than it looks, and it compounds.* An early version bid it
whenever the team was 200 behind and the opponents were near the target. That produces
a death spiral: a failed blind nil costs 200, which puts the team further behind, which
re-qualifies them. Both partners could also take it in the same hand. It fired on 20%
of hands and cost both sides most of their score; guarding it moved points per hand
from 6 to 31.

*Second, even properly guarded it does not pay.* Restricted to genuinely last-ditch
positions — 250 or more behind, the opponents within 50 of the target, the partner
already bid and not nil — it fires on 0.98% of hands and is made 26% of the time. That
is `-96` per attempt. Measured against an identical engine that never bids it, over
three seeds of 3,500 games: **-1.36 points per hand, and a win rate of 49.9%**.

So it costs points and buys no extra wins. The "you are losing anyway" defence would
need the win rate to go up, and it does not — the hands where it fires were mostly
lost already, which is the same reason it cannot rescue them. `params.blindNil` turns
it back on for anyone who wants to re-run the experiment.

*Rejected: bidding up against their nil.* With a nil on the table only three players
are contesting thirteen tricks, so the usual advice is to bid one more — and the tricks
you claim are the ones they have to duck, so it should be an attack as well as a bid.
Measured at +0.20, +0.35 and +0.55 of a trick it is worth nothing: points per hand fell
by about a third of a point at every setting, and their nil success did not improve
(60.8%, 60.5%, 60.2% against 60.4% for the play rules alone). It does take fewer bags,
because you bid closer to what you take — but you also get set more often for it.

---

## 2. Playing a nil (you bid it)

The nil bidder's objective is a hard constraint, not a preference: never win a trick.

**Rule 2.1 — Following suit: play the highest card that still loses.** If any card in
the led suit is below the current winning card, play the *highest* such card. This
sheds danger while staying safe. Playing the lowest card is the classic beginner error
— it keeps the dangerous high card for later, when fewer cards remain to beat it.

**Rule 2.2 — When every card in the suit beats the current winner, play the lowest.**
You might still be overtaken by a player yet to play. The lowest of your winners
maximises that chance.

**Rule 2.3 — Discarding (void in the led suit): throw the highest dangerous card.**
Never ruff. Rank the discards by danger — Aces first, then unguarded Kings, then
Queens — and throw the most dangerous one. Prefer to dump from short suits, because
emptying a suit creates another discard outlet.

**Rule 2.4 — Leading: lead the lowest card of your safest suit.** Safety of a suit =
the rank of its highest card. Break ties toward the shorter suit, to create voids
faster. Never lead a spade while any side-suit card remains.

**Rule 2.5 — Late-hand spade danger.** From trick 9 onward, if the only cards left are
spades, lead the lowest and hope. Dumping spades earlier (Rule 2.3) is what prevents
this, which is why spades are the first discard once the side-suit honours are gone.

**Rule 2.7 — Double nil: lift the trick off your partner.** When both of you bid nil
there is no contract to make and nobody to cover: each of you is defending a hundred
of your own. If partner is holding the trick and at least one opponent has still to
play, play *over* partner with your cheapest winner.

The arithmetic is one-sided. Stay under and partner's nil is gone for certain. Play
over and either an opponent takes it from you — both nils live — or you take it
yourself, which costs the hundred that was being lost anyway. There is no branch in
which the trade is worse, so the only question is whether anyone can still overtake:
if you are last to play, or nothing in your hand beats partner's card, the rule is
silent.

Until this rule existed the engine read `NIL_SELF` first and stopped there. With two
nils on one side that is the wrong way round: the seat that can act is not the one in
danger.

*Not measured in simulation, and it cannot be.* The bidder declines a nil when its
partner has already bid one (§1.3), so engine against engine never produces a double
nil — 0 in 10,000 hands. It happens constantly in the app, where the human bids,
which is exactly why it is here. It is covered by unit tests instead.

*Rejected: 2.8, steering a nil lead at their nil.* When you are on a nil and so is an
opponent, it is tempting to pick between equally safe leads by which one their nil has
least room to duck in. Instrumented over 61,000 leads in full games, the case arises
36 times and changes the card twice. Holding your own nil already means leading your
lowest card, which is the card that hunts theirs; there is nothing left for the rule
to do.

---

## 3. Covering a partner's nil

This is the half of nil play that decides games, and it is mostly about *taking
tricks*, not avoiding them.

**Rule 3.1 — Take every trick you safely can while the nil bidder still has to play.**
If your nil partner has not yet played to this trick, win it if you can. A trick you
win is a trick they can discard their worst card on.

**Rule 3.2 — Lead high.** As the leader, lead your winners: Aces and guarded Kings in
side suits. Every trick you win from the lead is a free discard for your partner. This
is the opposite of normal play, where you lead low from length.

**Rule 3.3 — Lead suits where the partner is dangerous, early.** If you can infer the
partner holds a high card in a suit (they have not shown out of it, and the honours
are unaccounted for), lead that suit while you still hold a winner in it, so they can
throw the honour under your card.

**Rule 3.4 — Do not lead a suit the partner is void in.** They would be free to
discard anyway, so the trick is wasted cover. Prefer a suit where they must follow.

**Rule 3.5 — Keep one high spade for the endgame.** The opponents' plan against a nil
is to lead low cards late, when the nil bidder has nothing lower. Holding the highest
outstanding spade lets you ruff in and take that trick. The engine will not spend the
top remaining spade before trick 10 while covering, unless spending it wins a trick
that the nil bidder would otherwise be forced to take.

**Rule 3.6 — Abandon the cover when the nil is already dead.** If the nil bidder has
taken a trick, the `-100` is locked in. Switch immediately to normal play and try to
make your own contract — the cover rules will otherwise throw away the whole hand.

**Rule 3.7 — Do not over-cover into a set.** If covering costs you your own contract
and the nil is only `100` while your contract is `10 x bid` plus the set swing, compare
them with the objective function in section 0. In practice covering wins unless your
bid is 5 or more and the nil looks safe anyway.

---

## 4. Attacking an opponent's nil

**Rule 4.1 — Lead low, from length.** Force the nil bidder to play. Low leads are what
break nils: the bidder must either win or burn a card they needed later.

**Rule 4.2 — Lead suits the nil bidder is likely long in.** Every card they are forced
to follow with is one less duck in their hand.

**Rule 4.1b — Lead where their escape cards have already gone.** "Lead low" says
nothing about *which* suit. A nil is only ever broken when the bidder runs out of small
cards, so attack the suit where the small cards are already accounted for. Take the
lowest rank in each suit that is neither in your hand nor yet played: that is the best
card anyone left could duck with, and it is a lower bound on theirs. The higher it is,
the less room they have. Lead into the suit with the highest such card, and lead your
own lowest card in it.

*Measured.* 2,500 games per setting, three seeds, against an identical engine with the
rule off, which took 61.9% of its nils:

| | Points per hand | Their nil success |
|---|---|---|
| (rule off) | — | 61.9% |
| weight 6 | +0.69 | 61.3% |
| **weight 12** | **+1.44** | **60.5%** |
| weight 22 | +0.92 | 61.0% |
| weight 40 | +0.83 | 61.1% |

Every setting beats having the rule off, on points and on nil defence both, which is
what makes the direction trustworthy even though the settings are within noise of one
another. 12 is the value in the code.

Re-measured on its own at 5,000 games, weight 12 came out at +0.35 a hand with their
nil at 60.9% against a control of 61.0% — a smaller gain at the larger sample, as
these usually are, but the sign held on both numbers.

*Rejected: lead where the cover is void.* A nil only breaks if the nil bidder's own
card takes the trick, so a partner who can overtake is what usually rescues it — which
suggests attacking suits that partner cannot win. It does not work: at weights 50, 110
and 200 the attack got steadily *worse* (their nil success 60.7%, 61.2%, 61.3% against
60.9% for the escape rule alone). Steering the lead by the cover's holdings costs more
in leads mis-chosen than it gains in rescues denied.

**Rule 4.3 — Duck under the nil bidder.** If the nil bidder has already played a card
and it is currently winning the trick, do *not* beat it. Let them have it. This is the
single highest-value play in the game: it converts `+100` for them into `-100`.

**Rule 4.4 — Strip the cover.** Lead spades to pull the covering partner's trumps, so
they cannot ruff in and rescue the nil bidder late.

**Rule 4.6 — When the nil bidder still has to play, keep the trick low — but only
if low can still force them.** This is the counterpart of 4.3 and it is easy to get
backwards. If you win a trick the nil bidder has not yet played to, you have handed
them a free discard, which is exactly what they want. Leaving a low card holding the
trick instead may leave them with nothing lower. So while an opponent's nil is alive
and yet to play, do not take the trick, and do not shed a high card either: play your
lowest.

The qualifier is what makes it pay. If an honour is already winning the trick, a duck
forces nobody — the nil bidder simply plays small and you have given away a trick for
nothing. So apply this only when the card currently holding the trick is an **8 or
lower**. Exception: ignore it when you need every remaining trick to make your bid.

*Measured.* Across 7,500 games per setting, three seeds, against an identical engine
with the rule switched off:

| Duck under a card up to | Points per hand | Their nil success |
|---|---|---|
| (rule off) | — | 63.9% |
| 4 | +0.13 | 63.4% |
| 6 | +1.69 | 61.3% |
| **8** | **+2.27** | **59.9%** |
| 10 | +2.08 | 59.5% |
| any card | +0.46 | 61.6% |

Ducking under anything at all is worth almost nothing; ducking under a small card is
worth a little over two points a hand. The curve has a clear peak rather than a
monotone trend, which is the sign that the effect is real and not noise.

**Rule 4.6b — and widen that threshold with what you have counted.** The flat rank is a
stand-in for the real question, which is whether *they* can get under the card holding
the trick. Sometimes they cannot even when an honour is winning: if every card in the
led suit below the ace is either in your hand or already played, their nil has nothing
small left and holding the trick down still forces them. So keep the trick low when
either the flat rank applies **or** the lowest card still unaccounted for in that suit
is within four ranks of the card holding the trick. A known void in the led suit turns
the rule off — they will simply discard, and nothing you do here can reach them.

This only ever adds cases to 4.6; it never removes one. Written the other way round, as
a replacement for the flat rank rather than a widening of it, it fires *less* often and
measures worse: their nil success went **up**, to 63.0%.

*Measured.* 5,000 games per setting, three seeds. The baseline is the engine as it was
— flat rank only, and 4.1b off; the widened rows have 4.1b on as well, since that is
how they ship, so the points column is the pair of rules together:

| Widen by | Points per hand | Their nil success |
|---|---|---|
| (flat rank only, 4.1b off) | — | 61.0% |
| **4 ranks** | **+0.45** | **60.4%** |
| 8 ranks | −0.47 | 61.5% |
| any card at all | −1.03 | 62.6% |

The same inverted U as 4.6 itself, and for the same reason: duck too freely and you are
simply giving away tricks to a bidder who had a small card all along.

**Rule 4.5 — Save low cards for the endgame.** Keep deuces and threes. The last three
tricks are when a nil bidder runs out of small cards, and a 2 led at trick 11 is often
the whole hand.

**Rule 4.7 — Two nils against you are two targets, not one.** Every rule in this
section reads a list of live opposing nils, not a seat. With one nil the list has one
entry and nothing changes; with two it matters at every step:

- a lead is worth making if *either* of them must follow it, and worth more if both
  must — one low card puts two hands under pressure;
- the trick is worth keeping low while *any* of them has still to play, not only the
  first of them.

The old code took the lower-numbered seat and played the other one blind. The common
shape it got wrong: the first nil follows early and cheaply, the engine sees a nil
that has already played, falls through to third hand high, wins the trick — and hands
the second nil a free discard it could have been made to take.

Both nils live on the same team, so breaking either one is worth a hundred to us and
neither of them has a contract to make: every trick that lands on that side is a bag
as well. Keeping the trick low is the whole game.

*Also not measurable in self-play*, for the same reason as 2.7: the bidder will not
put a second nil on one side. Unit tests cover it.

---

## 5. Normal play

### 5.1 Leading

**Rule 5.1.1 — Cash side-suit Aces early.** An Ace is a trick now and a liability
later, once somebody is void and ruffing. Lead side Aces in the first four tricks,
shortest suit first (that suit gets ruffed soonest).

**Rule 5.1.2 — Don't lead spades early unless you are long in them.** Leading spades
spends your ruffing power and helps whoever holds the long spades. Lead spades only
when you hold 5 or more, or when you hold the top two outstanding spades and want to
draw trumps before cashing a long side suit.

**Rule 5.1.3 — Draw trumps to protect length.** If you hold a 5-card side suit with
winners, and you hold the top outstanding spades, lead spades until the opponents are
out, then run the side suit. This is the main way a strong hand makes an overbid.

**Rule 5.1.4 — Lead low from length when you need tricks but hold no winners.** You
want to exhaust the suit so your later cards promote.

**Rule 5.1.5 — Force out the high spades.** With KQ of spades and no Ace, lead a
middle spade to make the Ace spend itself on a small trick, promoting your honours.

**Rule 5.1.6 — When avoiding bags, lead your lowest card in the suit where opponents
hold the most high cards.** Never lead a card the counting says is a winner.

### 5.2 Second hand

**Rule 5.2.1 — Second hand low.** Play the lowest card that cannot win. Your partner
plays fourth and has the information to win cheaply.

**Rule 5.2.2 — Exception: second hand high when the trick is already rich.** If the
led card is an honour and the trick contains points you need, and you hold the boss
card of the suit, take it now rather than let it be ruffed.

**Rule 5.2.3 — Exception: second hand high when your partner is known to be void.**
Then partner cannot win it for you and will have to ruff or discard.

### 5.3 Third hand

**Rule 5.3.1 — Third hand high.** Partner led; the fourth player is an opponent with
the last word. Play high enough to win.

**Rule 5.3.2 — Exception: partner is already winning with the boss card.** If the
counting says partner's card cannot be beaten by the remaining cards in the suit, play
low and keep your honour.

**Rule 5.3.3 — Exception: bag avoidance.** If the contract is already made, play low
and let the trick go.

**Rule 5.3.4 — Play the cheapest winner.** If you are going to win, win with the
lowest card that does it.

### 5.4 Fourth hand

**Rule 5.4.1 — Perfect information.** You see the whole trick. If your partner is
winning, you never need to beat them.

**Rule 5.4.2 — Win with the cheapest card that wins**, and only if you want the trick.

**Rule 5.4.3 — When the trick is already yours and you do not want more tricks, throw
your highest card.** This is the most underrated bag-management play in Spades. The
trick is won regardless, so the discard is free, and every high card you shed is a bag
you will not be forced to take later.

### 5.5 Ruffing

**Rule 5.5.1 — Ruff when you need tricks and nobody on your side is winning.**

**Rule 5.5.2 — Ruff with the lowest spade that wins the trick.** Never over-ruff by
more than necessary.

**Rule 5.5.3 — Do not ruff your partner's winner.** If partner holds the trick and the
counting says it is safe, discard instead.

**Rule 5.5.4 — Do not under-ruff.** If an opponent has already ruffed with a spade you
cannot beat, discard; spending a losing spade wastes a trick you might win later.

**Rule 5.5.5 — Never ruff when avoiding bags.** Discard the highest card from the suit
you most want to be void in.

### 5.6 Discarding

**Rule 5.6.1 — When you need tricks, discard from your shortest non-spade suit** to
create a void you can ruff into, but never discard an Ace or a guarded King.

**Rule 5.6.2 — When avoiding bags, discard your highest cards**, longest suit first,
because those are the cards that will otherwise be forced to take tricks.

---

## 6. Counting and the endgame

The engine maintains, after every card, a complete count:

- **Cards played** by each player, and therefore the exact set of unseen cards.
- **Voids.** The moment a player fails to follow suit, they are permanently void in
  it. Marked for all four players, from every trick.
- **Spades remaining**, and specifically the highest outstanding spade, which is a
  guaranteed trick for whoever holds it.
- **Tricks still needed** by each side: `bid - tricksWon`.
- **Tricks remaining** in the hand.

**Rule 6.1 — Mode selection.** Before every card, the engine classifies the position:

| Mode | Condition |
|---|---|
| `NIL_SELF` | I bid nil and have not yet taken a trick |
| `NIL_COVER` | partner bid nil and has not yet taken a trick |
| `NIL_ATTACK` | an opponent bid nil and has not yet taken a trick |
| `NEED` | our team still needs tricks to make its bid |
| `SET` | our bid is made, and the opponents can still be set |
| `DUCK` | our bid is made and the opponents cannot be set — pure bag avoidance |

`NIL_SELF` outranks everything. `NIL_COVER` and `NIL_ATTACK` are evaluated alongside
`NEED`, with the objective function in section 0 breaking ties.

**Rule 6.2 — Can they still be set?** The opponents need `oppNeed` more tricks and
`tricksLeft` remain. They are already set if `oppNeed > tricksLeft`. They can still be
set if we can take `tricksLeft - oppNeed + 1` of the remaining tricks. The engine
computes its guaranteed winners — the cards it holds with nothing unseen above them —
and credits the partner with `0.45` of the remaining tricks. If the sum reaches what
is needed, mode is `SET` and bags are ignored; otherwise the set is a fantasy and the
mode is `DUCK`.

*Found by simulation.* Without this reachability test the engine entered `SET` mode
whenever the opponents had not yet made their bid, and then chased sets it could never
reach — which is simply a machine for collecting bags. It was taking three bag
penalties per game, 300 points thrown away.

*Rejected: being stingier still.* The natural next thought is that once your own
contract is in, a trick you take is a bag, so you should stop chasing sets at all and
just nail the bid. It does exactly what you would expect to the bag count — and it
loses. Four ways of tightening it were measured over 5,000 games each, three seeds,
against an identical engine:

| | Points per hand | Bags per hand, us / them | Bag penalties |
|---|---|---|---|
| (as it ships) | — | 1.42 / 1.41 | — |
| stop chasing a set from six bags | −0.60 | 1.36 / 1.45 | −8.7% |
| stop chasing a set from three bags | −1.31 | 1.25 / 1.53 | −25% |
| require one trick of daylight first | −0.17 | 1.35 / 1.46 | −11% |
| require two tricks of daylight first | −0.79 | 1.30 / 1.50 | −18% |

The trade is real and it is monotone: every step towards caution takes fewer bags and
scores fewer points. It is not close either — the cheapest version still gives up a
sixth of a point a hand for an eighth of the bag penalties. A set is worth ten times
the bid plus the contract it denies, and that outruns the bags it costs to chase. A
flat margin is not the way to spend a bag.

**Rule 6.2b — But count the tricks nobody bid for.** The table bids eight; thirteen
will be played. Five tricks belong to no contract, somebody has to take them, and
whoever does is collecting bags. On a table like that a set is rarely a set — it is
the shape of a hand in which both sides are trying not to win, and the side that
keeps reaching for tricks ends up holding all five.

So the daylight the reachability test demands is not flat: it grows with the surplus.
`surplus = 13 - ourBid - theirBid`, and the test needs `2` extra tricks of margin for
every surplus trick past the second. On a fully bid table the term is zero and 6.2 is
untouched; on a table that bid eight it is six tricks of daylight, which no honest
count reaches, and the engine ducks instead.

*Measured.* 2,500 games per seed, eight seeds, greedy on both sides, each row against
an engine identical but for that row. The reference changed between the two runs, so
both are quoted against their own control:

| | Points per hand | Bags per hand, us / them |
|---|---|---|
| surplus margin 1 | +0.84 | 1.36 / 1.46 |
| **surplus margin 2** | **+0.76** | **1.34 / 1.47** |
| surplus margin 3 | +0.56 | 1.33 / 1.48 |
| *second run, reference = margin 2* | | |
| turning it off again | −0.36 | 1.47 / 1.34 |
| flat margin 1, surplus ignored | −0.36 | 1.41 / 1.39 |
| flat margin 2, surplus ignored | −1.15 | 1.36 / 1.42 |

Two things to read off that. The gain is somewhere between a third and three quarters
of a point a hand — the two runs do not agree closely, and at eight seeds the standard
error is about a fifth of a point each, so call it half a point and do not quote it to
two decimals. And the flat rows are the control that matters: the *same* amount of
caution, spent without looking at the surplus, loses. It is not that caution pays. It
is that caution pays on the hands where the tricks have nowhere good to go.

What moves cleanly in every run is the bag split: ours fall and theirs rise by about
a tenth of a trick a hand. That is the rule doing exactly what it says — putting the
surplus on the other side of the table.

*The cost, stated plainly.* Against `random` this is a small loss: the win rate goes
from 97.2% to 96.1%, because a surplus computed from the bidding assumes opponents who
can take the tricks you hand them, and a random bot cannot. Against `naive` it is
flat, and against an equal it gains. The engine is tuned for the equal.

**Rule 6.3 — Switch to `DUCK` the moment setting is impossible**, and from then on the
only goal is to win zero further tricks.

**Rule 6.4 — The last four tricks are solved, not guessed.** From the point where
every player holds 5 or fewer cards, the engine stops trusting heuristics and runs a
sampled search (section 7). At that depth the sampling is cheap and the results are
close to exact.

---

## 7. The search layer

Heuristics choose the candidate; search settles close calls.

**Rule 7.1 — Candidate generation.** The rules above produce a *ranked* list of legal
plays, not a single move. If the top candidate's heuristic score exceeds the second's
by a clear margin, it is played immediately — no search, no latency.

**Rule 7.2 — Consistent deal sampling.** When the margin is close, the engine samples
complete deals of the unseen cards among the other three players, subject to:
- each player receives exactly the number of cards they still hold,
- no player receives a card in a suit they are known void in.

Sampling assigns the most-constrained cards first and retries on failure.

**Rule 7.3 — Rollout.** Each sampled deal is played to the end of the hand with a fast
greedy policy (the mode rules above, without search), and scored with the *real*
scoring function from section 0 — including the bag penalty. The candidate with the
best mean score over samples wins.

**Rule 7.3b — Tax the bags a rollout wins.** Rule 7.3 scores a rollout with the real
scoring function, which is honest about this hand and wrong about the game. Inside
one hand a bag is worth `+1`. The hundred it will cost arrives several hands later,
in a rollout that never happens. So a line that takes nine tricks on a bid of four
scores five points better than the line that takes five, and the search picks it —
every time, all game, until the pile reaches ten and the hundred lands.

The fix is a flat tax charged against each side's rollout score for every bag it
wins: `score[us] - tax * bagsWon[us]` against the same for them. It is the amortised
cost of a bag — a hundred points per ten of them — put back where the decision is
made. Both sides are taxed, so the search is equally keen to take none and to leave
the surplus with the opposition.

*Measured.* Expert against expert, 250 games per seed, three seeds, 16 samples a
decision, one side taxed and the other not:

| | Points per hand, taxed / not | Bags per hand | Contracts made by 2+ | Bag penalties |
|---|---|---|---|---|
| no tax (control) | 32.8 / 33.8 | 1.42 / 1.45 | 50% / 51% | 915 / 937 |
| **tax 4** | **34.9 / 31.3** | **1.12 / 1.75** | **38% / 62%** | **669 / 1229** |

Half of all made contracts used to come in two or more tricks over. That column is
the complaint in one number, and the tax is what moves it. The points gap is about
3.6 a hand where the control's is 1.0 the other way, which at roughly 7,500 hands a
row is several standard errors — this is not a close call, and it is much the largest
single gain measured in this engine.

It is worth being clear about what it is *not*. The two rows above are a taxed side
against an untaxed one, so the bag split is lopsided by construction; with every seat
taxed, as they are in the app, the surplus still has to land somewhere and the
figures come back together. What the tax buys is that the engine stops choosing to
be the one holding it.

**Rule 7.4 — Budget.** The search runs under a wall-clock budget of 120 ms per
decision, checked between samples, with a cap on sample count. On a phone this is
below the threshold of noticing. Sample counts rise as the hand shortens, because
rollouts get cheaper: roughly 190 samples at trick 5 and the 400 cap from trick 11 on.

**Rule 7.5 — Determinism.** The sampler is seeded from the position itself, so the
same position draws the same deals in the same order. At a fixed sample count the
engine is therefore fully reproducible, which is how `sim/` runs it and what makes the
numbers in the README repeatable. In the app the wall-clock budget can cut a search
short on a slow device, so the move there is reproducible only for a given device
speed — the heuristic ranking underneath it never varies.

---

## 8. What this engine deliberately does not do

- **It does not signal.** Bridge-style carding conventions between partners are
  excluded, because the human partner cannot be expected to read them.
- **It does not cheat.** The AI sees only its own hand and the played cards. The
  sampler draws from genuinely unseen cards. Every measurement in the README comes
  from this same engine.
- **It does not table-talk or vary by difficulty.** All three AI seats play the full
  strength described here.
