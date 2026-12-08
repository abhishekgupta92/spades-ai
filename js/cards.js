/* cards.js — card encoding.
 * A card is an integer 0..51.  suit = (c / 13) | 0,  rank = c % 13.
 * Suits: 0 clubs, 1 diamonds, 2 hearts, 3 spades.  Ranks: 0 = Two ... 12 = Ace.
 * Integers keep the Monte-Carlo rollouts (STRATEGY.md section 7) cheap.
 */
(function (root) {
  'use strict';
  var SPADES = 3;
  var RANK_NAMES = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
  var SUIT_NAMES = ['clubs','diamonds','hearts','spades'];
  var SUIT_GLYPH = ['♣','♦','♥','♠'];

  function suitOf(c)  { return (c / 13) | 0; }
  function rankOf(c)  { return c % 13; }
  function makeCard(s, r) { return s * 13 + r; }
  function isSpade(c) { return suitOf(c) === SPADES; }
  function cardName(c) { return RANK_NAMES[rankOf(c)] + SUIT_GLYPH[suitOf(c)]; }
  function cardId(c)   { return RANK_NAMES[rankOf(c)] + SUIT_NAMES[suitOf(c)][0].toUpperCase(); }

  function fullDeck() {
    var d = [];
    for (var i = 0; i < 52; i++) d.push(i);
    return d;
  }

  /* Mulberry32 — small, fast, seedable.  Determinism is Rule 7.5. */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rand) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = (rand() * (i + 1)) | 0;
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function deal(rand) {
    var d = shuffle(fullDeck(), rand);
    var hands = [[], [], [], []];
    for (var i = 0; i < 52; i++) hands[i % 4].push(d[i]);
    for (var p = 0; p < 4; p++) hands[p].sort(function (a, b) { return a - b; });
    return hands;
  }

  /* Cards of one suit within a hand, ascending by rank. */
  function suitCards(hand, s) {
    var out = [];
    for (var i = 0; i < hand.length; i++) if (suitOf(hand[i]) === s) out.push(hand[i]);
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  function suitLength(hand, s) {
    var n = 0;
    for (var i = 0; i < hand.length; i++) if (suitOf(hand[i]) === s) n++;
    return n;
  }

  function hasCard(hand, c) { return hand.indexOf(c) !== -1; }

  root.cards = {
    SPADES: SPADES, RANK_NAMES: RANK_NAMES, SUIT_NAMES: SUIT_NAMES, SUIT_GLYPH: SUIT_GLYPH,
    suitOf: suitOf, rankOf: rankOf, makeCard: makeCard, isSpade: isSpade,
    cardName: cardName, cardId: cardId, fullDeck: fullDeck,
    rng: rng, shuffle: shuffle, deal: deal,
    suitCards: suitCards, suitLength: suitLength, hasCard: hasCard
  };
})(typeof globalThis !== 'undefined' ? (globalThis.SP = globalThis.SP || {}) : (this.SP = this.SP || {}));
if (typeof module !== 'undefined') module.exports = globalThis.SP.cards;
