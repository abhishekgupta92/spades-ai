/* search.js — STRATEGY.md section 7.
 *
 * The heuristics in play.js produce a ranked list.  When the top two are close,
 * we sample complete deals consistent with everything we have seen, play each
 * candidate out with the greedy policy, and score the result with the real
 * scoring function.  No cheating: the sampler only ever draws from cards this
 * seat has not seen.
 */
(function (root) {
  'use strict';
  var C = root.cards, R = root.rules, CT = root.counting, P = root.play, E = root.engine;

  var DEFAULTS = {
    budgetMs: 120,        /* 7.4 */
    maxSamples: 400,
    minSamples: 12,
    margin: 150,          /* 7.1 — a clear winner needs no search */
    startTrick: 3,
    topK: 4
  };

  /* 7.2 — deal the unseen cards to the other three seats, respecting voids. */
  function sampleDeal(tracker, myHand, mySeat, rand) {
    var unseen = CT.unseen(tracker, myHand);
    var others = [0, 1, 2, 3].filter(function (p) { return p !== mySeat; });
    var cap = {}, i, p;
    for (i = 0; i < others.length; i++) cap[others[i]] = tracker.cardsLeft[others[i]];

    for (var attempt = 0; attempt < 24; attempt++) {
      var relax = attempt >= 16;
      var left = {}, ok = true;
      for (i = 0; i < others.length; i++) left[others[i]] = cap[others[i]];
      var assign = {};
      var order = unseen.slice();
      C.shuffle(order, rand);
      /* most-constrained card first */
      order.sort(function (a, b) {
        return allowedCount(tracker, others, a, relax) - allowedCount(tracker, others, b, relax);
      });
      for (i = 0; i < order.length && ok; i++) {
        var card = order[i], s = C.suitOf(card), pool = [];
        for (var j = 0; j < others.length; j++) {
          p = others[j];
          if (left[p] <= 0) continue;
          if (!relax && tracker.voids[p][s]) continue;
          pool.push(p);
        }
        if (!pool.length) { ok = false; break; }
        /* weight by remaining capacity so hands come out the right size */
        var total = 0;
        for (j = 0; j < pool.length; j++) total += left[pool[j]];
        var pick = rand() * total, acc = 0, chosen = pool[0];
        for (j = 0; j < pool.length; j++) { acc += left[pool[j]]; if (pick < acc) { chosen = pool[j]; break; } }
        assign[card] = chosen;
        left[chosen]--;
      }
      if (!ok) continue;
      var hands = [[], [], [], []];
      hands[mySeat] = myHand.slice();
      for (i = 0; i < unseen.length; i++) hands[assign[unseen[i]]].push(unseen[i]);
      return hands;
    }
    return null;
  }

  function allowedCount(tracker, others, card, relax) {
    if (relax) return others.length;
    var s = C.suitOf(card), n = 0;
    for (var i = 0; i < others.length; i++) if (!tracker.voids[others[i]][s]) n++;
    return n;
  }

  /* 7.3 — play one sampled deal out greedily and score it from my side. */
  function rollout(ctx, hands, firstCard) {
    var st = {
      hands: hands.map(function (h) { return h.slice(); }),
      bids: ctx.bids,
      bagsIn: [0, 0],
      trick: ctx.trick.map(function (t) { return { player: t.player, card: t.card }; }),
      leader: ctx.trick.length ? ctx.trick[0].player : ctx.seat,
      turn: ctx.seat,
      spadesBroken: ctx.spadesBroken,
      tracker: CT.cloneTracker(ctx.tracker),
      tricks: []
    };
    var myTeam = R.teamOf(ctx.seat);
    st.bagsIn[myTeam] = ctx.bags ? ctx.bags.us : 0;
    st.bagsIn[1 - myTeam] = ctx.bags ? ctx.bags.them : 0;

    E.playCard(st, firstCard);
    E.playOut(st, function (s, p) {
      return P.greedy(E.viewFor(s, p, { us: s.bagsIn[R.teamOf(p)], them: s.bagsIn[1 - R.teamOf(p)] }));
    });
    var res = R.scoreHand(st.bids, st.tracker.tricksWon, st.bagsIn);
    /* 7.3b — scored by this hand alone, a bag is worth a point, so a rollout
     * that takes nine tricks on a bid of four looks like the best line on the
     * table.  The hundred it will cost arrives several hands later, which the
     * rollout never sees.  Charging a flat tax per bag puts that cost where
     * the decision is, and makes giving the surplus away the better line. */
    var tax = (ctx.playParams || P.params).bagTax || 0;
    var mine = res.score[myTeam], theirs = res.score[1 - myTeam];
    if (tax) {
      mine -= tax * (res.detail[myTeam].bagsGained || 0);
      theirs -= tax * (res.detail[1 - myTeam].bagsGained || 0);
    }
    return mine - theirs;
  }

  /* Sample count grows as the hand shortens — rollouts get cheaper (7.4). */
  function sampleBudget(trickNo, opts) {
    var n = 24 + trickNo * 34;
    return Math.max(opts.minSamples, Math.min(opts.maxSamples, n));
  }

  function choose(ctx, opts) {
    opts = Object.assign({}, DEFAULTS, opts || {});
    var ranked = P.rankMoves(ctx);
    if (ranked.length === 1) return { card: ranked[0].card, why: ranked[0].why, searched: 0 };

    var clear = (ranked[0].score - ranked[1].score) >= opts.margin;
    if (clear || ctx.tracker.trickNo < opts.startTrick || opts.budgetMs <= 0) {
      return { card: ranked[0].card, why: ranked[0].why, searched: 0 };
    }

    var cands = ranked.slice(0, Math.min(opts.topK, ranked.length));
    var totals = new Array(cands.length).fill(0);
    var seed = (ctx.seat * 7919 + ctx.tracker.trickNo * 104729 + ctx.hand.length * 31 +
                ctx.trick.length * 17 + (ctx.hand[0] || 0)) >>> 0;       /* 7.5 */
    var rand = C.rng(seed || 1);
    var want = sampleBudget(ctx.tracker.trickNo, opts);
    var t0 = Date.now(), n = 0;

    for (var s = 0; s < want; s++) {
      if (n >= opts.minSamples && (Date.now() - t0) > opts.budgetMs) break;
      var hands = sampleDeal(ctx.tracker, ctx.hand, ctx.seat, rand);
      if (!hands) continue;
      for (var k = 0; k < cands.length; k++) totals[k] += rollout(ctx, hands, cands[k].card);
      n++;
    }
    if (!n) return { card: ranked[0].card, why: ranked[0].why, searched: 0 };

    var best = 0;
    for (var i = 1; i < cands.length; i++) if (totals[i] > totals[best]) best = i;
    return {
      card: cands[best].card,
      why: cands[best].why,
      searched: n,
      ev: totals[best] / n
    };
  }

  root.search = { choose: choose, sampleDeal: sampleDeal, rollout: rollout, DEFAULTS: DEFAULTS };
})(typeof globalThis !== 'undefined' ? (globalThis.SP = globalThis.SP || {}) : (this.SP = this.SP || {}));
if (typeof module !== 'undefined') module.exports = globalThis.SP.search;
