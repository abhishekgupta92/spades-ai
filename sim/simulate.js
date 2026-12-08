/* simulate.js — headless measurement.  No dependencies.
 *
 *   node sim/simulate.js --games 2000 --a expert --b random
 *   node sim/simulate.js --games 500  --a expert --b strong --samples 60
 *
 * Team A sits in seats 0 and 2, team B in seats 1 and 3, and the seats are
 * swapped every other game so neither side keeps a dealing advantage.
 */
'use strict';
var pol = require('./policies.js');
var SP = pol.SP;
var C = SP.cards, R = SP.rules, B = SP.bidding, E = SP.engine;

function arg(name, def) {
  var i = process.argv.indexOf('--' + name);
  return i === -1 ? def : process.argv[i + 1];
}

var N        = parseInt(arg('games', 1000), 10);
var AName    = arg('a', 'expert');
var BName    = arg('b', 'random');
var TARGET   = parseInt(arg('target', 500), 10);
var SAMPLES  = parseInt(arg('samples', 40), 10);
var SEED     = parseInt(arg('seed', 20261209), 10);
var QUIET    = process.argv.indexOf('--quiet') !== -1;

function makePolicy(name, rand) {
  if (name === 'random') return pol.randomPolicy(rand);
  if (name === 'naive')  return pol.naivePolicy(rand);
  if (name === 'strong') return pol.strongPolicy();
  return pol.expertPolicy({ samples: SAMPLES });
}

function blankStats() {
  return { hands: 0, set: 0, bags: 0, bagPenalties: 0, points: 0,
           nilTried: 0, nilMade: 0, blindTried: 0, blindMade: 0, wins: 0 };
}

function playGame(policies, rand, stats, swap) {
  var scores = [0, 0], bags = [0, 0], dealer = 0, handNo = 0;
  /* teamIndexOfSide[side] -> which score slot that side owns this game */
  while (scores[0] < TARGET && scores[1] < TARGET && handNo < 80) {
    var hands = C.deal(rand);
    var first = (dealer + 1) & 3;
    var bids = [null, null, null, null];

    for (var k = 0; k < 4; k++) {
      var p = (first + k) & 3;
      var team = R.teamOf(p);
      var ctx = {
        hand: hands[p], seat: p, order: k, bids: bids.slice(),
        scores: { us: scores[team], them: scores[1 - team] },
        bags:   { us: bags[team],   them: bags[1 - team] },
        target: TARGET
      };
      var pl = policies[p];
      var bid;
      if (pl.name === 'expert' || pl.name === 'strong') {
        if (B.wantsBlindNil(ctx)) bid = 'blind';
        else bid = pl.bid(ctx);
      } else {
        bid = pl.bid(ctx);
      }
      bids[p] = bid;
    }

    var st = E.createHand(hands, bids, bags, first);
    while (!E.handOver(st)) {
      var q = st.turn;
      var view = E.viewFor(st, q, { us: bags[R.teamOf(q)], them: bags[1 - R.teamOf(q)] });
      st.bagsIn = [bags[0], bags[1]];
      E.playCard(st, policies[q].play(view));
    }
    st.bagsIn = [bags[0], bags[1]];
    var res = R.scoreHand(bids, st.tracker.tricksWon, bags);

    for (var t = 0; t < 2; t++) {
      var side = swap ? 1 - t : t;                 /* which policy sat on this team */
      var sstat = stats[side];
      var d = res.detail[t];
      sstat.hands++;
      sstat.points += res.score[t];
      if (d.madeBid === false) sstat.set++;
      sstat.bags += d.bagsGained;
      sstat.bagPenalties += d.bagPenalty / 100;
      d.nil.forEach(function (n) {
        if (n.blind) { sstat.blindTried++; if (n.made) sstat.blindMade++; }
        else { sstat.nilTried++; if (n.made) sstat.nilMade++; }
      });
      scores[t] += res.score[t];
    }
    bags = res.bags;
    dealer = (dealer + 1) & 3;
    handNo++;
  }
  var winner = scores[0] === scores[1] ? -1 : (scores[0] > scores[1] ? 0 : 1);
  if (winner >= 0) stats[swap ? 1 - winner : winner].wins++;
  return { scores: scores, hands: handNo };
}

var rand = C.rng(SEED);
var stats = [blankStats(), blankStats()];     /* [0] = policy A, [1] = policy B */
var totalHands = 0, t0 = Date.now(), decisions = 0;

for (var g = 0; g < N; g++) {
  var swap = (g & 1) === 1;
  var A = makePolicy(AName, rand), Bp = makePolicy(BName, rand);
  var seats = swap ? [Bp, A, Bp, A] : [A, Bp, A, Bp];
  var r = playGame(seats, rand, stats, swap);
  totalHands += r.hands;
  decisions += r.hands * 52;
  if (!QUIET && (g + 1) % Math.max(1, Math.floor(N / 10)) === 0) {
    process.stderr.write('  ' + (g + 1) + '/' + N + ' games\n');
  }
}
var ms = Date.now() - t0;

function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : 'n/a'; }
function per(a, b) { return b ? (a / b).toFixed(2) : 'n/a'; }

var names = [AName, BName];
var decided = stats[0].wins + stats[1].wins;
console.log('');
console.log('  ' + AName + '  vs  ' + BName + '   (' + N + ' games to ' + TARGET +
            ', ' + totalHands + ' hands, seed ' + SEED + ')');
if (AName === 'expert' || BName === 'expert') console.log('  expert search budget: ' + SAMPLES + ' samples/decision');
console.log('');
console.log('  ' + 'metric'.padEnd(26) + names[0].padStart(10) + names[1].padStart(12));
console.log('  ' + '-'.repeat(48));
var rows = [
  ['game win rate',      pct(stats[0].wins, decided),            pct(stats[1].wins, decided)],
  ['points per hand',    per(stats[0].points, stats[0].hands),   per(stats[1].points, stats[1].hands)],
  ['set rate (per hand)',pct(stats[0].set, stats[0].hands),      pct(stats[1].set, stats[1].hands)],
  ['bags per hand',      per(stats[0].bags, stats[0].hands),     per(stats[1].bags, stats[1].hands)],
  ['bag penalties/game', per(stats[0].bagPenalties, N),          per(stats[1].bagPenalties, N)],
  ['nil attempts/hand',  pct(stats[0].nilTried, stats[0].hands), pct(stats[1].nilTried, stats[1].hands)],
  ['nil success rate',   pct(stats[0].nilMade, stats[0].nilTried), pct(stats[1].nilMade, stats[1].nilTried)],
  ['blind nils tried',   String(stats[0].blindTried),            String(stats[1].blindTried)]
];
rows.forEach(function (r) { console.log('  ' + r[0].padEnd(26) + r[1].padStart(10) + r[2].padStart(12)); });
console.log('');
console.log('  ' + (ms / 1000).toFixed(1) + 's total, ' + (ms / Math.max(1, decisions) * 1000).toFixed(0) +
            ' us per card decision (both sides averaged)');
console.log('');
