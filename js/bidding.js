/* bidding.js — STRATEGY.md section 1.
 *
 * evaluate(hand)  -> a float estimate of tricks, decomposed.
 * chooseBid(ctx)  -> the bid actually made, after seat, partner, bag and
 *                    board-state adjustments, including nil.
 */
(function (root) {
  'use strict';
  var C = root.cards, R = root.rules;
  var SPADES = C.SPADES;
  var A = 12, K = 11, Q = 10, J = 9, T = 8;

  /* Tunable constants.  The ratios come from STRATEGY.md section 1; the exact
   * values were fitted by sim/tune.js.  Exposed so the tuner can sweep them. */
  var params = {
    discount: 0.99,        /* 1.1.6 */
    roundThresh: 0.60,     /* 1.2.1 */
    roundThreshBags6: 0.50,/* 1.2.2 */
    roundThreshBags9: 0.30,
    seat0: 0.00,           /* 1.2.3 */
    seat1: -0.05,
    partnerStrong: -0.15,  /* 1.2.4 */
    partnerWeak: 0.15,
    partnerNil: 0.10,
    nilThresh: 0.35,       /* 1.3.4 */
    blindNil: false,       /* 1.3.5 — measured as a losing play; see STRATEGY.md */
    /* 1.2.8 — the books say bid up when an opponent goes nil, since only three
     * players are contesting thirteen tricks.  Measured at 0.20, 0.35 and 0.55
     * it costs about a third of a point a hand and does not dent their nil, so
     * it ships at zero.  See STRATEGY.md section 1. */
    oppNil: 0,
    nilBehind: 1.15,
    nilAhead: 0.60,
    spadeLen5: 0.85,       /* 1.1.2 */
    sideLen: 0.20          /* 1.1.4 */
  };

  function holds(hand, s, r) { return hand.indexOf(s * 13 + r) !== -1; }

  /* ---- 1.1 hand evaluation -------------------------------------------- */
  function evaluate(hand, pp) {
    pp = pp || params;
    var slen = C.suitLength(hand, SPADES);

    /* 1.1.1 spade honours */
    var spadeHonours = 0;
    if (holds(hand, SPADES, A)) spadeHonours += 1.00;
    if (holds(hand, SPADES, K)) spadeHonours += slen >= 2 ? 0.90 : 0.50;
    if (holds(hand, SPADES, Q)) spadeHonours += slen >= 3 ? 0.70 : 0.30;
    if (holds(hand, SPADES, J)) spadeHonours += slen >= 4 ? 0.35 : 0.10;

    /* 1.1.2 spade length */
    var spadeLength = (slen >= 4 ? 0.25 : 0) + Math.max(0, slen - 4) * pp.spadeLen5;

    /* 1.1.3 / 1.1.4 side suits */
    var sideHonours = 0, sideLength = 0, rawShort = 0;
    for (var s = 0; s < 4; s++) {
      if (s === SPADES) continue;
      var L = C.suitLength(hand, s);
      if (holds(hand, s, A)) sideHonours += 0.95;
      if (holds(hand, s, K)) sideHonours += L >= 2 ? 0.65 : 0.25;
      if (holds(hand, s, Q)) sideHonours += L >= 3 ? 0.30 : (L === 2 ? 0.10 : 0.00);
      sideLength += Math.max(0, L - 4) * pp.sideLen;
      /* 1.1.5 shortness, before the spade cap */
      if (L === 0) rawShort += 1.00;
      else if (L === 1) rawShort += 0.50;
      else if (L === 2) rawShort += 0.10;
    }

    /* 1.1.5 shortness is capped by spare spades */
    var shortScale = slen < 2 ? 0 : (slen === 2 ? 0.6 : 1.0);
    var spare = Math.max(0, slen - Math.ceil(spadeHonours));
    var ruffValue = Math.min(rawShort * shortScale, spare * 0.9);

    var sum = spadeHonours + spadeLength + sideHonours + sideLength + ruffValue;
    var raw = sum * pp.discount;                        /* 1.1.6 */

    return {
      raw: raw, spadeHonours: spadeHonours, spadeLength: spadeLength,
      sideHonours: sideHonours, sideLength: sideLength, ruffValue: ruffValue,
      spadeCount: slen
    };
  }

  /* ---- 1.3.2 nil risk -------------------------------------------------- */
  function nilRisk(hand) {
    var slen = C.suitLength(hand, SPADES);
    var risk = 0, s, L;

    if (holds(hand, SPADES, A)) return { risk: 99, veto: 'ace of spades' };   /* 1.3.1 */
    if (slen >= 5) return { risk: 99, veto: 'five or more spades' };          /* 1.3.1 */

    if (holds(hand, SPADES, K)) risk += slen <= 2 ? 0.95 : (slen === 3 ? 0.60 : 0.35);
    if (holds(hand, SPADES, Q)) risk += slen <= 2 ? 0.60 : (slen === 3 ? 0.35 : 0.15);
    if (holds(hand, SPADES, J)) risk += slen <= 2 ? 0.30 : (slen === 3 ? 0.15 : 0.05);
    risk += Math.max(0, slen - 3) * 0.15;

    for (s = 0; s < 4; s++) {
      if (s === SPADES) continue;
      L = C.suitLength(hand, s);
      if (holds(hand, s, A)) risk += L <= 2 ? 1.00 : (L === 3 ? 0.90 : 0.80);
      if (holds(hand, s, K)) risk += L <= 2 ? 0.80 : (L === 3 ? 0.50 : 0.30);
      if (holds(hand, s, Q)) risk += L <= 2 ? 0.50 : (L === 3 ? 0.25 : 0.10);
      if (holds(hand, s, J)) risk += L <= 2 ? 0.20 : (L === 3 ? 0.08 : 0.03);
      if (holds(hand, s, T)) risk += L <= 2 ? 0.08 : (L === 3 ? 0.02 : 0.00);
      /* 1.3.3 credits */
      if (L === 0) risk -= 0.35;
      if (L >= 5) {
        var cs = C.suitCards(hand, s);
        if (C.rankOf(cs[cs.length - 1]) <= 7) risk -= 0.20;   /* headed by a 9 or lower */
      }
    }
    return { risk: risk, veto: null };
  }

  /* ---- 1.2 / 1.3 the actual bid ---------------------------------------- */
  /* ctx = { hand, seat, order, bids, scores:{us,them}, bags:{us,them}, target,
   *         allowNil }   where `order` is 0..3, the position in the bidding,
   *         and `bids` is an array of length 4 (null where not yet bid).      */
  function chooseBid(ctx) {
    var hand = ctx.hand, seat = ctx.seat, order = ctx.order || 0;
    var bids = ctx.bids || [null, null, null, null];
    var scores = ctx.scores || { us: 0, them: 0 };
    var bags = ctx.bags || { us: 0, them: 0 };
    var target = ctx.target || 500;
    var partner = R.partnerOf(seat);
    var partnerBid = bids[partner];
    var oppNil = R.isNilBid(bids[(seat + 1) & 3]) || R.isNilBid(bids[(seat + 3) & 3]);
    var pp = ctx.params || params;
    var ev = evaluate(hand, pp);

    /* --- nil --- */
    var nr = nilRisk(hand);
    var nilThreshold = pp.nilThresh;                      /* 1.3.4 */
    var diff = scores.us - scores.them;
    if (diff <= -150) nilThreshold = pp.nilBehind;
    else if (diff >= 150) nilThreshold = pp.nilAhead;
    if (typeof partnerBid === 'number' && partnerBid >= 4) nilThreshold += 0.15;

    var partnerIsNil = R.isNilBid(partnerBid);
    if (ctx.allowNil !== false && !partnerIsNil && !nr.veto && nr.risk <= nilThreshold) {
      return { bid: 'nil', raw: ev.raw, risk: nr.risk, eval: ev,
               why: 'nil risk ' + nr.risk.toFixed(2) + ' <= ' + nilThreshold.toFixed(2) };
    }

    /* --- a numeric bid --- */
    var raw = ev.raw;

    /* 1.2.3 seat position */
    if (order === 0) raw += pp.seat0;
    else if (order === 1) raw += pp.seat1;

    /* 1.2.4 partner's bid */
    if (typeof partnerBid === 'number') {
      if (partnerBid >= 5) raw += pp.partnerStrong;
      else if (partnerBid <= 1) raw += pp.partnerWeak;
    } else if (partnerIsNil) {
      raw += pp.partnerNil;   /* we carry the contract and must cover */
    }

    /* 1.2.8 their nil */
    if (oppNil) raw += pp.oppNil;

    /* 1.2.1 / 1.2.2 rounding threshold */
    var thresh = pp.roundThresh;
    if (bags.us >= 9) thresh = pp.roundThreshBags9;
    else if (bags.us >= 6) thresh = pp.roundThreshBags6;

    var floorV = Math.floor(raw);
    var frac = raw - floorV;
    var bid = frac >= thresh ? floorV + 1 : floorV;

    /* 1.2.5 */
    if (bid < 1) bid = 1;
    if (bid > 13) bid = 13;

    /* 1.2.6 avoid making the board total exactly 13 */
    var known = 0, nKnown = 0;
    for (var i = 0; i < 4; i++) {
      if (bids[i] === null || bids[i] === undefined) continue;
      known += R.contractOf(bids[i]); nKnown++;
    }
    if (nKnown === 3 && known + bid === 13) {
      bid = frac >= 0.60 ? bid + 1 : bid - 1;
      if (bid < 1) bid = 1;
      if (bid > 13) bid = 13;
    }

    /* 1.2.7 board state */
    var ourContract = (typeof partnerBid === 'number' ? partnerBid : 0) + bid;
    if (scores.us + 10 * ourContract >= target && bid > 1 && bid - raw > 1.0) {
      /* we are reaching for points we do not have; pull back to a safe number */
      bid = Math.max(1, Math.round(raw));
    }
    var theirBid = 0, haveTheir = false;
    for (i = 0; i < 4; i++) {
      if (R.teamOf(i) !== R.teamOf(seat) && typeof bids[i] === 'number') { theirBid += bids[i]; haveTheir = true; }
    }
    if (haveTheir && scores.them + 10 * theirBid >= target && raw - bid > -0.5) {
      bid = Math.min(13, bid + 1);          /* we must set them: reach for a trick */
    }

    return { bid: bid, raw: raw, risk: nr.risk, eval: ev,
             why: 'estimate ' + raw.toFixed(2) + ' -> ' + bid };
  }

  /* 1.3.5 blind nil: decided before looking at the hand.
   *
   * The engine declines it.  Measured over 10,500 games, even restricted to
   * near-hopeless positions it fires on 1% of hands, succeeds 26% of the time,
   * costs 1.4 points a hand and wins no extra games — the "it is a gamble but
   * you are losing anyway" argument simply does not survive contact with the
   * simulator.  The eligibility test below is kept, and the human is still
   * offered the bid, because it is a real rule of the game and their call.
   * Set params.blindNil to re-enable it for the engine. */
  function wantsBlindNil(ctx) {
    var pp = ctx.params || params;
    if (!pp.blindNil) return false;
    var scores = ctx.scores || { us: 0, them: 0 };
    var target = ctx.target || 500;
    var bids = ctx.bids || [null, null, null, null];
    var partnerBid = bids[R.partnerOf(ctx.seat)];
    if (partnerBid === null || partnerBid === undefined) return false;  /* partner bids first */
    if (R.isNilBid(partnerBid)) return false;
    var behind = scores.them - scores.us;
    if (behind < 250) return false;
    return scores.them >= target - 50;      /* one ordinary hand from losing */
  }

  root.bidding = { evaluate: evaluate, nilRisk: nilRisk, chooseBid: chooseBid,
                   wantsBlindNil: wantsBlindNil, params: params };
})(typeof globalThis !== 'undefined' ? (globalThis.SP = globalThis.SP || {}) : (this.SP = this.SP || {}));
if (typeof module !== 'undefined') module.exports = globalThis.SP.bidding;
