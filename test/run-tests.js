/* run-tests.js — no dependencies.  `node test/run-tests.js` */
'use strict';
var path = require('path');
var base = path.join(__dirname, '..', 'js');

/* game.js keeps its records in localStorage.  Node either has none or warns
   about the one it has, so give it a plain in-memory stand-in and exercise
   the real storage path instead of letting every write fall into a catch. */
(function () {
  var store = {};
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); },
      removeItem: function (k) { delete store[k]; }
    }
  });
})();
['cards', 'rules', 'counting', 'bidding', 'play', 'engine', 'search', 'game']
  .forEach(function (m) { require(path.join(base, m + '.js')); });
var SP = globalThis.SP;
var C = SP.cards, R = SP.rules, CT = SP.counting, B = SP.bidding, P = SP.play, E = SP.engine, S = SP.search, G = SP.game;

var pass = 0, fail = 0, failures = [];
function ok(name, cond, extra) {
  if (cond) { pass++; } else { fail++; failures.push(name + (extra ? '  -> ' + extra : '')); }
}
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) + ' != ' + JSON.stringify(b)); }

var CLUB = 0, DIA = 1, HEART = 2, SPADE = 3;
function c(suit, rankName) { return suit * 13 + C.RANK_NAMES.indexOf(rankName); }

/* ---------------- legal moves ---------------- */
(function () {
  var hand = [c(CLUB,'2'), c(CLUB,'A'), c(HEART,'5'), c(SPADE,'K')];
  var trick = [{ player: 0, card: c(CLUB,'9') }];
  eq('must follow suit', R.legalMoves(hand, trick, true).sort(), [c(CLUB,'2'), c(CLUB,'A')].sort());

  var trick2 = [{ player: 0, card: c(DIA,'9') }];
  eq('void -> anything goes', R.legalMoves(hand, trick2, true).length, 4);

  ok('cannot lead spades unbroken', R.legalMoves(hand, [], false).indexOf(c(SPADE,'K')) === -1);
  ok('can lead spades once broken', R.legalMoves(hand, [], true).indexOf(c(SPADE,'K')) !== -1);

  var allSpades = [c(SPADE,'2'), c(SPADE,'7')];
  eq('all-spade hand may lead spades', R.legalMoves(allSpades, [], false).length, 2);
})();

/* ---------------- trick resolution ---------------- */
(function () {
  var t = [{player:0,card:c(HEART,'K')},{player:1,card:c(HEART,'A')},
           {player:2,card:c(HEART,'3')},{player:3,card:c(CLUB,'A')}];
  eq('highest of led suit wins', R.trickWinner(t), 1);

  var t2 = [{player:0,card:c(HEART,'A')},{player:1,card:c(SPADE,'2')},
            {player:2,card:c(HEART,'K')},{player:3,card:c(HEART,'Q')}];
  eq('a ruff beats the ace', R.trickWinner(t2), 1);

  var t3 = [{player:0,card:c(HEART,'A')},{player:1,card:c(SPADE,'2')},
            {player:2,card:c(SPADE,'3')},{player:3,card:c(HEART,'K')}];
  eq('higher spade beats lower spade', R.trickWinner(t3), 2);

  var t4 = [{player:0,card:c(SPADE,'5')},{player:1,card:c(SPADE,'J')},
            {player:2,card:c(CLUB,'A')},{player:3,card:c(SPADE,'2')}];
  eq('spade lead, highest spade wins', R.trickWinner(t4), 1);

  ok('beats: off-suit discard never wins', R.beats(c(CLUB,'A'), [{player:0,card:c(HEART,'2')}]) === false);
  ok('beats: spade ruffs', R.beats(c(SPADE,'2'), [{player:0,card:c(HEART,'A')}]) === true);
  ok('beats: lower spade does not beat higher', R.beats(c(SPADE,'2'), [{player:0,card:c(SPADE,'3')}]) === false);
})();

