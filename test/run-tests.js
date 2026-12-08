/* run-tests.js — no dependencies.  `node test/run-tests.js` */
'use strict';
var path = require('path');
var base = path.join(__dirname, '..', 'js');
['cards', 'rules', 'counting', 'bidding', 'play', 'engine', 'search']
  .forEach(function (m) { require(path.join(base, m + '.js')); });
var SP = globalThis.SP;
var C = SP.cards, R = SP.rules, CT = SP.counting, B = SP.bidding, P = SP.play, E = SP.engine, S = SP.search;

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

console.log('');
console.log('  passed: ' + pass + '   failed: ' + fail);
if (fail) { console.log(''); failures.forEach(function (f) { console.log('  FAIL  ' + f); }); process.exit(1); }
console.log('  all tests passed');
