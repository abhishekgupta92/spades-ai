/* ui.js — the table.  Seat 0 is the human and sits South; play goes clockwise
 * on screen: South -> West -> North -> East.
 */
(function (root) {
  'use strict';
  var C = root.cards, R = root.rules, G = root.game, AV = root.avatars, P = root.play;

  var SEAT_POS = ['s', 'w', 'n', 'e'];          /* seat index -> screen position */
  var THINK_MS = 520, TRICK_MS = 820, BID_MS = 460;

  var st = null, avs = [], busy = false, pendingTrick = null;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- small helpers ---------- */
  function cardEl(card, extra) {
    var d = document.createElement('div');
    var s = C.suitOf(card);
    d.className = 'card' + (s === 1 || s === 2 ? ' red' : '') + (extra ? ' ' + extra : '');
    d.innerHTML = '<span class="r">' + C.RANK_NAMES[C.rankOf(card)] + '</span>' +
                  '<span class="s">' + C.SUIT_GLYPH[s] + '</span>';
    d.dataset.card = card;
    return d;
  }
  function backEl() {
    var d = document.createElement('div');
    d.className = 'card back';
    return d;
  }
  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, ms || 1500);
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }

  /* ---------- rendering ---------- */
  function renderTop() {
    var us = R.teamOf(G.HUMAN), them = 1 - us;
    function cell(pre, team) {
      $(pre + '-val').textContent = st.scores[team];
      var b = $(pre + '-bags'), n = st.bags[team];
      b.textContent = n + (n === 1 ? ' bag' : ' bags');
      b.className = 'bags' + (n >= 9 ? ' hot' : n >= 6 ? ' warn' : '');
    }
    cell('us', us); cell('them', them);
  }

  function renderSeats() {
    var s = (st.phase === 'play' || st.phase === 'handEnd') ? G.live(st) : null;
    for (var seat = 0; seat < 4; seat++) {
      var box = $('seat-' + seat);
      var bid = st.bids[seat];
      var pill = box.querySelector('.pill');
      if (bid === null || bid === undefined) {
        pill.textContent = '—';
      } else {
        var won = s ? s.tracker.tricksWon[seat] : 0;
        pill.textContent = G.bidText(bid) + (s ? ' · ' + won : '');
      }
      var isTurn = (st.phase === 'bid' && G.currentBidder(st) === seat) ||
                   (st.phase === 'play' && s && s.turn === seat);
      box.classList.toggle('turn', !!isTurn);
    }
  }

  function renderTrick() {
    var wrap = $('trick');
    var s = (st.phase === 'play' || st.phase === 'handEnd') ? G.live(st) : null;
    for (var seat = 0; seat < 4; seat++) {
      var slot = $('slot-' + seat);
      slot.innerHTML = '';
      slot.className = 'slot ' + SEAT_POS[seat];
    }
    if (!s) return;
    s.trick.forEach(function (t) {
      var slot = $('slot-' + t.player);
      slot.appendChild(cardEl(t.card));
      slot.classList.add('in-' + SEAT_POS[t.player]);
    });
  }

  function renderHand() {
    var wrap = $('hand');
    wrap.innerHTML = '';
    if (!st.deal) return;
    if (st.hideHand) {
      for (var i = 0; i < 13; i++) {
        var b = backEl();
        b.style.cssText = 'width:clamp(38px,10.4vw,52px);height:clamp(54px,14.6vw,73px);margin-left:-11px';
        if (!i) b.style.marginLeft = '0';
        wrap.appendChild(b);
      }
      return;
    }
    /* Once a card has been played, the live hand is the truth — including at
       the end of a hand, when it is correctly empty. */
    var dealt = st.phase === 'bid' && !(st.moves && st.moves.length);
    var s = dealt ? null : G.live(st);
    var hand = s ? s.hands[G.HUMAN].slice() : st.deal[G.HUMAN].slice();
    /* spades first, then hearts, clubs, diamonds — alternating colours reads better */
    var order = [3, 2, 0, 1];
    hand.sort(function (a, b) {
      var oa = order.indexOf(C.suitOf(a)), ob = order.indexOf(C.suitOf(b));
      return oa !== ob ? oa - ob : C.rankOf(a) - C.rankOf(b);
    });
    var legal = (s && st.phase === 'play' && s.turn === G.HUMAN && !busy) ? G.legalNow(st) : null;
    var prevSuit = -1;
    hand.forEach(function (card) {
      var e = cardEl(card);
      if (C.suitOf(card) !== prevSuit && prevSuit !== -1) e.classList.add('gap');
      prevSuit = C.suitOf(card);
      if (legal) {
        if (legal.indexOf(card) !== -1) { e.classList.add('playable'); e.onclick = onCardTap; }
        else e.classList.add('blocked');
      }
      wrap.appendChild(e);
    });
  }

  function renderHint() {
    var h = $('hint');
    if (st.phase === 'bid') { h.textContent = 'Bidding'; return; }
    if (st.phase !== 'play') { h.textContent = ''; return; }
    var s = G.live(st);
    if (busy) { h.textContent = ''; return; }
    h.textContent = s.turn === G.HUMAN ? 'Your turn' : G.SEAT_NAMES[s.turn] + ' is thinking';
  }

  function render() { renderTop(); renderSeats(); renderTrick(); renderHand(); renderHint(); }

  /* ---------- flow ---------- */
  function newHand() {
    G.startHand(st);
    st.hideHand = false;
    for (var i = 0; i < 4; i++) AV.setMood(avs[i], 'idle'), AV.hush(avs[i]);
    if (G.blindEligible(st)) {
      st.hideHand = true;
      render();
      $('blind-gap').textContent = (function () {
        var t = R.teamOf(G.HUMAN); return st.scores[1 - t] - st.scores[t];
      })();
      show('ov-blind', true);
      return;
    }
    render();
    runBidding();
  }

  function answerBlind(yes) {
    show('ov-blind', false);
    st.hideHand = false;
    st.humanBlind = !!yes;
    render();
    runBidding();
  }

  async function runBidding() {
    busy = true;
    while (G.currentBidder(st) >= 0) {
      var seat = G.currentBidder(st);
      if (seat === G.HUMAN) {
        if (st.humanBlind) {
          G.setBid(st, G.HUMAN, 'blind');
          AV.say(avs[0], 'Blind Nil', 1600);
          AV.setMood(avs[0], 'worried', 1200);
          renderSeats();
          await wait(BID_MS);
          continue;
        }
        busy = false;
        openBidSheet();
        return;
      }
      AV.setMood(avs[seat], 'thinking');
      renderSeats();
      await wait(BID_MS);
      var bid = G.aiBid(st);
      AV.say(avs[seat], G.bidText(bid), 1500);
      AV.setMood(avs[seat], bid === 'nil' || bid === 'blind' ? 'smug' : 'idle', 900);
      renderSeats();
      G.save(st);
      await wait(260);
    }
    busy = false;
    startPlay();
  }

  function openBidSheet() {
    var grid = $('bidgrid');
    grid.innerHTML = '';
    var nil = document.createElement('button');
    nil.className = 'nil'; nil.textContent = 'Nil';
    nil.onclick = function () { submitBid('nil'); };
    grid.appendChild(nil);
    for (var n = 1; n <= 13; n++) {
      (function (n) {
        var b = document.createElement('button');
        b.textContent = n;
        b.onclick = function () { submitBid(n); };
        grid.appendChild(b);
      })(n);
    }
    var bits = [];
    for (var i = 0; i < 4; i++) if (st.bids[i] !== null && st.bids[i] !== undefined)
      bits.push(G.SEAT_NAMES[i] + ' ' + G.bidText(st.bids[i]));
    $('bid-sofar').textContent = bits.length ? bits.join('   ·   ') : 'You bid first this hand.';
    show('ov-bid', true);
  }

  function submitBid(bid) {
    show('ov-bid', false);
    G.setBid(st, G.HUMAN, bid);
    AV.say(avs[0], G.bidText(bid), 1400);
    renderSeats();
    G.save(st);
    runBidding();
  }

  function startPlay() {
    st.phase = 'play';
    render();
    G.save(st);
    step();
  }

  function onCardTap(ev) {
    if (busy) return;
    var card = parseInt(ev.currentTarget.dataset.card, 10);
    var s = G.live(st);
    if (s.turn !== G.HUMAN) return;
    if (G.legalNow(st).indexOf(card) === -1) { toast('You must follow suit'); return; }
    doPlay(card);
  }

  async function doPlay(card) {
    busy = true;
    var seat = G.live(st).turn;
    var res = G.play(st, card);
    render();
    G.save(st);
    if (res.trickComplete) {
      await settleTrick(res.winner);
    } else {
      await wait(90);
      busy = false;
      step();
    }
  }

  async function settleTrick(winner) {
    var s = G.live(st);
    $('slot-' + winner).classList.add('won');
    var tag = $('trick-tag');
    tag.textContent = winner === G.HUMAN ? 'You take it' : G.SEAT_NAMES[winner] + ' takes it';
    tag.classList.add('show');

    /* reactions, from the position alone — no words */
    for (var p = 0; p < 4; p++) {
      var tookIt = p === winner;
      var nil = R.isNilBid(st.bids[p]);
      if (nil && tookIt) AV.setMood(avs[p], 'lose', 1400);
      else if (nil) AV.setMood(avs[p], 'worried', 900);
      else if (tookIt) AV.setMood(avs[p], wantedIt(p) ? 'happy' : 'worried', 1100);
      else if (R.teamOf(p) === R.teamOf(winner)) AV.setMood(avs[p], 'smug', 900);
      else AV.setMood(avs[p], wantedIt(p) ? 'sad' : 'idle', 900);
    }
    renderSeats();
    await wait(TRICK_MS);
    tag.classList.remove('show');
    renderTrick();
    if (st.phase === 'handEnd') { busy = false; return endHand(); }
    busy = false;
    step();
  }

  /* did this seat still need tricks before that one landed? */
  function wantedIt(p) {
    var s = G.live(st), pa = R.partnerOf(p);
    var bid = R.contractOf(st.bids[p]) + R.contractOf(st.bids[pa]);
    var won = s.tracker.tricksWon[p] + s.tracker.tricksWon[pa];
    return won <= bid;
  }

  async function step() {
    if (st.phase !== 'play' || busy) return;
    var s = G.live(st);
    if (s.turn === G.HUMAN) { render(); return; }
    busy = true;
    var seat = s.turn;
    AV.setMood(avs[seat], 'thinking');
    renderSeats(); renderHint();
    var t0 = Date.now();
    var pick = G.aiCard(st, 110);
    var spent = Date.now() - t0;
    await wait(Math.max(60, THINK_MS - spent));
    AV.setMood(avs[seat], 'idle');
    busy = false;
    doPlay(pick.card);
  }

  /* ---------- hand / game end ---------- */
  function endHand() {
    var row = G.finishHand(st);
    G.save(st);
    render();
    var us = R.teamOf(G.HUMAN), them = 1 - us;
    for (var p = 0; p < 4; p++) {
      var t = R.teamOf(p), d = row.detail[t];
      var good = d.madeBid !== false && !d.nil.some(function (n) { return !n.made; });
      AV.setMood(avs[p], good ? 'win' : 'lose', 2600);
    }
    var body = $('res-body');
    body.innerHTML = '';
    function line(label, val, cls) {
      var d = document.createElement('div');
      d.className = 'result-row';
      d.innerHTML = '<span>' + label + '</span><span class="v ' + (cls || '') + '">' + val + '</span>';
      body.appendChild(d);
    }
    [[us, 'Your team'], [them, 'Opponents']].forEach(function (pair) {
      var t = pair[0], d = row.detail[t];
      var a = t, b = t + 2;
      var bidTxt = G.bidText(st.bids[a]) + ' + ' + G.bidText(st.bids[b]);
      var tk = row.tricks[a] + row.tricks[b];
      line(pair[1] + ' — bid ' + bidTxt, tk + ' tricks');
      d.nil.forEach(function (n) {
        line('&nbsp;&nbsp;' + (n.blind ? 'Blind nil' : 'Nil') + ' by ' + G.SEAT_NAMES[n.seat],
             (n.made ? 'made ' : 'failed ') + (n.points > 0 ? '+' : '') + n.points,
             n.made ? 'pos' : 'neg');
      });
      if (d.madeBid === false) line('&nbsp;&nbsp;Set', '-' + (10 * (R.contractOf(st.bids[a]) + R.contractOf(st.bids[b]))), 'neg');
      if (d.bagsGained) line('&nbsp;&nbsp;Bags', '+' + d.bagsGained);
      if (d.bagPenalty) line('&nbsp;&nbsp;Ten bags', '-' + d.bagPenalty, 'neg');
      line('&nbsp;&nbsp;Hand total', (row.delta[t] > 0 ? '+' : '') + row.delta[t],
           row.delta[t] >= 0 ? 'pos' : 'neg');
    });
    $('res-score').textContent = row.after[us] + ' — ' + row.after[them];
    $('res-title').textContent = row.gameOver
      ? (row.winner === 'us' ? 'You win the game' : 'They win the game')
      : 'Hand ' + row.handNo;
    $('res-go').textContent = row.gameOver ? 'New game' : 'Next hand';
    $('res-go').onclick = row.gameOver ? function () { show('ov-res', false); newGame(st.target); }
                                       : function () { show('ov-res', false); newHand(); };
    show('ov-res', true);
  }

  /* ---------- scorecard & log ---------- */
  function openScore() {
    var us = R.teamOf(G.HUMAN), them = 1 - us;
    var t = $('sc-body');
    t.innerHTML = '';
    if (!st.history.length) {
      t.innerHTML = '<tr><td class="l" colspan="5">No hands played yet.</td></tr>';
    }
    st.history.forEach(function (row) {
      var tr = document.createElement('tr');
      if (row.detail[us].madeBid === false) tr.className = 'set';
      tr.innerHTML =
        '<td class="l">' + row.handNo + '</td>' +
        '<td>' + G.bidText(row.bids[us]) + '+' + G.bidText(row.bids[us + 2]) + '</td>' +
        '<td>' + (row.tricks[us] + row.tricks[us + 2]) + '</td>' +
        '<td>' + (row.delta[us] > 0 ? '+' : '') + row.delta[us] + '</td>' +
        '<td>' + row.after[us] + ' / ' + row.after[them] + '</td>';
      t.appendChild(tr);
    });
    show('ov-score', true);
  }

  function openLog() {
    var box = $('log-body');
    box.innerHTML = '';
    if (st.phase !== 'play' && st.phase !== 'handEnd') {
      box.innerHTML = '<div>Nothing played in this hand yet.</div>';
    } else {
      var s = G.live(st);
      s.tricks.forEach(function (tk, i) {
        var d = document.createElement('div');
        var parts = tk.cards.map(function (x) {
          return G.SEAT_NAMES[x.player] + ' ' + C.cardName(x.card);
        });
        d.innerHTML = '<b>' + (i + 1) + '.</b> ' + parts.join(' · ') +
                      ' &rarr; <b>' + G.SEAT_NAMES[tk.winner] + '</b>';
        box.appendChild(d);
      });
      if (s.trick.length) {
        var d2 = document.createElement('div');
        d2.innerHTML = '<b>' + (s.tricks.length + 1) + '.</b> ' +
          s.trick.map(function (x) { return G.SEAT_NAMES[x.player] + ' ' + C.cardName(x.card); }).join(' · ');
        box.appendChild(d2);
      }
      if (!s.tricks.length && !s.trick.length) box.innerHTML = '<div>Nothing played yet.</div>';
    }
    show('ov-log', true);
  }

  /* ---------- boot ---------- */
  function buildSeats() {
    avs = [];
    for (var seat = 0; seat < 4; seat++) {
      var box = $('seat-' + seat);
      var av = AV.build(seat);
      box.insertBefore(av, box.firstChild);
      avs.push(av);
      box.querySelector('.name').textContent = G.SEAT_NAMES[seat];
      box.classList.add(seat === G.HUMAN ? 'me' : (R.teamOf(seat) === R.teamOf(G.HUMAN) ? 'mate' : 'opp'));
    }
  }

  function newGame(target) {
    st = G.create(target);
    G.save(st);
    show('ov-start', false);
    newHand();
  }

  function resume(saved) {
    st = saved;
    show('ov-start', false);
    st.hideHand = false;
    render();
    if (st.phase === 'bid') {
      if (G.currentBidder(st) === G.HUMAN && !st.humanBlind) openBidSheet();
      else runBidding();
    } else if (st.phase === 'play') { step(); }
    else if (st.phase === 'handEnd') { endHand(); }
    else { newHand(); }
  }

  function boot() {
    buildSeats();
    $('btn-score').onclick = openScore;
    $('btn-log').onclick = openLog;
    document.querySelectorAll('[data-close]').forEach(function (b) {
      b.onclick = function () { show(b.dataset.close, false); };
    });
    /* tapping the felt behind a dismissable sheet closes it */
    ['ov-score', 'ov-log'].forEach(function (id) {
      $(id).addEventListener('click', function (e) { if (e.target === $(id)) show(id, false); });
    });
    $('sc-newgame').onclick = function () {
      if (!confirm('Abandon this game and start a new one?')) return;
      show('ov-score', false);
      G.clear();
      busy = false;
      newGame(st ? st.target : 500);
    };
    $('blind-yes').onclick = function () { answerBlind(true); };
    $('blind-no').onclick = function () { answerBlind(false); };

    var saved = G.load();
    var tgt = 500;
    document.querySelectorAll('#targetseg button').forEach(function (b) {
      b.onclick = function () {
        document.querySelectorAll('#targetseg button').forEach(function (x) { x.classList.remove('sel'); });
        b.classList.add('sel'); tgt = parseInt(b.dataset.t, 10);
      };
    });
    $('start-new').onclick = function () { newGame(tgt); };
    if (saved && saved.handNo) {
      $('start-resume').style.display = 'block';
      $('start-resume').textContent = 'Resume — hand ' + saved.handNo + ', ' +
        saved.scores[R.teamOf(G.HUMAN)] + ' to ' + saved.scores[1 - R.teamOf(G.HUMAN)];
      $('start-resume').onclick = function () { resume(saved); };
    } else {
      $('start-resume').style.display = 'none';
    }
    show('ov-start', true);
  }

  root.ui = { boot: boot, state: function () { return st; } };
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof globalThis !== 'undefined' ? (globalThis.SP = globalThis.SP || {}) : (this.SP = this.SP || {}));
