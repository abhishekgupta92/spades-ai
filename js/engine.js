/* engine.js — the hand state machine.  Shared by the UI, the simulator and the
 * rollouts inside search.js, so there is exactly one implementation of "what
 * happens when a card is played".
 */
(function (root) {
  'use strict';
  var C = root.cards, R = root.rules, CT = root.counting;

  /* bagsIn is indexed by team: [team0, team1]. */
  function createHand(hands, bids, bagsIn, leader) {
    return {
      hands: hands.map(function (h) { return h.slice(); }),
      bids: bids.slice(),
      bagsIn: [bagsIn[0] | 0, bagsIn[1] | 0],
      trick: [],
      leader: leader,
      turn: leader,
      spadesBroken: false,
      tracker: CT.newTracker(),
      tricks: []                       /* completed tricks, for the log */
    };
  }

  function viewFor(state, p, bags) {
    return {
      hand: state.hands[p],
      seat: p,
      trick: state.trick,
      tracker: state.tracker,
      bids: state.bids,
      spadesBroken: state.spadesBroken,
      bags: bags || { us: state.bagsIn[R.teamOf(p)], them: state.bagsIn[1 - R.teamOf(p)] }
    };
  }

  function legalFor(state, p) {
    return R.legalMoves(state.hands[p], state.trick, state.spadesBroken);
  }

  /* Play one card for state.turn.  Returns {trickComplete, winner} */
  function playCard(state, card) {
    var p = state.turn;
    var ledSuit = state.trick.length ? C.suitOf(state.trick[0].card) : -1;
    var idx = state.hands[p].indexOf(card);
    if (idx === -1) throw new Error('card not in hand: ' + C.cardName(card) + ' seat ' + p);
    state.hands[p].splice(idx, 1);
    CT.noteCard(state.tracker, p, card, ledSuit);
    if (C.isSpade(card)) state.spadesBroken = true;
    state.trick.push({ player: p, card: card });

    if (state.trick.length === 4) {
      var w = R.trickWinner(state.trick);
      CT.noteTrickEnd(state.tracker, w);
      state.tricks.push({ cards: state.trick.slice(), winner: w, leader: state.leader });
      state.trick = [];
      state.leader = w;
      state.turn = w;
      return { trickComplete: true, winner: w };
    }
    state.turn = (p + 1) & 3;
    return { trickComplete: false, winner: -1 };
  }

  function handOver(state) { return state.tracker.trickNo === 13; }

  /* Play a hand to the end.  choose(state, p) -> card. */
  function playOut(state, choose) {
    var guard = 0;
    while (!handOver(state) && guard++ < 60) {
      state.turn === undefined && (state.turn = state.leader);
      var card = choose(state, state.turn);
      playCard(state, card);
    }
    return state.tracker.tricksWon;
  }

  function result(state) {
    return R.scoreHand(state.bids, state.tracker.tricksWon, state.bagsIn);
  }

  root.engine = {
    createHand: createHand, viewFor: viewFor, legalFor: legalFor,
    playCard: playCard, handOver: handOver, playOut: playOut, result: result
  };
})(typeof globalThis !== 'undefined' ? (globalThis.SP = globalThis.SP || {}) : (this.SP = this.SP || {}));
if (typeof module !== 'undefined') module.exports = globalThis.SP.engine;
