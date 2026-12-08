/* counting.js — the public record of the hand.  STRATEGY.md section 6.
 *
 * Everything in here is information any player at the table could have kept
 * themselves: which cards have been played, who showed out of what, how many
 * tricks each seat has.  The AI never looks at another player's hand.
 */
(function (root) {
  'use strict';
  var C = root.cards, R = root.rules;
  var SPADES = C.SPADES;

  function newTracker() {
    return {
      played: new Uint8Array(52),
      playedBy: new Int8Array(52).fill(-1),
      voids: [[false,false,false,false],[false,false,false,false],
              [false,false,false,false],[false,false,false,false]],
      tricksWon: [0, 0, 0, 0],
      cardsLeft: [13, 13, 13, 13],
      spadesPlayed: 0,
      trickNo: 0
    };
  }

  function cloneTracker(t) {
    var n = {
      played: new Uint8Array(t.played),
      playedBy: new Int8Array(t.playedBy),
      voids: t.voids.map(function (v) { return v.slice(); }),
      tricksWon: t.tricksWon.slice(),
      cardsLeft: t.cardsLeft.slice(),
      spadesPlayed: t.spadesPlayed,
      trickNo: t.trickNo
    };
    return n;
  }

  /* Record one card.  ledSuit is the suit of the trick's first card, or -1 if
   * this card IS the lead.  Failing to follow suit is permanent information. */
  function noteCard(t, player, card, ledSuit) {
    t.played[card] = 1;
    t.playedBy[card] = player;
    t.cardsLeft[player]--;
    if (C.isSpade(card)) t.spadesPlayed++;
    if (ledSuit >= 0 && C.suitOf(card) !== ledSuit) t.voids[player][ledSuit] = true;
  }

  function noteTrickEnd(t, winner) { t.tricksWon[winner]++; t.trickNo++; }

  /* Cards neither played nor in `myHand` — i.e. genuinely unknown to me. */
  function unseen(t, myHand) {
    var mine = new Uint8Array(52), out = [], i;
    for (i = 0; i < myHand.length; i++) mine[myHand[i]] = 1;
    for (i = 0; i < 52; i++) if (!t.played[i] && !mine[i]) out.push(i);
    return out;
  }

  /* These three run inside every rollout, thousands of times per decision, so
   * they scan the hand rather than allocating a 52-byte set each call. */
  function inHand(hand, card) {
    for (var i = 0; i < hand.length; i++) if (hand[i] === card) return true;
    return false;
  }

  /* Highest rank of `suit` still out there in someone else's hand, or -1. */
  /* The lowest rank in a suit that is neither played nor in my hand: a lower
     bound on the lowest card any other player can still follow with.  If it is
     at or above the card holding the trick, nobody left can duck under it. */
  function lowestOutstanding(t, myHand, suit) {
    for (var r = 0; r <= 12; r++) {
      var c = suit * 13 + r;
      if (!t.played[c] && !inHand(myHand, c)) return r;
    }
    return -1;
  }

  function highestOutstanding(t, myHand, suit) {
    for (var r = 12; r >= 0; r--) {
      var c = suit * 13 + r;
      if (!t.played[c] && !inHand(myHand, c)) return r;
    }
    return -1;
  }

  /* True if nothing unseen can beat `card` in its own suit. */
  function isBoss(t, myHand, card) {
    return C.rankOf(card) > highestOutstanding(t, myHand, C.suitOf(card));
  }

  /* How many cards of `suit` remain unseen. */
  function outstandingCount(t, myHand, suit) {
    var n = 0;
    for (var r = 0; r < 13; r++) {
      var c = suit * 13 + r;
      if (!t.played[c] && !inHand(myHand, c)) n++;
    }
    return n;
  }

  /* Spades still unseen, and the highest of them. */
  function spadesOut(t, myHand) {
    return { count: outstandingCount(t, myHand, SPADES),
             high: highestOutstanding(t, myHand, SPADES) };
  }

  /* Can `player` still hold a card of `suit`?  Used by the deal sampler and by
   * the "partner is void" exceptions in sections 5.2 and 3.4. */
  function couldHold(t, player, suit) { return !t.voids[player][suit]; }

  /* How many of my cards are guaranteed winners right now: for each suit, the
   * run of top cards I hold with nothing outstanding above them. */
  function sureWinners(t, myHand) {
    var n = 0;
    for (var s = 0; s < 4; s++) {
      var hi = highestOutstanding(t, myHand, s);
      for (var r = 12; r > hi; r--) if (inHand(myHand, s * 13 + r)) n++;
    }
    return n;
  }

  root.counting = {
    newTracker: newTracker, cloneTracker: cloneTracker,
    noteCard: noteCard, noteTrickEnd: noteTrickEnd,
    unseen: unseen, highestOutstanding: highestOutstanding, isBoss: isBoss,
    lowestOutstanding: lowestOutstanding,
    outstandingCount: outstandingCount, spadesOut: spadesOut,
    couldHold: couldHold, sureWinners: sureWinners, inHand: inHand
  };
})(typeof globalThis !== 'undefined' ? (globalThis.SP = globalThis.SP || {}) : (this.SP = this.SP || {}));
if (typeof module !== 'undefined') module.exports = globalThis.SP.counting;
