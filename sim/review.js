/* review.js — read exported games and price what the human did.
 *
 *   node sim/review.js games.json            one line per game, then a summary
 *   node sim/review.js games.json --worst 15 list the costliest decisions
 *   cat games.json | node sim/review.js -    read from stdin
 *
 * A hand replays exactly from its first leader and the 52 cards in play order:
 * trick order says who played each card, so every player's thirteen are known.
 * Two questions are asked of each hand.
 *
 *   1. Per decision — what would the engine have played here, and under which
 *      rule?  Disagreement is not automatically a mistake, so the rule is
 *      reported with it; a pattern in the rules is the useful signal.
 *   2. Per hand — the counterfactual.  Deal the same cards again with the same
 *      bids and let the engine play the human's seat.  The difference in hand
 *      points is what the seat was worth in the hands of each.
 */
'use strict';
var path = require('path'), fs = require('fs');
var base = path.join(__dirname, '..', 'js');
['cards', 'rules', 'counting', 'bidding', 'play', 'engine', 'search']
  .forEach(function (m) { require(path.join(base, m + '.js')); });
var SP = globalThis.SP;
var C = SP.cards, R = SP.rules, B = SP.bidding, P = SP.play, E = SP.engine, S = SP.search;

var argv = process.argv.slice(2);
var file = argv[0];
var WORST = (function () { var i = argv.indexOf('--worst'); return i < 0 ? 0 : parseInt(argv[i + 1] || '10', 10); })();
var SAMPLES = (function () { var i = argv.indexOf('--samples'); return i < 0 ? 40 : parseInt(argv[i + 1] || '40', 10); })();
if (!file) { console.error('usage: node sim/review.js <games.json|-> [--worst N] [--samples N]'); process.exit(2); }

var raw = file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8');
var games = JSON.parse(raw);
if (!Array.isArray(games)) games = [games];

/* who held what, from the order the cards fell */
function handsOf(h) {
  var hands = [[], [], [], []], leader = h.first;
  for (var k = 0; k < 13; k++) {
    var tk = [];
    for (var j = 0; j < 4; j++) {
      var p = (leader + j) & 3, card = h.moves[k * 4 + j];
      hands[p].push(card); tk.push({ player: p, card: card });
    }
    leader = R.trickWinner(tk);
  }
  return hands;
}

function enginePick(view) {
  return S.choose(view, { budgetMs: 1e9, maxSamples: SAMPLES, minSamples: Math.min(8, SAMPLES),
                          startTrick: 3, margin: 150, topK: 4 }).card;
}

var tot = { games: 0, hands: 0, decisions: 0, agreed: 0, lost: 0,
            bids: 0, bidExact: 0, bidOver: 0, bidUnder: 0, bidAgreed: 0,
            bags: 0, sets: 0, nilTried: 0, nilMade: 0,
            nilAttacked: 0, nilBroken: 0 };
var ruleMiss = {};          /* rule the engine was applying when we differed */
var worst = [];