/* ---------------- scoring ---------------- */
(function () {
  /* team0 = seats 0,2 ; team1 = seats 1,3 */
  var r = R.scoreHand([4, 3, 2, 4], [4, 3, 2, 4], [0, 0]);
  eq('exact bids, no bags', r.score, [60, 70]);
  eq('no bags gained', r.bags, [0, 0]);

  r = R.scoreHand([4, 3, 2, 4], [5, 3, 2, 3], [0, 0]);
  eq('team0 makes 6 with one bag; team1 bid 7 and took 6, so it is set', r.score, [61, -70]);
  eq('bag tally', r.bags, [1, 0]);

  r = R.scoreHand([5, 3, 3, 2], [3, 4, 2, 4], [0, 0]);
  eq('set team loses ten times the bid', r.score[0], -80);

  r = R.scoreHand([4, 3, 2, 4], [5, 3, 2, 3], [9, 0]);
  eq('tenth bag costs 100', r.score[0], 61 - 100);
  eq('bags reset after penalty', r.bags[0], 0);

  r = R.scoreHand(['nil', 3, 4, 4], [0, 3, 4, 4], [0, 0]);
  eq('nil made, partner made', r.score[0], 100 + 40);

  r = R.scoreHand(['nil', 3, 4, 4], [1, 3, 4, 3], [0, 0]);
  eq('nil failed, partner still made, nil trick is a bag', r.score[0], -100 + 40 + 1);
  eq('failed nil trick becomes a bag', r.bags[0], 1);

  r = R.scoreHand(['nil', 3, 4, 4], ['x', 3, 3, 4].map(function(v,i){return i===0?0:v;}), [0, 0]);
  eq('nil made but partner set', r.score[0], 100 - 40);

  r = R.scoreHand(['blind', 3, 4, 4], [0, 3, 4, 4], [0, 0]);
  eq('blind nil made is 200', r.score[0], 200 + 40);

  r = R.scoreHand(['blind', 3, 4, 4], [2, 3, 4, 2], [0, 0]);
  eq('blind nil failed is -200', r.score[0], -200 + 40 + 2);

  r = R.scoreHand([0, 3, 5, 5], [1, 3, 5, 4], [0, 0]);
  eq('a bid of zero that is not nil adds nothing to the contract', r.score[0], 50 + 1);
  eq('and the extra trick is a bag', r.bags[0], 1);
})();

/* ---------------- counting ---------------- */
(function () {
  var t = CT.newTracker();
  CT.noteCard(t, 0, c(HEART,'A'), -1);
  CT.noteCard(t, 1, c(CLUB,'2'), HEART);
  ok('failing to follow marks a void', t.voids[1][HEART] === true);
  ok('following does not mark a void', t.voids[0][HEART] === false);
  var myHand = [c(HEART,'K')];
  eq('highest outstanding heart after the ace is gone', CT.highestOutstanding(t, myHand, HEART), C.RANK_NAMES.indexOf('Q'));
  ok('my king is now boss', CT.isBoss(t, myHand, c(HEART,'K')) === true);
})();

/* ---------------- bidding ---------------- */
(function () {
  var strong = [c(SPADE,'A'), c(SPADE,'K'), c(SPADE,'Q'), c(SPADE,'5'), c(SPADE,'3'),
                c(HEART,'A'), c(HEART,'K'), c(HEART,'4'), c(CLUB,'A'), c(CLUB,'7'),
                c(DIA,'9'), c(DIA,'6'), c(DIA,'2')];
  var b = B.chooseBid({ hand: strong, seat: 0, order: 0, bids: [null,null,null,null] });
  ok('a monster hand bids at least 6', typeof b.bid === 'number' && b.bid >= 6, 'got ' + b.bid);

  var nilish = [c(SPADE,'4'), c(SPADE,'2'), c(HEART,'8'), c(HEART,'6'), c(HEART,'3'),
                c(CLUB,'9'), c(CLUB,'5'), c(CLUB,'4'), c(CLUB,'2'),
                c(DIA,'7'), c(DIA,'5'), c(DIA,'3'), c(DIA,'2')];
  b = B.chooseBid({ hand: nilish, seat: 0, order: 0, bids: [null,null,null,null] });
  eq('a hand with nothing bids nil', b.bid, 'nil');

  var withAceSpades = nilish.slice();
  withAceSpades[0] = c(SPADE,'A');
  b = B.chooseBid({ hand: withAceSpades, seat: 0, order: 0, bids: [null,null,null,null] });
  ok('never nil holding the ace of spades', b.bid !== 'nil', 'got ' + b.bid);
  ok('nil risk vetoes the ace of spades', B.nilRisk(withAceSpades).veto !== null);

  var longSpades = [c(SPADE,'9'),c(SPADE,'8'),c(SPADE,'7'),c(SPADE,'5'),c(SPADE,'3'),
                    c(HEART,'6'),c(HEART,'3'),c(CLUB,'8'),c(CLUB,'5'),c(CLUB,'2'),
                    c(DIA,'7'),c(DIA,'4'),c(DIA,'2')];
  ok('never nil with five spades', B.nilRisk(longSpades).veto !== null);

  var bidsSoFar = [3, 4, 3, null];
  var mid = [c(SPADE,'A'),c(SPADE,'4'),c(HEART,'A'),c(HEART,'7'),c(HEART,'3'),
             c(CLUB,'K'),c(CLUB,'6'),c(CLUB,'3'),c(DIA,'Q'),c(DIA,'9'),c(DIA,'8'),c(DIA,'5'),c(DIA,'2')];
  b = B.chooseBid({ hand: mid, seat: 3, order: 3, bids: bidsSoFar });
  ok('last bidder does not make the board total thirteen', 3 + 4 + 3 + b.bid !== 13, 'total ' + (10 + b.bid));
})();

