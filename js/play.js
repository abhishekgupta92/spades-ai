/* play.js — card selection.  STRATEGY.md sections 2 to 6.
 *
 * rankMoves(ctx) returns every legal card with a score and a one-line reason,
 * best first.  A single ranked list is what lets search.js (section 7) decide
 * whether the top choice is clear enough to play without thinking further.
 *
 * ctx = {
 *   hand, seat, trick, tracker, bids, spadesBroken,
 *   bags: { us, them }
 * }
 */
(function (root) {
  'use strict';
  var C = root.cards, R = root.rules, CT = root.counting;
  var SPADES = C.SPADES, A = 12, K = 11, Q = 10;

  /* 0.2 — what one more overtrick is worth, in points.  Negative means the
   * overtrick is a gain: the first bags really do score a point each. */
  function bagCost(bags, pp) {
    pp = pp || play_params;
    return bags >= 9 ? 99 : (bags >= 6 ? pp.bagCostMid : pp.bagCostLow);
  }

  /* Tunable play constants, fitted by sim/tune.js. */
  var play_params = {
    partnerShare: 0.45,     /* 6.2 — tricks we credit partner with when judging a set */
    /* 4.6 — duck while their nil is yet to play, but only when the card holding
     * the trick is low enough that a duck might actually force them in.  This is
     * the highest rank worth ducking under; -1 turns the rule off. */
    attackNilDuckMaxRank: 6,
    /* 4.6b — the same rule, widened by what we have counted rather than left at
     * a flat rank: also keep the trick low when the lowest card still
     * unaccounted for in the led suit is within this many ranks of the card
     * holding it, because then their nil has nothing to duck with either.
     * 4 is the measured peak; 8 and "always" both make their nil easier.
     * -1 keeps the flat rule alone. */
    attackNilSlack: 4,
    /* 4.1b — when leading at a nil, how hard to prefer the suit whose low cards
     * are already gone.  0 is the old blind "lead low anywhere". */
    attackEscapeWeight: 12,
    /* 5.4.4 / 6.2 — two ways of refusing to chase a set in order to save bags.
     * setBagVeto gives up once a bag is worth at least this much (4 = from six
     * bags, 99 = from nine); setMargin demands that many tricks of daylight in
     * the reachability test.  Both do cut bags and both lose points, so both
     * ship switched off.  STRATEGY.md section 6.2 has the measurements. */
    setBagVeto: 1000,
    setMargin: 0,
    /* 0.2 — the two halves of bagCost, kept here so they can be swept. */
    bagCostLow: -1,
    bagCostMid: 4,
    /* 6.2b — when the table underbids, the tricks nobody bid for have to land
     * somewhere, and chasing a set is how you end up holding all of them.  Add
     * this much daylight to the reachability test for every surplus trick past
     * the second.  0 is the old rule, which chased every set it could imagine;
     * 2 is the measured peak, worth about +0.8 points a hand. */
    setSurplus: 2,
    /* 2.7 — both of us bid nil and partner is winning the trick.  Playing over
     * partner moves the damage to a seat that can still be overtaken, so it
     * can only help.  0 turns it off. */
    nilRescue: 1,
    /* 4.7 — hunt both of their nils at once.  With one it changes nothing; with
     * two the old code picked the lower seat and played the other one blind. */
    multiNil: 1,
    /* 7.3b — points charged against a rollout for each bag it wins.  Scoring a
     * rollout by the hand alone makes an early bag look like a point of profit,
     * which is how a made contract turns into nine tricks.  0 is that old
     * reading; the tax is what makes the search give the surplus away.  4 is a
     * hundred points per ten bags, and it measures as the peak: 8 gives away a
     * little too much and sets itself more often. */
    bagTax: 4
  };

  /* ---- 6.1 situation ---------------------------------------------------- */
  function situation(ctx) {
    var pp = ctx.playParams || play_params;
    var me = ctx.seat, pa = R.partnerOf(me);
    var o1 = (me + 1) & 3, o2 = (me + 3) & 3;
    var tw = ctx.tracker.tricksWon;
    var bids = ctx.bids;

    var selfNil = R.isNilBid(bids[me]) && tw[me] === 0;
    var coverNil = R.isNilBid(bids[pa]) && tw[pa] === 0;
    /* A nil that has already taken a trick is dead and no longer worth either
     * protecting or attacking, so "live" means still on zero.  Both opponents
     * can be on one at once, and so can we: every rule below reads the list,
     * not a single seat, because with two of them the old code attacked the
     * lower-numbered seat and played the other one blind. */
    var attackNils = [];
    if (R.isNilBid(bids[o1]) && tw[o1] === 0) attackNils.push(o1);
    if (R.isNilBid(bids[o2]) && tw[o2] === 0) attackNils.push(o2);
    var attackNil = attackNils.length ? attackNils[0] : -1;

    var teamBid = R.contractOf(bids[me]) + R.contractOf(bids[pa]);
    var oppBid = R.contractOf(bids[o1]) + R.contractOf(bids[o2]);
    var need = teamBid - (tw[me] + tw[pa]);
    var oppNeed = oppBid - (tw[o1] + tw[o2]);
    var tricksLeft = 13 - ctx.tracker.trickNo;
    /* 6.2 — they can still be set only if we could actually take the tricks it
     * needs.  We must win tricksLeft - oppNeed + 1 of what is left.  Measure
     * that against the winners we can see, plus a share for partner. */
    var mustTake = tricksLeft - oppNeed + 1;
    var mySure = CT.sureWinners(ctx.tracker, ctx.hand);
    var reach = mySure + Math.ceil(tricksLeft * pp.partnerShare);
    /* 6.2b — tricks nobody bid for.  Thirteen against a table that bid eight
     * leaves five that somebody must take, and a side that spends the hand
     * reaching for a set takes them itself. */
    var surplus = Math.max(0, 13 - teamBid - oppBid);
    var margin = pp.setMargin + Math.max(0, surplus - 2) * pp.setSurplus;
    var canSetOpp = oppNeed > 0 && oppNeed <= tricksLeft &&
                    mustTake <= reach - margin;

    /* 5.4.4 — our bid is in.  Every further trick is a bag, and a bag stops
     * being worth its point once the pile is deep: at that stage chasing a set
     * is betting 10 points a trick against a 100-point penalty.  Take the
     * contract and stop. */
    var myBags = ctx.bags ? ctx.bags.us : 0;
    var bagsBite = bagCost(myBags, pp) >= pp.setBagVeto;

    var mode;
    if (need > 0 && need <= tricksLeft) mode = 'NEED';
    else if (canSetOpp && !bagsBite) mode = 'SET';         /* 6.2 */
    else mode = 'DUCK';                                    /* 6.3 */

    return {
      me: me, partner: pa, opps: [o1, o2],
      selfNil: selfNil, coverNil: coverNil,
      attackNil: attackNil, attackNils: attackNils,
      doubleNil: selfNil && coverNil,
      need: need, oppNeed: oppNeed, tricksLeft: tricksLeft, surplus: surplus,
      canSetOpp: canSetOpp, mode: mode,
      bagCost: bagCost(myBags, pp),
      desperate: need > 0 && need >= tricksLeft
    };
  }

  /* ---- helpers ---------------------------------------------------------- */

  /* The opposing nils this play should be aimed at.  One is the ordinary case;
   * two is rare and used to be handled by ignoring one of them. */
  function nilTargets(ctx, sit) {
    var pp = ctx.playParams || play_params;
    if (pp.multiNil) return sit.attackNils;
    return sit.attackNil >= 0 ? [sit.attackNil] : [];
  }

  function lowestOf(cards) {
    var b = cards[0];
    for (var i = 1; i < cards.length; i++) if (C.rankOf(cards[i]) < C.rankOf(b)) b = cards[i];
    return b;
  }

  function seatPlayed(trick, p) {
    for (var i = 0; i < trick.length; i++) if (trick[i].player === p) return trick[i].card;
    return -1;
  }

  /* Danger of holding this card if you are trying to win nothing (2.3). */
  function nilDanger(ctx, card) {
    var s = C.suitOf(card), r = C.rankOf(card);
    var L = C.suitLength(ctx.hand, s);
    var d = r * 2;
    if (s === SPADES) d += 10;                 /* 2.5 — spades go first */
    if (L <= 2 && r >= 9) d += 6;              /* unguarded honour */
    if (L >= 5) d -= 3;                        /* plenty of cover below it */
    return d;
  }

  /* ---- 5.1 / 2.4 / 3.2 / 4.1 leading ------------------------------------ */
  function rankLead(ctx, sit, legal) {
    var out = [], i;
    var pp = ctx.playParams || play_params;
    var tr = ctx.tracker, hand = ctx.hand;
    var nils = nilTargets(ctx, sit);
    var lowestInSuit = {};
    for (i = 0; i < 4; i++) {
      var cs = C.suitCards(hand, i);
      if (cs.length) lowestInSuit[i] = cs[0];
    }

    for (i = 0; i < legal.length; i++) {
      var card = legal[i];
      var s = C.suitOf(card), r = C.rankOf(card);
      var L = C.suitLength(hand, s);
      var boss = CT.isBoss(tr, hand, card);
      var score = 0, why = '';

      if (sit.selfNil) {
        /* 2.4 lead the lowest card of the safest suit; never a spade if avoidable */
        var mine = C.suitCards(hand, s);
        var maxRank = C.rankOf(mine[mine.length - 1]);
        score = 400 - maxRank * 12 - L * 3;
        if (card !== lowestInSuit[s]) score -= 300;
        if (s === SPADES) score -= 250;
        /* 2.8 — steering this lead at their nil as well was measured and
         * dropped: see STRATEGY.md section 2.  Holding my own nil already
         * means leading my lowest card, which is the card that hunts theirs. */
        why = 'nil: lowest card of my safest suit';

      } else if (sit.coverNil) {
        /* 3.2 lead winners so the nil can dump; 3.4 avoid suits partner is void in */
        score = (boss ? 300 : 0) + r * 6;
        if (tr.voids[sit.partner][s]) score -= 120;        /* 3.4 */
        else score += 40;
        if (s === SPADES) {
          var so = CT.spadesOut(tr, hand);
          if (r > so.high && tr.trickNo < 9) score -= 220; /* 3.5 keep the top spade */
          else score -= 30;
        }
        why = 'covering nil: lead a winner so partner can discard';

      } else if (nils.length) {
        /* 4.1 / 4.2 lead low, into a suit the nil bidder must follow */
        score = 300 - r * 10 + L * 6;
        var follow = 0;
        for (var q = 0; q < nils.length; q++) if (!tr.voids[nils[q]][s]) follow++;
        if (!follow) score -= 150;                         /* 4.2 */
        else {
          /* 4.1b — a nil is only broken when they run out of small cards, so
           * attack the suit whose small cards are already gone: the higher the
           * lowest card still unaccounted for, the less room they have. */
          var esc = CT.lowestOutstanding(tr, hand, s);
          if (esc >= 0) score += esc * pp.attackEscapeWeight;
          /* 4.7 — a suit both of them must follow puts two hands under
           * pressure for the price of one lead. */
          if (follow > 1) score += 60;
        }
        if (s === SPADES) {
          score -= 60;
          if (C.suitLength(hand, SPADES) >= 5) score += 140;  /* 4.4 strip the cover */
        }
        if (tr.trickNo < 7 && r === 0) score -= 40;        /* 4.5 save the deuce */
        why = 'attacking nil: low lead to force them in';

      } else if (sit.mode === 'DUCK') {
        /* 5.1.6 lead something that cannot win */
        score = 300 - r * 8;
        if (boss) score -= 400;
        if (s === SPADES) score -= 90;
        var hiOut = CT.highestOutstanding(tr, hand, s);
        if (hiOut > r) score += 60;                        /* somebody can take it */
        why = 'bid is made: lead a card that will lose';

      } else if (sit.mode === 'SET') {
        score = (boss ? 320 : 0) + r * 7;
        if (s === SPADES) {
          var so2 = CT.spadesOut(tr, hand);
          score += (r > so2.high) ? 120 : -60;
        }
        why = 'setting them: take tricks away';

      } else {
        /* NEED — 5.1.1 to 5.1.5 */
        var slen = C.suitLength(hand, SPADES);
        var spadesOut = CT.spadesOut(tr, hand);
        score = r * 2 + L * 3;
        if (s !== SPADES) {
          if (r === A && tr.trickNo < 4) { score += 170 - L * 8; why = '5.1.1 cash a side ace early'; }
          else if (boss) { score += 120; why = '5.1.3 cash a winner'; }
          else { score += 60 - r * 5 + L * 6; why = '5.1.4 low from length'; }
        } else {
          /* 5.1.2 spades only from length or from the top */
          var topTwo = (r > spadesOut.high);
          if (slen >= 5 || (topTwo && slen >= 4)) {
            score += 130 + r * 3; why = '5.1.3 draw trumps, I am long in spades';
          } else if (topTwo && sit.desperate) {
            score += 110; why = 'cash the top spade, we need every trick';
          } else if (!topTwo && slen >= 3 && r >= Q && spadesOut.high === A) {
            score += 40; why = '5.1.5 force out the ace of spades';
          } else {
            score -= 140; why = '5.1.2 too early to lead spades';
          }
        }
      }
      out.push({ card: card, score: score, why: why });
    }
    out.sort(function (a, b) { return b.score - a.score; });
    return out;
  }

  /* 4.6 — can their nil still be made to take THIS trick?
   *
   * They avoid it by playing under the card that is holding the trick, which
   * they can do only if they hold something lower in the led suit.  The lowest
   * card nobody has seen is a lower bound on what they could duck with: if even
   * that is at or above the winning card, every card they can legally play
   * beats it and the trick is theirs.  A known void means they discard instead,
   * and nothing we do here can touch them.
   *
   * This is a widening of the flat rank rule, not a replacement for it: the
   * count only ever adds cases, because a trick above the flat threshold is
   * still worth holding down when we can see they have nothing to duck with.
   * attackNilSlack < 0 keeps the flat rule alone. */
  function nilCanBeForced(ctx, seat, led, winCard) {
    var pp = ctx.playParams || play_params;
    var r = C.rankOf(winCard);
    if (r <= pp.attackNilDuckMaxRank) return true;
    if (pp.attackNilSlack < 0) return false;
    if (ctx.tracker.voids[seat][led]) return false;
    var escape = CT.lowestOutstanding(ctx.tracker, ctx.hand, led);
    if (escape < 0) return false;
    return escape >= r - pp.attackNilSlack;
  }

  /* ---- 5.2 / 5.3 / 5.4 / 5.5 following ---------------------------------- */
  function rankFollow(ctx, sit, legal) {
    var pp = ctx.playParams || play_params;
    var tr = ctx.tracker, hand = ctx.hand, trick = ctx.trick;
    var led = C.suitOf(trick[0].card);
    var pos = trick.length;                       /* 1 = second hand ... 3 = fourth */
    var winner = R.trickWinner(trick);
    var winCard = R.winningCard(trick);
    var partnerWinning = winner === sit.partner;
    var canFollow = C.suitLength(hand, led) > 0;
    var i, card;

    var partnerPlayed = seatPlayed(trick, sit.partner) >= 0;
    var nils = nilTargets(ctx, sit);
    /* Which of their nils is still to play behind us, and can still be made to
     * take this trick?  With two of them one is usually enough. */
    var forceable = false, nilWinning = false;
    for (i = 0; i < nils.length; i++) {
      if (winner === nils[i]) nilWinning = true;
      if (seatPlayed(trick, nils[i]) < 0 && nilCanBeForced(ctx, nils[i], led, winCard)) forceable = true;
    }

    /* is the card holding the trick unbeatable by anything still unseen? */
    var partnerCardBoss = partnerWinning &&
      (C.suitOf(winCard) === SPADES ? CT.isBoss(tr, hand, winCard)
                                    : (CT.isBoss(tr, hand, winCard) &&
                                       CT.spadesOut(tr, hand).count === 0));

    /* ---- do we want this trick? ---- */
    /* 2.7 — both of us bid nil, and partner is holding the trick.  Partner's
     * nil dies here unless somebody takes it off them, and the only hand that
     * can is one that still has to play.  Playing over partner cannot cost
     * more than staying under: either an opponent takes it and both nils live,
     * or we take it and we have traded partner's hundred for our own. */
    var canBeat = false;
    for (i = 0; i < legal.length; i++) if (R.beats(legal[i], trick)) { canBeat = true; break; }
    var rescue = pp.nilRescue && sit.doubleNil && partnerPlayed &&
                 partnerWinning && pos < 3 && canBeat;

    var want, reason, keepLow = false;
    if (rescue) { want = true; reason = '2.7 both nil: lift it off partner'; }
    else if (sit.selfNil) { want = false; reason = '2.1 nil: stay under'; }
    else if (sit.coverNil) {
      if (partnerPlayed && partnerWinning) { want = true; reason = '3.1 overtake my nil partner'; }
      else if (!partnerPlayed) { want = true; reason = '3.1 win it so partner can dump'; }
      else { want = false; reason = '3.1 partner is already safe'; }
    }
    else if (nilWinning) { want = false; reason = '4.3 duck under their nil'; keepLow = true; }
    /* 4.6 — the nil bidder still has to play, and plays after us.  Winning this
     * trick hands them a free discard; leaving it low may force them to take it.
     * A broken nil is a 200-point swing, so this outranks our own contract
     * unless we need every remaining trick.  4.7 — with two nils against us
     * one duck threatens both, and it is enough that either can be forced. */
    else if (forceable && !sit.desperate) {
      want = false; keepLow = true;
      reason = nils.length > 1 ? '4.7 keep it low, both their nils still have to play'
                               : '4.6 keep the trick low, their nil still has to play';
    }
    else if (sit.mode === 'DUCK') { want = false; reason = '5.4.3 bid is made, no more bags'; }
    else if (partnerCardBoss) { want = false; reason = '5.3.2 partner has it won'; }
    else if (pos === 3 && partnerWinning) { want = false; reason = '5.4.1 partner wins it'; }
    else if (sit.mode === 'SET') { want = true; reason = '6.2 take it, they can still be set'; }
    else if (pos === 1) {
      /* 5.2 second hand low, with the two exceptions */
      var bossHere = false;
      for (i = 0; i < legal.length; i++) if (R.beats(legal[i], trick) && CT.isBoss(tr, hand, legal[i])) bossHere = true;
      if (!canFollow && C.suitLength(hand, SPADES) > 0) { want = true; reason = '5.5.1 ruff, we need tricks'; }
      else if (bossHere) { want = true; reason = '5.2.2 take it with the boss card'; }
      else if (tr.voids[sit.partner][led]) { want = true; reason = '5.2.3 partner is void, it is on me'; }
      else if (sit.desperate) { want = true; reason = 'we need every remaining trick'; }
      else { want = false; reason = '5.2.1 second hand low'; }
    }
    else if (pos === 2) { want = true; reason = '5.3.1 third hand high'; }
    else { want = !partnerWinning; reason = want ? '5.4.2 win it cheaply' : '5.4.1 partner wins it'; }

    /* Shedding: when a trick is lost or already ours, dump the dangerous card. */
    var shed = !keepLow && (sit.selfNil || sit.mode === 'DUCK' ||
               (pos === 3 && partnerWinning && sit.mode !== 'NEED'));

    var out = [];
    for (i = 0; i < legal.length; i++) {
      card = legal[i];
      var r = C.rankOf(card), s = C.suitOf(card);
      var wins = R.beats(card, trick);
      var score, why;

      if (want) {
        if (wins) {
          score = 1000 - r * 4;                       /* 5.3.4 / 5.4.2 cheapest winner */
          if (s === SPADES && led !== SPADES) {
            score -= 10;                              /* 5.5.2 lowest ruff, slight cost */
            if (sit.coverNil && r > CT.spadesOut(tr, hand).high && tr.trickNo < 9) score -= 300; /* 3.5 */
          }
          why = reason;
        } else {
          score = 200 - r * 6;                        /* cannot win: keep it cheap */
          if (!canFollow && s === SPADES) score -= 150;  /* 5.5.4 do not waste a spade */
          why = 'cannot win this trick';
        }
      } else {
        if (!wins) {
          score = 900;
          if (sit.selfNil)      score += nilDanger(ctx, card);        /* 2.1 / 2.3 */
          else if (keepLow)     score += 80 - r * 7;                  /* 4.6 bar stays low */
          else if (shed)        score += r * 5 + C.suitLength(hand, s) * 2;  /* 5.4.3 / 5.6.2 */
          else                  score += 60 - r * 5;                  /* keep winners back */
          if (!canFollow) {
            /* 5.6.1 free discard: short suits first, never an ace or guarded king */
            var L = C.suitLength(hand, s);
            if (!shed && !sit.selfNil) {
              score += (5 - Math.min(L, 5)) * 8;
              if (r === A) score -= 220;
              if (r === K && L >= 2) score -= 120;
              if (s === SPADES) score -= 200;         /* keep ruffers */
            }
          }
          why = reason;
        } else {
          /* forced to win, or every card beats it: 2.2 play the lowest */
          score = 100 - r * 8;
          why = sit.selfNil ? '2.2 forced: lowest, hope to be overtaken' : 'unwanted winner';
        }
      }
      out.push({ card: card, score: score, why: why });
    }
    out.sort(function (a, b) { return b.score - a.score; });
    return out;
  }

  function rankMoves(ctx) {
    var sit = situation(ctx);
    var legal = R.legalMoves(ctx.hand, ctx.trick, ctx.spadesBroken);
    if (legal.length === 1) return [{ card: legal[0], score: 0, why: 'only legal card' }];
    return ctx.trick.length === 0 ? rankLead(ctx, sit, legal) : rankFollow(ctx, sit, legal);
  }

  /* The pure heuristic policy, used directly for rollouts (7.3). */
  function greedy(ctx) { return rankMoves(ctx)[0].card; }

  root.play = { situation: situation, rankMoves: rankMoves, greedy: greedy, bagCost: bagCost, params: play_params };
})(typeof globalThis !== 'undefined' ? (globalThis.SP = globalThis.SP || {}) : (this.SP = this.SP || {}));
if (typeof module !== 'undefined') module.exports = globalThis.SP.play;
