/* tune.js — coordinate descent over the constants in STRATEGY.md.
 *
 *   node sim/tune.js --games 1500 --rounds 3
 *
 * A candidate parameter set is seated against the current reference set, the
 * seats are swapped every other game, and the score is the difference in points
 * per hand.  Points per hand is much lower variance than win rate, so it needs
 * far fewer games to separate two configurations.
 */
'use strict';
var pol = require('./policies.js');
var SP = pol.SP;
var C = SP.cards, R = SP.rules, B = SP.bidding, P = SP.play, E = SP.engine;

function arg(n, d) { var i = process.argv.indexOf('--' + n); return i === -1 ? d : process.argv[i + 1]; }
var GAMES  = parseInt(arg('games', 1200), 10);
var ROUNDS = parseInt(arg('rounds', 3), 10);
var TARGET = 500;

function clone(o) { return JSON.parse(JSON.stringify(o)); }

/* One match: candidate (A) vs reference (B), returns points-per-hand edge for A. */
function match(candB, candP, refB, refP, games, seed) {
  var rand = C.rng(seed);
  var pts = [0, 0], hands = [0, 0], wins = [0, 0];
  for (var g = 0; g < games; g++) {
    var swap = (g & 1) === 1;
    var cfgFor = function (p) {
      var isA = (R.teamOf(p) === 0) !== swap;
      return isA ? { params: candB, playParams: candP } : { params: refB, playParams: refP };
    };
    var scores = [0, 0], bags = [0, 0], dealer = 0, hn = 0;
    while (scores[0] < TARGET && scores[1] < TARGET && hn < 80) {
      var hs = C.deal(rand), first = (dealer + 1) & 3, bids = [null, null, null, null];
      for (var k = 0; k < 4; k++) {
        var p = (first + k) & 3, team = R.teamOf(p), cfg = cfgFor(p);
        var ctx = { hand: hs[p], seat: p, order: k, bids: bids.slice(),
                    scores: { us: scores[team], them: scores[1 - team] },
                    bags: { us: bags[team], them: bags[1 - team] },
                    target: TARGET, params: cfg.params };
        bids[p] = B.wantsBlindNil(ctx) ? 'blind' : B.chooseBid(ctx).bid;
      }
      var st = E.createHand(hs, bids, bags, first);
      while (!E.handOver(st)) {
        var q = st.turn, c2 = cfgFor(q);
        var v = E.viewFor(st, q, { us: bags[R.teamOf(q)], them: bags[1 - R.teamOf(q)] });
        v.playParams = c2.playParams;
        E.playCard(st, P.greedy(v));
      }
      var res = R.scoreHand(bids, st.tracker.tricksWon, bags);
      for (var t = 0; t < 2; t++) {
        var side = (t === 0) !== swap ? 0 : 1;      /* 0 = candidate */
        pts[side] += res.score[t]; hands[side]++;
        scores[t] += res.score[t];
      }
      bags = res.bags; dealer = (dealer + 1) & 3; hn++;
    }
    if (scores[0] !== scores[1]) {
      var w = scores[0] > scores[1] ? 0 : 1;
      wins[(w === 0) !== swap ? 0 : 1]++;
    }
  }
  return { edge: pts[0] / hands[0] - pts[1] / hands[1],
           winRate: wins[0] / Math.max(1, wins[0] + wins[1]) };
}

var refB = clone(B.params), refP = clone(P.params);
var bestB = clone(refB), bestP = clone(refP);

var SWEEP = [
  ['bid', 'discount',    [0.92, 0.95, 0.99, 1.03, 1.07]],
  ['bid', 'roundThresh', [0.40, 0.45, 0.50, 0.55, 0.60, 0.65]],
  ['bid', 'nilThresh',   [0.55, 0.65, 0.75, 0.85, 0.95]],
  ['play','partnerShare',[0.15, 0.25, 0.34, 0.45, 0.60]],
  ['bid', 'seat0',       [-0.30, -0.15, 0.0]],
  ['bid', 'partnerNil',  [0.10, 0.35, 0.60, 0.90]],
  ['bid', 'spadeLen5',   [0.70, 0.85, 1.00]],
  ['bid', 'sideLen',     [0.20, 0.35, 0.50]],
  ['bid', 'roundThreshBags6', [0.30, 0.40, 0.50]]
];

console.log('tuning: ' + GAMES + ' games per candidate, ' + ROUNDS + ' rounds\n');
for (var round = 1; round <= ROUNDS; round++) {
  console.log('--- round ' + round + ' ---');
  for (var i = 0; i < SWEEP.length; i++) {
    var which = SWEEP[i][0], key = SWEEP[i][1], vals = SWEEP[i][2];
    var cur = which === 'bid' ? bestB[key] : bestP[key];
    var bestVal = cur, bestEdge = -Infinity, line = [];
    for (var v = 0; v < vals.length; v++) {
      var cb = clone(bestB), cp = clone(bestP);
      if (which === 'bid') cb[key] = vals[v]; else cp[key] = vals[v];
      var m = match(cb, cp, bestB, bestP, GAMES, 1000 + round * 97 + i * 13);
      line.push(vals[v] + ':' + m.edge.toFixed(2));
      if (m.edge > bestEdge) { bestEdge = m.edge; bestVal = vals[v]; }
    }
    if (which === 'bid') bestB[key] = bestVal; else bestP[key] = bestVal;
    console.log('  ' + key.padEnd(20) + String(cur).padStart(6) + ' -> ' +
                String(bestVal).padStart(6) + '   [' + line.join('  ') + ']');
  }
}
console.log('\nfinal bidding params:', JSON.stringify(bestB));
console.log('final play params   :', JSON.stringify(bestP));
var fin = match(bestB, bestP, refB, refP, GAMES * 2, 777);
console.log('\ntuned vs original:  edge ' + fin.edge.toFixed(2) + ' points/hand, win rate ' +
            (100 * fin.winRate).toFixed(1) + '%');
