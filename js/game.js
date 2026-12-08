/* game.js — the match: bidding, play, scoring across hands, and persistence.
 * Holds no DOM.  The live hand is rebuilt from (deal + moves) so the saved
 * state stays a plain JSON object.
 */
(function (root) {
  'use strict';
  var C = root.cards, R = root.rules, B = root.bidding, P = root.play,
      E = root.engine, S = root.search;

  var HUMAN = 0;
  var KEY = 'spades-ai.v1';
  var SEAT_NAMES = ['You', 'Rhea', 'Ivo', 'Mara'];

  function create(target, seed) {
    return {
      v: 1,
      target: target || 500,
      seed: (seed === undefined ? (Date.now() & 0x7fffffff) : seed) >>> 0,
      scores: [0, 0],
      bags: [0, 0],
      dealer: 3,                   /* so the human leads the first bid */
      handNo: 0,
      phase: 'newhand',
      deal: null,
      bids: [null, null, null, null],
      bidIdx: 0,
      blindOffered: false,
      moves: [],
      history: [],
      log: []
    };
  }

  function rng(st) {
    /* advance a counter so each hand gets a fresh but reproducible deal */
    st.seed = (st.seed * 1103515245 + 12345) >>> 0;
    return C.rng(st.seed);
  }

  function startHand(st) {
    st.handNo++;
    st.dealer = (st.dealer + 1) & 3;
    st.deal = C.deal(rng(st));
    st.bids = [null, null, null, null];
    st.bidIdx = 0;
    st.moves = [];
    st.blindOffered = false;
    st.phase = 'bid';
    st._live = null;
    return st;
  }

  function firstLeader(st) { return (st.dealer + 1) & 3; }
  function bidderAt(st, i) { return (firstLeader(st) + i) & 3; }
  function currentBidder(st) { return st.bidIdx < 4 ? bidderAt(st, st.bidIdx) : -1; }

  function bidCtx(st, seat, order) {
    var team = R.teamOf(seat);
    return {
      hand: st.deal[seat], seat: seat, order: order, bids: st.bids.slice(),
      scores: { us: st.scores[team], them: st.scores[1 - team] },
      bags: { us: st.bags[team], them: st.bags[1 - team] },
      target: st.target
    };
  }

  /* Is the human allowed to go blind nil this hand? (1.3.5, house rule: 100 behind) */
  function blindEligible(st) {
    var t = R.teamOf(HUMAN);
    return st.scores[1 - t] - st.scores[t] >= 100;
  }

  function aiBid(st) {
    var seat = currentBidder(st);
    if (seat < 0 || seat === HUMAN) return null;
    var ctx = bidCtx(st, seat, st.bidIdx);
    var bid = B.wantsBlindNil(ctx) ? 'blind' : B.chooseBid(ctx).bid;
    return setBid(st, seat, bid);
  }

  function suggestBid(st) {
    return B.chooseBid(bidCtx(st, HUMAN, st.bidIdx));
  }

  function setBid(st, seat, bid) {
    st.bids[seat] = bid;
    st.bidIdx++;
    if (st.bidIdx === 4) {
      st.phase = 'play';
      st._live = null;
    }
    return bid;
  }

  /* ---- the live hand ---- */
  function live(st) {
    if (st._live && st._live._moves === st.moves.length) return st._live;
    var s = E.createHand(st.deal, st.bids, st.bags, firstLeader(st));
    for (var i = 0; i < st.moves.length; i++) E.playCard(s, st.moves[i]);
    s._moves = st.moves.length;
    st._live = s;
    return s;
  }

  function legalNow(st) {
    var s = live(st);
    return E.legalFor(s, s.turn);
  }

  function viewFor(st, seat) {
    var s = live(st), team = R.teamOf(seat);
    return E.viewFor(s, seat, { us: st.bags[team], them: st.bags[1 - team] });
  }

  function aiCard(st, budgetMs) {
    var s = live(st);
    var ctx = viewFor(st, s.turn);
    return S.choose(ctx, { budgetMs: budgetMs === undefined ? 120 : budgetMs });
  }

  function play(st, card) {
    var s = live(st);
    var res = E.playCard(s, card);
    st.moves.push(card);
    s._moves = st.moves.length;
    if (E.handOver(s)) st.phase = 'handEnd';
    return res;
  }

  /* ---- scoring a finished hand ---- */
  function finishHand(st) {
    var s = live(st);
    var res = R.scoreHand(st.bids, s.tracker.tricksWon, st.bags);
    var row = {
      handNo: st.handNo,
      bids: st.bids.slice(),
      tricks: s.tracker.tricksWon.slice(),
      /* every trick of the hand, so the log can still show it afterwards */
      plays: s.tricks.map(function (t) {
        return { cards: t.cards.slice(), winner: t.winner };
      }),
      delta: res.score.slice(),
      detail: res.detail,
      before: st.scores.slice(),
      bagsBefore: st.bags.slice()
    };
    st.scores = [st.scores[0] + res.score[0], st.scores[1] + res.score[1]];
    st.bags = res.bags;
    row.after = st.scores.slice();
    row.bagsAfter = st.bags.slice();
    st.history.push(row);

    var t = R.teamOf(HUMAN), o = 1 - t;
    var done = (st.scores[t] >= st.target || st.scores[o] >= st.target) &&
               st.scores[t] !== st.scores[o];
    st.phase = done ? 'gameOver' : 'newhand';
    row.gameOver = done;
    if (done) row.winner = st.scores[t] > st.scores[o] ? 'us' : 'them';
    return row;
  }

  function bidText(b) {
    if (b === 'nil') return 'Nil';
    if (b === 'blind') return 'Blind Nil';
    return String(b);
  }

  /* ---- persistence ---- */
  function save(st) {
    try {
      var copy = {};
      for (var k in st) if (k !== '_live') copy[k] = st[k];
      localStorage.setItem(KEY, JSON.stringify(copy));
    } catch (e) { /* private mode, quota — the game still plays */ }
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var st = JSON.parse(raw);
      if (!st || st.v !== 1 || !st.scores) return null;
      st._live = null;
      return st;
    } catch (e) { return null; }
  }
  function clear() { try { localStorage.removeItem(KEY); } catch (e) {} }

  root.game = {
    HUMAN: HUMAN, SEAT_NAMES: SEAT_NAMES,
    create: create, startHand: startHand, firstLeader: firstLeader,
    currentBidder: currentBidder, bidderAt: bidderAt, aiBid: aiBid, setBid: setBid,
    suggestBid: suggestBid, blindEligible: blindEligible, bidCtx: bidCtx,
    live: live, legalNow: legalNow, viewFor: viewFor, aiCard: aiCard, play: play,
    finishHand: finishHand, bidText: bidText,
    save: save, load: load, clear: clear
  };
})(typeof globalThis !== 'undefined' ? (globalThis.SP = globalThis.SP || {}) : (this.SP = this.SP || {}));
if (typeof module !== 'undefined') module.exports = globalThis.SP.game;