/* ---------------- a whole hand plays legally ---------------- */
(function () {
  var rand = C.rng(12345);
  for (var g = 0; g < 60; g++) {
    var hands = C.deal(rand);
    var bids = [];
    for (var p = 0; p < 4; p++) bids.push(B.chooseBid({ hand: hands[p], seat: p, order: p, bids: bids.concat([null,null,null,null]).slice(0,4) }).bid);
    var st = E.createHand(hands, bids, [0, 0], 0);
    var illegal = 0, played = 0;
    while (!E.handOver(st)) {
      var p2 = st.turn;
      var legal = E.legalFor(st, p2);
      var card = P.greedy(E.viewFor(st, p2));
      if (legal.indexOf(card) === -1) illegal++;
      E.playCard(st, card);
      played++;
    }
    if (illegal) { ok('all plays legal (game ' + g + ')', false, illegal + ' illegal'); return; }
    if (played !== 52) { ok('52 cards played (game ' + g + ')', false, 'got ' + played); return; }
    var tw = st.tracker.tricksWon;
    if (tw[0] + tw[1] + tw[2] + tw[3] !== 13) { ok('13 tricks total (game ' + g + ')', false); return; }
  }
  ok('60 greedy hands play out legally, 52 cards, 13 tricks', true);
})();

/* ---------------- the nil bidder actually ducks ---------------- */
(function () {
  var tracker = CT.newTracker();
  var hand = [c(HEART,'K'), c(HEART,'4'), c(HEART,'2')];
  var ctx = {
    hand: hand, seat: 0, trick: [{ player: 3, card: c(HEART,'9') }],
    tracker: tracker, bids: ['nil', 3, 4, 3], spadesBroken: false, bags: { us: 0, them: 0 }
  };
  eq('2.1 nil plays the highest card that still loses', P.greedy(ctx), c(HEART,'4'));

  ctx.hand = [c(HEART,'K'), c(HEART,'4')];
  ctx.trick = [{ player: 3, card: c(HEART,'3') }];
  eq('2.2 when every card wins, nil plays the lowest', P.greedy(ctx), c(HEART,'4'));
})();

/* ---------------- bag avoidance ---------------- */
(function () {
  var tracker = CT.newTracker();
  tracker.tricksWon = [3, 0, 1, 0];
  tracker.trickNo = 4;
  var hand = [c(HEART,'A'), c(HEART,'9'), c(HEART,'2'), c(CLUB,'K')];
  var ctx = {
    hand: hand, seat: 0, trick: [{ player: 3, card: c(HEART,'5') }],
    tracker: tracker, bids: [2, 3, 2, 3], spadesBroken: false, bags: { us: 7, them: 0 }
  };
  var sit = P.situation(ctx);
  eq('contract made -> DUCK or SET', sit.need <= 0, true);
  var picked = P.greedy(ctx);
  ok('does not take a needless trick with the ace', picked !== c(HEART,'A'), C.cardName(picked));
})();

