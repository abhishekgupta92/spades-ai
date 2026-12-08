/* policies.js — the four players the simulator can seat.
 *
 * expert : full STRATEGY.md heuristics + sampled search (section 7)
 * strong : the same heuristics with the search turned off — measures what the
 *          search layer is actually worth
 * naive  : a plausible beginner: bids its aces, grabs tricks when it can
 * random : naive bid, uniformly random legal card — the floor
 */
'use strict';
var path = require('path');
var base = path.join(__dirname, '..', 'js');
['cards', 'rules', 'counting', 'bidding', 'play', 'engine', 'search']
  .forEach(function (m) { require(path.join(base, m + '.js')); });
var SP = globalThis.SP;
var C = SP.cards, R = SP.rules, B = SP.bidding, P = SP.play, S = SP.search;

function naiveBid(hand) {
  var n = 0;
  for (var s = 0; s < 4; s++) {
    if (hand.indexOf(s * 13 + 12) !== -1) n++;                    /* an ace */
    if (s === C.SPADES) n += Math.max(0, C.suitLength(hand, s) - 3);
    else if (hand.indexOf(s * 13 + 11) !== -1 && C.suitLength(hand, s) >= 2) n++;  /* guarded king */
  }
  return Math.max(1, Math.min(13, n));
}

function randomPolicy(rand) {
  return {
    name: 'random',
    bid: function (ctx) { return naiveBid(ctx.hand); },
    play: function (ctx) {
      var legal = R.legalMoves(ctx.hand, ctx.trick, ctx.spadesBroken);
      return legal[(rand() * legal.length) | 0];
    }
  };
}

function naivePolicy(rand) {
  return {
    name: 'naive',
    bid: function (ctx) { return naiveBid(ctx.hand); },
    play: function (ctx) {
      var legal = R.legalMoves(ctx.hand, ctx.trick, ctx.spadesBroken);
      var i, best = null;
      /* if it can win the trick, it does, with its highest card */
      for (i = 0; i < legal.length; i++) {
        if (R.beats(legal[i], ctx.trick)) {
          if (best === null || C.rankOf(legal[i]) > C.rankOf(best)) best = legal[i];
        }
      }
      if (best !== null && ctx.trick.length > 0) return best;
      /* leading: its highest card.  otherwise its lowest. */
      var pick = legal[0];
      for (i = 1; i < legal.length; i++) {
        if (ctx.trick.length === 0) { if (C.rankOf(legal[i]) > C.rankOf(pick)) pick = legal[i]; }
        else if (C.rankOf(legal[i]) < C.rankOf(pick)) pick = legal[i];
      }
      return pick;
    }
  };
}

function strongPolicy(cfg) {
  cfg = cfg || {};
  return {
    name: 'strong',
    params: cfg.params, playParams: cfg.playParams,
    bid: function (ctx) { ctx.params = cfg.params; return B.chooseBid(ctx).bid; },
    play: function (ctx) { ctx.playParams = cfg.playParams; return P.greedy(ctx); }
  };
}

function expertPolicy(opts) {
  opts = opts || {};
  return {
    name: 'expert',
    params: opts.params, playParams: opts.playParams,
    bid: function (ctx) { ctx.params = opts.params; return B.chooseBid(ctx).bid; },
    play: function (ctx) {
      ctx.playParams = opts.playParams;
      return S.choose(ctx, {
        budgetMs: opts.budgetMs === undefined ? 1e9 : opts.budgetMs,
        maxSamples: opts.samples === undefined ? 40 : opts.samples,
        minSamples: Math.min(8, opts.samples === undefined ? 40 : opts.samples),
        startTrick: opts.startTrick === undefined ? 3 : opts.startTrick,
        margin: opts.margin === undefined ? 150 : opts.margin,
        topK: opts.topK === undefined ? 4 : opts.topK
      }).card;
    }
  };
}

module.exports = { naiveBid: naiveBid, randomPolicy: randomPolicy, naivePolicy: naivePolicy,
                   strongPolicy: strongPolicy, expertPolicy: expertPolicy, SP: SP };