games.forEach(function (g) {
  var seat = g.seat === undefined ? 0 : g.seat, team = R.teamOf(seat);
  tot.games++;
  (g.hands || []).forEach(function (h) {
    if (!h.moves || h.moves.length !== 52) return;
    tot.hands++;
    var hands = handsOf(h), bagsIn = h.bagsIn || [0, 0];

    /* 1. decision by decision, against what actually happened */
    var st = E.createHand(hands.map(function (x) { return x.slice(); }), h.bids, bagsIn, h.first);
    for (var m = 0; m < 52; m++) {
      var p = st.turn, card = h.moves[m];
      if (p === seat) {
        var view = E.viewFor(st, p, { us: bagsIn[team], them: bagsIn[1 - team] });
        var legal = E.legalFor(st, p);
        if (legal.length > 1) {
          tot.decisions++;
          var ranked = P.rankMoves(view);
          var pick = enginePick(view);
          if (pick === card) tot.agreed++;
          else {
            var top = ranked[0];
            var why = (top && top.why) || 'no rule';
            ruleMiss[why] = (ruleMiss[why] || 0) + 1;
            var mineRank = 0;
            for (var q = 0; q < ranked.length; q++) if (ranked[q].card === card) mineRank = q;
            worst.push({ game: g.id, hand: h.n, trick: st.tracker.trickNo + 1,
                         played: C.cardName(card), engine: C.cardName(pick),
                         why: why, gap: (top ? top.score : 0) - (ranked[mineRank] ? ranked[mineRank].score : 0) });
          }
        }
      }
      E.playCard(st, card);
    }
    var real = R.scoreHand(h.bids, st.tracker.tricksWon, bagsIn);

    /* 2. the same deal, the engine in that seat */
    var st2 = E.createHand(hands.map(function (x) { return x.slice(); }), h.bids, bagsIn, h.first);
    while (!E.handOver(st2)) {
      var q2 = st2.turn, t2 = R.teamOf(q2);
      E.playCard(st2, enginePick(E.viewFor(st2, q2, { us: bagsIn[t2], them: bagsIn[1 - t2] })));
    }
    var alt = R.scoreHand(h.bids, st2.tracker.tricksWon, bagsIn);
    tot.lost += alt.score[team] - real.score[team];

    /* bidding and the shape of the hand */
    var myBid = h.bids[seat], took = st.tracker.tricksWon[seat];
    if (typeof myBid === 'number') {
      tot.bids++;
      if (took === myBid) tot.bidExact++; else if (took > myBid) tot.bidOver++; else tot.bidUnder++;
      var suggest = B.chooseBid({ hand: hands[seat], seat: seat, order: 0, bids: [null, null, null, null],
                                  scores: { us: 0, them: 0 }, bags: { us: bagsIn[team], them: bagsIn[1 - team] },
                                  target: g.target || 500 }).bid;
      if (suggest === myBid) tot.bidAgreed++;
    }
    var d = real.detail[team];
    tot.bags += d.bagsGained || 0;
    if (d.madeBid === false) tot.sets++;
    d.nil.forEach(function (n) { tot.nilTried++; if (n.made) tot.nilMade++; });
    real.detail[1 - team].nil.forEach(function (n) {
      tot.nilAttacked++; if (!n.made) tot.nilBroken++;
    });
  });
});

function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : 'n/a'; }
var L = [];
L.push('');
var part = games.filter(function (g) { return g.end === 'abandoned'; }).length;
L.push('  ' + tot.games + ' game' + (tot.games === 1 ? '' : 's') + ', ' + tot.hands + ' hands' +
       (part ? '  (' + part + ' left part-played)' : ''));
L.push('  ' + '-'.repeat(52));
L.push('  agreed with the engine      ' + pct(tot.agreed, tot.decisions) +
       '  (' + tot.decisions + ' real choices)');
L.push('  points the seat cost you    ' + (tot.lost / Math.max(1, tot.hands)).toFixed(1) + ' per hand');
L.push('  bid exactly right           ' + pct(tot.bidExact, tot.bids));
L.push('  bid under / over            ' + pct(tot.bidUnder, tot.bids) + ' / ' + pct(tot.bidOver, tot.bids));
L.push('  bid the engine would make   ' + pct(tot.bidAgreed, tot.bids));
L.push('  bags per hand               ' + (tot.bags / Math.max(1, tot.hands)).toFixed(2));
L.push('  set                         ' + pct(tot.sets, tot.hands) + ' of hands');
if (tot.nilTried) L.push('  your nils made              ' + pct(tot.nilMade, tot.nilTried) + ' of ' + tot.nilTried);
if (tot.nilAttacked) L.push('  their nils you broke        ' + pct(tot.nilBroken, tot.nilAttacked) + ' of ' + tot.nilAttacked);
L.push('');
var rules = Object.keys(ruleMiss).sort(function (a, b) { return ruleMiss[b] - ruleMiss[a]; }).slice(0, 6);
if (rules.length) {
  L.push('  where you most often played something else:');
  rules.forEach(function (r) { L.push('    ' + String(ruleMiss[r]).padStart(4) + '  ' + r); });
  L.push('');
}
if (WORST) {
  worst.sort(function (a, b) { return b.gap - a.gap; });
  L.push('  the ' + WORST + ' widest disagreements:');
  worst.slice(0, WORST).forEach(function (w) {
    L.push('    hand ' + w.hand + ' trick ' + String(w.trick).padStart(2) +
           '  you ' + w.played.padEnd(4) + '  engine ' + w.engine.padEnd(4) + '  ' + w.why);
  });
  L.push('');
}
console.log(L.join('\n'));