/* ---------------- fourth hand throws high when the trick is already ours --- */
(function () {
  var tracker = CT.newTracker();
  tracker.tricksWon = [2, 0, 2, 0];
  tracker.trickNo = 4;
  var hand = [c(CLUB,'K'), c(CLUB,'3'), c(HEART,'7')];
  var ctx = {
    hand: hand, seat: 0,
    trick: [{ player: 1, card: c(CLUB,'4') }, { player: 2, card: c(CLUB,'A') }, { player: 3, card: c(CLUB,'5') }],
    tracker: tracker, bids: [2, 3, 2, 3], spadesBroken: false, bags: { us: 4, them: 0 }
  };
  eq('5.4.3 shed the king when partner has already won it', P.greedy(ctx), c(CLUB,'K'));
})();

/* ---------------- deal sampling respects voids ---------------- */
(function () {
  var t = CT.newTracker();
  t.cardsLeft = [3, 3, 3, 3];
  for (var i = 0; i < 52; i++) t.played[i] = 1;
  var myHand = [c(SPADE,'A'), c(SPADE,'K'), c(SPADE,'Q')];
  var pool = [c(HEART,'A'),c(HEART,'K'),c(HEART,'Q'),c(CLUB,'A'),c(CLUB,'K'),c(CLUB,'Q'),
              c(DIA,'A'),c(DIA,'K'),c(DIA,'Q')];
  pool.concat(myHand).forEach(function (cc) { t.played[cc] = 0; });
  t.voids[1][HEART] = true;
  var rand = C.rng(7);
  var okAll = true;
  for (var n = 0; n < 200; n++) {
    var hands = S.sampleDeal(t, myHand, 0, rand);
    if (!hands) { okAll = false; break; }
    if (hands[1].some(function (cc) { return C.suitOf(cc) === HEART; })) { okAll = false; break; }
    if (hands[1].length !== 3 || hands[2].length !== 3 || hands[3].length !== 3) { okAll = false; break; }
  }
  ok('7.2 sampled deals respect voids and hand sizes', okAll);
})();

/* ---------------- 3.2 covering a nil means leading winners ---------------- */
(function () {
  var t = CT.newTracker();
  t.trickNo = 2; t.tricksWon = [1, 1, 0, 0];
  var hand = [c(HEART,'A'), c(HEART,'4'), c(CLUB,'6'), c(CLUB,'3'), c(DIA,'5')];
  var ctx = { hand: hand, seat: 0, trick: [], tracker: t,
              bids: [4, 3, 'nil', 3], spadesBroken: false, bags: { us: 0, them: 0 } };
  var sit = P.situation(ctx);
  ok('3.x partner nil is recognised as cover mode', sit.coverNil === true);
  eq('3.2 covering a nil, lead the ace', P.greedy(ctx), c(HEART,'A'));
})();

/* ---------------- 4.3 duck under an opponent's nil ---------------- */
(function () {
  var t = CT.newTracker();
  t.trickNo = 3; t.tricksWon = [1, 0, 1, 1];      /* seat 1's nil is still alive */
  /* seat 1 bid nil and is currently winning the trick with the 9 */
  var hand = [c(HEART,'K'), c(HEART,'2'), c(CLUB,'8')];
  var ctx = { hand: hand, seat: 2,
              trick: [{ player: 0, card: c(HEART,'3') }, { player: 1, card: c(HEART,'9') }],
              tracker: t, bids: [3, 'nil', 4, 3], spadesBroken: false, bags: { us: 0, them: 0 } };
  var sit = P.situation(ctx);
  eq('4.x an opponent nil is recognised', sit.attackNil, 1);
  eq('4.3 do not beat the nil bidder who is winning', P.greedy(ctx), c(HEART,'2'));
})();

/* ---------------- 4.6 duck only when a duck can force them ---------------- */
(function () {
  function ctxWith(winningCard) {
    var t = CT.newTracker();
    t.trickNo = 3; t.tricksWon = [1, 0, 1, 1];     /* seat 1's nil is alive */
    /* partner (seat 2) led, an opponent played; seat 1 (nil) plays last */
    return {
      hand: [c(HEART,'K'), c(HEART,'9'), c(HEART,'2')], seat: 0,
      trick: [{ player: 2, card: c(HEART,'3') }, { player: 3, card: winningCard }],
      tracker: t, bids: [3, 'nil', 3, 3], spadesBroken: false, bags: { us: 0, them: 0 }
    };
  }
  eq('4.6 a five is holding it, so duck and leave the bar low',
     P.greedy(ctxWith(c(HEART,'5'))), c(HEART,'2'));
  eq('4.6 a queen is holding it, so a duck forces nobody — take it',
     P.greedy(ctxWith(c(HEART,'Q'))), c(HEART,'K'));
})();

