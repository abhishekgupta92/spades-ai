/* rules.js — the rules of partnership Spades.  No strategy lives here.
 *
 * Seats 0..3 clockwise.  Teams are (0,2) and (1,3);  teamOf(p) = p & 1.
 * Scoring conventions are the ones stated at the top of STRATEGY.md.
 */
(function (root) {
  'use strict';
  var C = root.cards;
  var SPADES = C.SPADES;

  function teamOf(p) { return p & 1; }
  function partnerOf(p) { return (p + 2) & 3; }
  function isOpponent(a, b) { return teamOf(a) !== teamOf(b); }

  /* ---- legality ------------------------------------------------------- */

  /* trick: array of {player, card} in play order.  Empty means you lead. */
  function legalMoves(hand, trick, spadesBroken) {
    var i, out = [];
    if (trick.length > 0) {
      var led = C.suitOf(trick[0].card);
      for (i = 0; i < hand.length; i++) if (C.suitOf(hand[i]) === led) out.push(hand[i]);
      if (out.length) return out;
      return hand.slice();
    }
    /* Leading.  Spades may not be led until broken, unless that is all you hold. */
    if (spadesBroken) return hand.slice();
    for (i = 0; i < hand.length; i++) if (C.suitOf(hand[i]) !== SPADES) out.push(hand[i]);
    if (out.length) return out;
    return hand.slice();
  }

  /* A spade played when spades were not led breaks them. */
  function breaksSpades(trick, card) {
    if (!C.isSpade(card)) return false;
    if (trick.length === 0) return false;            /* leading a spade needs them already broken */
    return C.suitOf(trick[0].card) !== SPADES;
  }

  function trickWinner(trick) {
    var led = C.suitOf(trick[0].card);
    var best = 0, bestCard = trick[0].card;
    for (var i = 1; i < trick.length; i++) {
      var c = trick[i].card, s = C.suitOf(c);
      var bs = C.suitOf(bestCard);
      if (s === bs) { if (c > bestCard) { best = i; bestCard = c; } }
      else if (s === SPADES && bs !== SPADES) { best = i; bestCard = c; }
      /* anything else is an off-suit discard and cannot win */
    }
    return trick[best].player;
  }

  /* Which card currently holds the trick (not who). */
  function winningCard(trick) {
    var w = trickWinner(trick);
    for (var i = 0; i < trick.length; i++) if (trick[i].player === w) return trick[i].card;
    return trick[0].card;
  }

  /* Does `card` beat the current state of `trick`?  trick may be empty. */
  function beats(card, trick) {
    if (!trick.length) return true;
    var led = C.suitOf(trick[0].card);
    var cur = winningCard(trick);
    var cs = C.suitOf(card), ws = C.suitOf(cur);
    if (cs === ws) return card > cur;
    if (cs === SPADES) return true;         /* ws is not spades, so a spade ruffs */
    return false;                            /* off-suit, non-spade: never wins */
  }

  /* ---- scoring --------------------------------------------------------- */

  /* bids[p]: integer, or the string 'nil' / 'blind'.
   * tricks[p]: tricks taken.
   * bagsIn: [bagsTeam0, bagsTeam1] carried in from previous hands.
   * Returns { score: [d0, d1], bags: [b0, b1], detail: [...] }
   */
  function scoreHand(bids, tricks, bagsIn) {
    var delta = [0, 0];
    var bags = [bagsIn[0] | 0, bagsIn[1] | 0];
    var detail = [null, null];

    for (var t = 0; t < 2; t++) {
      var a = t, b = t + 2;                       /* team 0 = seats 0,2 ; team 1 = seats 1,3 */
      var d = { nil: [], madeBid: null, bagsGained: 0, points: 0 };
      var pts = 0;
      var nilSeats = [], plainSeats = [];
      [a, b].forEach(function (p) {
        if (bids[p] === 'nil' || bids[p] === 'blind') nilSeats.push(p); else plainSeats.push(p);
      });
      var teamTricks = tricks[a] + tricks[b];

      nilSeats.forEach(function (p) {
        var worth = (bids[p] === 'blind') ? 200 : 100;
        var ok = tricks[p] === 0;
        pts += ok ? worth : -worth;
        d.nil.push({ seat: p, blind: bids[p] === 'blind', made: ok, points: ok ? worth : -worth });
      });

      if (plainSeats.length === 2) {
        var teamBid = bids[a] + bids[b];
        if (teamTricks >= teamBid) {
          var over = teamTricks - teamBid;
          pts += 10 * teamBid + over;
          bags[t] += over;
          d.madeBid = true; d.bagsGained = over;
        } else {
          pts -= 10 * teamBid;
          d.madeBid = false;
        }
      } else if (plainSeats.length === 1) {
        var q = plainSeats[0], qb = bids[q];
        if (qb === 0) qb = 0;
        if (tricks[q] >= qb) {
          pts += 10 * qb;
          /* Tricks the nil bidder took still land on the team as bags. */
          var ov = teamTricks - qb;
          if (ov > 0) { pts += ov; bags[t] += ov; d.bagsGained = ov; }
          d.madeBid = true;
        } else {
          pts -= 10 * qb;
          d.madeBid = false;
        }
      } else {
        /* double nil: no contract, every trick taken is a bag */
        if (teamTricks > 0) { pts += teamTricks; bags[t] += teamTricks; d.bagsGained = teamTricks; }
      }

      /* 10-bag penalty, applied as many times as it has been earned. */
      d.bagPenalty = 0;
      while (bags[t] >= 10) { pts -= 100; bags[t] -= 10; d.bagPenalty += 100; }

      d.points = pts;
      delta[t] = pts;
      detail[t] = d;
    }
    return { score: delta, bags: bags, detail: detail };
  }

  /* The bid a seat contributes to its team's contract (nil contributes nothing). */
  function contractOf(bid) { return (bid === 'nil' || bid === 'blind') ? 0 : bid; }
  function isNilBid(bid)   { return bid === 'nil' || bid === 'blind'; }

  root.rules = {
    teamOf: teamOf, partnerOf: partnerOf, isOpponent: isOpponent,
    legalMoves: legalMoves, breaksSpades: breaksSpades,
    trickWinner: trickWinner, winningCard: winningCard, beats: beats,
    scoreHand: scoreHand, contractOf: contractOf, isNilBid: isNilBid
  };
})(typeof globalThis !== 'undefined' ? (globalThis.SP = globalThis.SP || {}) : (this.SP = this.SP || {}));
if (typeof module !== 'undefined') module.exports = globalThis.SP.rules;