/* ---------------- counting: the lowest card still unaccounted for ------- */
(function () {
  var t = CT.newTracker();
  var hand = [c(HEART,'2'), c(HEART,'K')];
  eq('lowestOutstanding skips my own cards', CT.lowestOutstanding(t, hand, HEART),
     C.RANK_NAMES.indexOf('3'));
  t.played[c(HEART,'3')] = true; t.played[c(HEART,'4')] = true;
  eq('lowestOutstanding skips played cards', CT.lowestOutstanding(t, hand, HEART),
     C.RANK_NAMES.indexOf('5'));
})();

/* ---------------- 4.6 widened: duck when they have nothing to duck with -- */
(function () {
  /* A queen is holding the trick, which the flat rank rule will not duck under.
     But every heart below the ace is either mine or already played, so their
     nil cannot get under it either: holding the trick down still forces them. */
  function ctxWith(pp) {
    var t = CT.newTracker();
    t.trickNo = 6; t.tricksWon = [1, 0, 1, 1];        /* seat 1's nil is alive */
    ['3','4','5','6','7','8','10','J','Q'].forEach(function (n) {
      t.played[c(HEART, n)] = true;
    });
    return {
      hand: [c(HEART,'K'), c(HEART,'9'), c(HEART,'2')], seat: 0,
      trick: [{ player: 2, card: c(HEART,'3') }, { player: 3, card: c(HEART,'Q') }],
      tracker: t, bids: [3, 'nil', 3, 3], spadesBroken: false,
      bags: { us: 0, them: 0 }, playParams: pp
    };
  }
  var flat = Object.assign({}, P.params, { attackNilSlack: -1 });
  var wide = Object.assign({}, P.params, { attackNilSlack: 0 });
  eq('4.6 the flat rank rule alone takes the queen',
     P.greedy(ctxWith(flat)), c(HEART,'K'));
  eq('4.6 counting shows they cannot duck either, so leave it low',
     P.greedy(ctxWith(wide)), c(HEART,'2'));
})();

/* ---------------- 4.1b lead where their escape cards are gone ----------- */
(function () {
  var t = CT.newTracker();
  /* diamonds below the king are all accounted for; clubs are wide open */
  ['3','4','6','8','9','10','J','Q'].forEach(function (n) { t.played[c(DIA, n)] = true; });
  var hand = [c(CLUB,'2'), c(CLUB,'5'), c(CLUB,'7'),
              c(DIA,'2'),  c(DIA,'5'),  c(DIA,'7')];
  function ctx(w) {
    return { hand: hand, seat: 0, trick: [], tracker: t,
             bids: [3, 'nil', 3, 3], spadesBroken: true, bags: { us: 0, them: 0 },
             playParams: Object.assign({}, P.params, { attackEscapeWeight: w }) };
  }
  ok('4.1b with no escape weight the two suits are interchangeable',
     C.suitOf(P.greedy(ctx(0))) === CLUB || C.suitOf(P.greedy(ctx(0))) === DIA);
  eq('4.1b attack the suit whose small cards are gone',
     C.suitOf(P.greedy(ctx(12))), DIA);
})();

/* ---------------- 5.4.4 a deep bag pile ends the chase ------------------ */
(function () {
  var t = CT.newTracker();
  t.trickNo = 6; t.tricksWon = [3, 0, 3, 0];          /* our six are in, theirs are not */
  var ctx = {
    hand: [c(HEART,'A'), c(CLUB,'A'), c(DIA,'4')], seat: 0, trick: [], tracker: t,
    bids: [3, 3, 3, 3], spadesBroken: true, bags: { us: 0, them: 0 }
  };
  var veto = Object.assign({}, P.params, { setBagVeto: 4 });
  ctx.playParams = veto;
  eq('5.4.4 with no bags, chase the set', P.situation(ctx).mode, 'SET');
  ctx.bags = { us: 6, them: 0 };
  eq('5.4.4 six bags deep, take the contract and stop', P.situation(ctx).mode, 'DUCK');
  ctx.playParams = Object.assign({}, P.params, { setBagVeto: 1000 });
  eq('5.4.4 the veto is what stops it, not the bags alone',
     P.situation(ctx).mode, 'SET');
})();

/* ---------------- 5.1.1 / 5.1.2 opening leads ---------------- */
(function () {
  var t = CT.newTracker();
  var hand = [c(SPADE,'K'), c(SPADE,'4'), c(HEART,'A'), c(HEART,'6'),
              c(CLUB,'7'), c(CLUB,'5'), c(CLUB,'2'), c(DIA,'9'), c(DIA,'3')];
  var ctx = { hand: hand, seat: 0, trick: [], tracker: t,
              bids: [4, 3, 3, 3], spadesBroken: true, bags: { us: 0, them: 0 } };
  eq('5.1.1 cash the side ace early', P.greedy(ctx), c(HEART,'A'));
  var ranked = P.rankMoves(ctx);
  var spadeRank = ranked.findIndex(function (r) { return C.isSpade(r.card); });
  ok('5.1.2 spades are not the first choice from a short holding', spadeRank > 0, 'spade at ' + spadeRank);
})();

/* ---------------- 6.2 an unreachable set is not chased ---------------- */
(function () {
  var t = CT.newTracker();
  t.trickNo = 9; t.tricksWon = [3, 3, 2, 1];     /* 9 tricks gone, 4 left */
  var hand = [c(HEART,'A'), c(HEART,'3'), c(CLUB,'4'), c(DIA,'2')];
  /* our team bid 5 and has 5; they bid 3 and have 4 -> already made, nothing to set */
  var ctx = { hand: hand, seat: 0, trick: [], tracker: t,
              bids: [3, 2, 2, 1], spadesBroken: true, bags: { us: 7, them: 0 } };
  var sit = P.situation(ctx);
  eq('6.3 contract made and nothing to set -> DUCK', sit.mode, 'DUCK');
  ok('5.1.6 with the bid made, do not lead the ace',
     P.greedy(ctx) !== c(HEART,'A'), C.cardName(P.greedy(ctx)));
})();

/* ---------------- a set that IS reachable is chased ---------------- */
(function () {
  var t = CT.newTracker();
  t.trickNo = 10; t.tricksWon = [4, 2, 3, 1];    /* 3 tricks left */
  var hand = [c(SPADE,'A'), c(SPADE,'K'), c(HEART,'2')];
  /* we bid 6 and have 7 (made); they bid 6 and have 3, so they need all 3 left */
  var ctx = { hand: hand, seat: 0, trick: [], tracker: t,
              bids: [3, 3, 3, 3], spadesBroken: true, bags: { us: 0, them: 0 } };
  var sit = P.situation(ctx);
  eq('6.2 a reachable set puts us in SET mode', sit.mode, 'SET');
  ok('6.2 and we take tricks to get it', C.isSpade(P.greedy(ctx)), C.cardName(P.greedy(ctx)));
})();

/* ---------------- the search never invents cards ---------------- */
(function () {
  var rand = C.rng(5150);
  var leak = 0, runs = 0;
  for (var g = 0; g < 8; g++) {
    var hands = C.deal(rand), bids = [3, 3, 3, 3];
    var state = E.createHand(hands, bids, [0, 0], 0);
    while (!E.handOver(state)) {
      var p = state.turn, ctx = E.viewFor(state, p);
      if (state.tracker.trickNo >= 4 && state.tracker.trickNo <= 9) {
        var sampled = S.sampleDeal(state.tracker, ctx.hand, p, rand);
        if (sampled) {
          runs++;
          for (var q = 0; q < 4; q++) {
            if (q === p) continue;
            for (var i = 0; i < sampled[q].length; i++) {
              var card = sampled[q][i];
              if (state.tracker.played[card] || ctx.hand.indexOf(card) !== -1) leak++;
              if (state.tracker.voids[q][C.suitOf(card)]) leak++;
            }
          }
        }
      }
      E.playCard(state, P.greedy(ctx));
    }
  }
  ok('7.2 sampler only ever deals genuinely unseen cards (' + runs + ' samples)', leak === 0, leak + ' leaks');
})();

/* ---------------- the game record replays a hand exactly ---------------- */
(function () {
  /* A record keeps only the first leader and the 52 cards in play order.
     Everything sim/review.js does rests on those being enough to recover
     who held what, so check it against a hand whose deal we know. */
  var rand = C.rng(4242);
  var deal = C.deal(rand), bids = [3, 3, 3, 4];
  var st = E.createHand(deal, bids, [0, 0], 1);
  var moves = [];
  while (!E.handOver(st)) {
    var card = P.greedy(E.viewFor(st, st.turn));
    moves.push(card);
    E.playCard(st, card);
  }
  eq('record holds all 52 cards', moves.length, 52);

  function handsOf(first, mv) {              /* the reader in sim/review.js */
    var hands = [[], [], [], []], leader = first;
    for (var k = 0; k < 13; k++) {
      var tk = [];
      for (var j = 0; j < 4; j++) {
        var p = (leader + j) & 3, card = mv[k * 4 + j];
        hands[p].push(card); tk.push({ player: p, card: card });
      }
      leader = R.trickWinner(tk);
    }
    return hands;
  }
  var back = handsOf(1, moves);
  var same = true;
  for (var p = 0; p < 4; p++) {
    var a = deal[p].slice().sort(function (x, y) { return x - y; });
    var b = back[p].slice().sort(function (x, y) { return x - y; });
    if (JSON.stringify(a) !== JSON.stringify(b)) same = false;
  }
  ok('a hand replays from (first leader + 52 cards) alone', same);

  /* and the replay scores the same, which is what the counterfactual needs */
  var st2 = E.createHand(back, bids, [0, 0], 1);
  for (var i = 0; i < moves.length; i++) E.playCard(st2, moves[i]);
  eq('replayed hand wins the same tricks', st2.tracker.tricksWon, st.tracker.tricksWon);
  eq('replayed hand scores the same',
     R.scoreHand(bids, st2.tracker.tricksWon, [0, 0]).score,
     R.scoreHand(bids, st.tracker.tricksWon, [0, 0]).score);
})();

/* -------- a part-played game is kept, and kept only once -------- */
(function () {
  /* The first version only filed a game that reached the target, so stopping
     one or starting another threw its hands away — which is how two real
     games went missing. */
  var st = G.create(500, 99);
  eq('nothing to file before a hand is played', G.abandonGame(st), null);

  G.startHand(st);
  while (G.currentBidder(st) >= 0) {
    if (G.currentBidder(st) === 0) G.setBid(st, 0, G.suggestBid(st).bid); else G.aiBid(st);
  }
  while (st.phase === 'play') G.play(st, P.greedy(G.viewFor(st, G.live(st).turn)));
  G.finishHand(st);

  var rec = G.abandonGame(st);
  ok('a part-played game is filed', !!rec);
  eq('and marked as what it is', rec && rec.end, 'abandoned');
  eq('with its hand kept', rec && rec.hands.length, 1);
  eq('and that hand replayable', rec && rec.hands[0].moves.length, 52);
  eq('filing it twice files nothing', G.abandonGame(st), null);
  eq('and the log holds exactly the one', G.readLog().length, 1);
  G.clearLog();

  /* a game that did reach the target is marked differently and never refiled */
  var st2 = G.create(500, 7);
  st2.history = [{ handNo: 1, first: 0, bids: [1,1,1,1], tricks: [4,3,3,3],
                   plays: [], delta: [10,10], bagsBefore: [0,0] }];
  eq('a finished game is marked target', G.gameRecord(st2, 'us').end, 'target');
  st2.logged = true;
  eq('and is not filed again on abandon', G.abandonGame(st2), null);
})();

/* ---------------- 2.7 both of us on nil: lift it off partner ------------ */
(function () {
  /* Partner bid nil too and is holding the trick with the nine.  One opponent
     has still to play, so playing over partner moves the trick to a hand that
     can still be overtaken.  Staying under guarantees partner's nil dies. */
  function ctx(pp) {
    var t = CT.newTracker();
    t.trickNo = 3; t.tricksWon = [0, 1, 0, 1];     /* both our nils still alive */
    return {
      hand: [c(HEART,'10'), c(HEART,'K'), c(HEART,'2')], seat: 0,
      trick: [{ player: 2, card: c(HEART,'9') }, { player: 3, card: c(HEART,'4') }],
      tracker: t, bids: ['nil', 3, 'nil', 3], spadesBroken: false,
      bags: { us: 0, them: 0 }, playParams: pp
    };
  }
  var on  = Object.assign({}, P.params, { nilRescue: 1 });
  var off = Object.assign({}, P.params, { nilRescue: 0 });
  eq('2.7 the double nil is seen', P.situation(ctx(on)).doubleNil, true);
  eq('2.7 without the rule, stay under and let partner take it',
     P.greedy(ctx(off)), c(HEART,'2'));
  eq('2.7 with it, take it off partner with the cheapest winner',
     P.greedy(ctx(on)), c(HEART,'10'));
})();

/* ---------------- 4.7 two nils against us ------------------------------- */
(function () {
  /* Seats 1 and 3 both bid nil.  Seat 1 has played; seat 3 has not, and the
     seven holding the trick is low enough that seat 3 may be forced to take
     it.  Reading only the first nil, the old code saw a nil that had already
     played, fell through to third hand high, and handed seat 3 a free duck. */
  function ctx(multi) {
    var t = CT.newTracker();
    t.trickNo = 4; t.tricksWon = [1, 0, 1, 0];     /* both their nils alive */
    return {
      hand: [c(HEART,'A'), c(HEART,'3')], seat: 0,
      trick: [{ player: 1, card: c(HEART,'2') }, { player: 2, card: c(HEART,'7') }],
      tracker: t, bids: [3, 'nil', 3, 'nil'], spadesBroken: false,
      bags: { us: 0, them: 0 },
      playParams: Object.assign({}, P.params, { multiNil: multi })
    };
  }
  eq('4.7 both of their nils are tracked', P.situation(ctx(1)).attackNils.length, 2);
  eq('4.7 reading one nil only, third hand goes high', P.greedy(ctx(0)), c(HEART,'A'));
  eq('4.7 reading both, keep it low for the one still to play',
     P.greedy(ctx(1)), c(HEART,'3'));
})();

/* ---------------- 6.2b the set you chase on an underbid table ----------- */
(function () {
  /* Four twos: the table bid eight and five tricks belong to nobody.  Our bid
     is in, so every trick we take from here is a bag, and the set needs six of
     the nine left.  With the surplus counted that is not a set, it is a way of
     collecting the whole surplus ourselves. */
  var t = CT.newTracker();
  t.trickNo = 4; t.tricksWon = [2, 0, 2, 0];
  var ctx = {
    hand: [c(HEART,'A'), c(CLUB,'4'), c(DIA,'3')], seat: 0, trick: [], tracker: t,
    bids: [2, 2, 2, 2], spadesBroken: true, bags: { us: 0, them: 0 }
  };
  eq('6.2b five tricks nobody bid for', P.situation(ctx).surplus, 5);
  ctx.playParams = Object.assign({}, P.params, { setSurplus: 0 });
  eq('6.2b ignoring the surplus, the set looks reachable', P.situation(ctx).mode, 'SET');
  ctx.playParams = Object.assign({}, P.params, { setSurplus: 2 });
  eq('6.2b counting it, give the surplus away instead', P.situation(ctx).mode, 'DUCK');

  /* A table that bid the whole pack has no surplus, and the rule is silent. */
  var t2 = CT.newTracker();
  t2.trickNo = 6; t2.tricksWon = [3, 0, 3, 0];
  var full = {
    hand: [c(HEART,'A'), c(CLUB,'4'), c(DIA,'3')], seat: 0, trick: [], tracker: t2,
    bids: [3, 4, 3, 3], spadesBroken: true, bags: { us: 0, them: 0 }
  };
  eq('6.2b a fully bid table has no surplus', P.situation(full).surplus, 0);
  eq('6.2b and the set is still worth chasing', P.situation(full).mode, 'SET');
})();

/* ---------------- 7.3b the bag tax has something to tax ---------------- */
(function () {
  /* The tax multiplies detail[team].bagsGained.  If that field is ever
     renamed the search silently stops taxing and nothing else complains, so
     pin the shape the rollout scorer reads. */
  var made = R.scoreHand([4, 3, 3, 3], [7, 3, 2, 1], [0, 0]);
  eq('7.3b overtricks are reported as bags gained',
     made.detail[0].bagsGained, 2);
  eq('7.3b and a contract made exactly gains none',
     R.scoreHand([4, 3, 3, 3], [5, 3, 2, 3], [0, 0]).detail[0].bagsGained, 0);
  ok('7.3b the shipped engine charges for them', P.params.bagTax > 0);
})();

console.log('');
console.log('  passed: ' + pass + '   failed: ' + fail);
if (fail) { console.log(''); failures.forEach(function (f) { console.log('  FAIL  ' + f); }); process.exit(1); }
console.log('  all tests passed');
