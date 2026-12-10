/* ui.js — the table.  Seat 0 is the human and sits South; play goes clockwise
 * on screen: South -> West -> North -> East.
 */
(function (root) {
  'use strict';
  var C = root.cards, R = root.rules, G = root.game, AV = root.avatars, P = root.play;

  var SEAT_POS = ['s', 'w', 'n', 'e'];          /* seat index -> screen position */
  /* Pacing.  A card has to land, be seen, and be understood before the next
   * one moves, so every step is gated on its own wait rather than on how long
   * the engine happened to take. */
  var THINK_MS = 560,    /* an AI seat pauses before its card appears   */
      CARD_MS  = 220,    /* gap between cards inside a trick            */
      TRICK_MS = 1400,   /* the completed trick is held, four cards up  */
      GHOST_MS = 240,    /* it then dims rather than vanishing          */
      BID_MS   = 600;

  var st = null, avs = [], busy = false;
  var trickDim = false;      /* is the trick on the table a finished one? */
  var lastMoveCount = -1;    /* so only a genuinely new card animates in  */
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- small helpers ---------- */

  /* The pips are drawn, not typed.  ♠ and ♣ are near-identical blobs in most
   * system fonts at the size a fanned card leaves showing, and which font you
   * get depends on the device.  Three circles against one solid leaf cannot be
   * confused, and an SVG stays sharp however large the card gets.  The suits
   * also take four colours rather than two: with hearts red, clubs green,
   * diamonds blue and spades black, the fan separates by colour alone. */
  var PIP = [
    /* clubs */
    '<svg class="pip" viewBox="0 0 100 100" aria-hidden="true">' +
      '<circle cx="50" cy="26" r="20"/><circle cx="24" cy="62" r="20"/><circle cx="76" cy="62" r="20"/>' +
      '<path d="M44 56h12l8 42H36z"/></svg>',
    /* diamonds */
    '<svg class="pip" viewBox="0 0 100 100" aria-hidden="true">' +
      '<path d="M50 2 92 50 50 98 8 50z"/></svg>',
    /* hearts */
    '<svg class="pip" viewBox="0 0 100 100" aria-hidden="true">' +
      '<path d="M50 96C6 64 4 38 20 22c14-14 30-2 30 10 0-12 16-24 30-10 16 16 14 42-30 74z"/></svg>',
    /* spades */
    '<svg class="pip" viewBox="0 0 100 100" aria-hidden="true">' +
      '<path d="M50 2C50 2 8 38 8 62c0 14 11 23 23 23 8 0 15-4 19-10 4 6 11 10 19 10 12 0 23-9 23-23C92 38 50 2 50 2z"/>' +
      '<path d="M42 72h16l9 26H33z"/></svg>'
  ];
  var SUIT_CLASS = ['clubs', 'diams', 'hearts', 'spades'];

  function cardEl(card, extra) {
    var d = document.createElement('div');
    var s = C.suitOf(card);
    d.className = 'card ' + SUIT_CLASS[s] + (extra ? ' ' + extra : '');
    d.innerHTML = '<span class="r">' + C.RANK_NAMES[C.rankOf(card)] + '</span>' + PIP[s];
    d.dataset.card = card;
    d.setAttribute('aria-label', C.RANK_NAMES[C.rankOf(card)] + ' of ' + C.SUIT_NAMES[s]);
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
    var s = (st.phase === 'play' || st.phase === 'handEnd') ? G.live(st) : null;
    for (var seat = 0; seat < 4; seat++) {
      var slot = $('slot-' + seat);
      slot.innerHTML = '';
      slot.className = 'slot ' + SEAT_POS[seat];
    }
    if (!s) return;

    /* The engine clears state.trick the moment the fourth card lands, so the
     * trick that is on the table between tricks is the last COMPLETED one.
     * Draw that instead of nothing: all four cards stay up, the winner ringed,
     * and they only dim once the next card is on its way. */
    var cards = s.trick, winner = -1, finished = false;
    if (!cards.length && s.tricks.length) {
      var prev = s.tricks[s.tricks.length - 1];
      cards = prev.cards; winner = prev.winner; finished = true;
    }
    var fresh = st.moves.length !== lastMoveCount;
    lastMoveCount = st.moves.length;

    cards.forEach(function (t, i) {
      var slot = $('slot-' + t.player);
      slot.appendChild(cardEl(t.card));
      if (finished) { if (trickDim) slot.classList.add('ghost'); }
      else if (fresh && i === cards.length - 1) slot.classList.add('in-' + SEAT_POS[t.player]);
      if (t.player === winner) slot.classList.add('won');
    });
  }

  function renderHand() {
    var wrap = $('hand');
    wrap.innerHTML = '';
    if (!st.deal) return;
    if (st.hideHand) {
      /* the same fan, face down — sized by the stylesheet, not by hand */
      for (var i = 0; i < 13; i++) wrap.appendChild(backEl());
      return;
    }
    /* Once a card has been played, the live hand is the truth — including at
       the end of a hand, when it is correctly empty. */
    var dealt = st.phase === 'bid' && !(st.moves && st.moves.length);
    var s = dealt ? null : G.live(st);
    var hand = s ? s.hands[G.HUMAN].slice() : st.deal[G.HUMAN].slice();
    /* hearts, clubs, diamonds, spades — the colours alternate, and the trump
       suit sits on the right where the thumb finds it last. */
    var order = [2, 0, 1, 3];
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
        if (legal.indexOf(card) !== -1) e.classList.add('playable');
        else e.classList.add('blocked');
        e.onclick = onCardTap;   /* a blocked card answers back; see onCardTap */
      }
      wrap.appendChild(e);
    });
  }

  function renderHint() {
    var h = $('hint');
    if (st.phase === 'bid') { h.textContent = st.hideHand ? '' : 'Bidding'; return; }
    if (st.phase !== 'play') { h.textContent = ''; return; }
    var s = G.live(st);
    /* Say who we are waiting for.  This used to blank itself whenever the table
       was busy, which is exactly when it was needed — nothing is moving and the
       only question is whose turn it is. */
    if (s.turn === G.HUMAN) { h.textContent = busy ? '' : 'Your turn'; return; }
    h.textContent = G.SEAT_NAMES[s.turn] + ' is thinking';
  }

  function render() { renderTop(); renderSeats(); renderTrick(); renderHand(); renderHint(); }

  /* ---------- flow ---------- */
  function newHand() {
    G.startHand(st);
    /* Blind nil is on offer only when far enough behind.  Keeping the fan face
       down until the bid is the whole mechanism — the choice itself lives in
       the bid sheet, so there is nothing to explain and nothing to dismiss. */
    st.hideHand = G.blindEligible(st);
    trickDim = false;
    lastMoveCount = -1;
    for (var i = 0; i < 4; i++) AV.setMood(avs[i], 'idle'), AV.hush(avs[i]);
    render();
    runBidding();
  }

  async function runBidding() {
    busy = true;
    while (G.currentBidder(st) >= 0) {
      var seat = G.currentBidder(st);
      if (seat === G.HUMAN) {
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
      await wait(320);
    }
    busy = false;
    startPlay();
  }

  /* Every seat, in the order it bids, with what it said.  A nil is marked, the
     seats still to speak are dim, and the running total is there because the
     gap between it and thirteen is what decides whether a number is safe. */
  function renderBidStrip() {
    var box = $('bid-seats');
    box.innerHTML = '';
    var first = G.firstLeader(st), total = 0, said = 0, i;
    for (i = 0; i < 4; i++) {
      var seat = (first + i) & 3;
      var bid = st.bids[seat];
      var has = bid !== null && bid !== undefined;
      var cell = document.createElement('div');
      cell.className = 's ' + ((seat & 1) === 0 ? 'us' : 'them') +
                       (has ? '' : ' todo') +
                       (seat === G.HUMAN ? ' me' : '') +
                       (has && R.isNilBid(bid) ? ' nil' : '');
      cell.innerHTML = '<span class="n">' + G.SEAT_NAMES[seat] + '</span>' +
                       '<span class="v">' + (has ? G.bidText(bid) : '\u2014') + '</span>';
      box.appendChild(cell);
      if (has) { said++; total += (typeof bid === 'number' ? bid : 0); }
    }
    var msg;
    if (!said) msg = 'You bid first this hand.';
    else {
      msg = 'Bid so far: ' + total + ' of 13';
      var left = 4 - said;
      if (left) msg += '   \u00b7   ' + left + (left === 1 ? ' seat' : ' seats') + ' to come';
    }
    $('bid-sofar').textContent = msg;
  }

  /* The sheet sits above the fan, so it has to know how tall the fan is. */
  function measureHand() {
    var wrap = document.querySelector('.handwrap');
    document.documentElement.style.setProperty(
      '--hand-h', (wrap ? wrap.offsetHeight : 126) + 'px');
  }
  function openBidOverlay() { measureHand(); show('ov-bid', true); }
  /* Turn the phone over mid-bid and the fan is a different height. */
  window.addEventListener('resize', function () {
    if (!$('ov-bid').classList.contains('hidden')) measureHand();
  });

  /* Two buttons, no paragraph: look at your cards, or bid without looking. */
  function openBlindChoice() {
    var grid = $('bidgrid');
    grid.className = 'bidgrid two';
    grid.innerHTML = '';
    var look = document.createElement('button');
    look.className = 'sel';
    look.textContent = 'See my cards';
    look.onclick = function () {
      st.hideHand = false;
      render();
      openBidSheet();
    };
    var blind = document.createElement('button');
    blind.textContent = 'Blind Nil';
    blind.onclick = function () { submitBid('blind'); };
    grid.appendChild(look); grid.appendChild(blind);
    renderBidStrip();
    openBidOverlay();
  }

  function openBidSheet() {
    if (st.hideHand) return openBlindChoice();
    var grid = $('bidgrid');
    grid.className = 'bidgrid';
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
    renderBidStrip();
    openBidOverlay();
  }

  function submitBid(bid) {
    show('ov-bid', false);
    st.hideHand = false;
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

  /* Why this card cannot be played, in the words of the rule that stops it. */
  function whyNot(s, card) {
    if (s.trick.length) {
      var led = C.suitOf(s.trick[0].card);
      return 'Follow ' + C.SUIT_NAMES[led];
    }
    return 'Spades are not broken yet';
  }

  function onCardTap(ev) {
    if (busy) return;
    var card = parseInt(ev.currentTarget.dataset.card, 10);
    var s = G.live(st);
    if (s.turn !== G.HUMAN) return;
    if (G.legalNow(st).indexOf(card) === -1) {
      /* Greying the card out says it is unplayable but never says why, and a
         tap that does nothing at all reads as a broken screen. */
      toast(whyNot(s, card));
      ev.currentTarget.classList.add('nope');
      var el = ev.currentTarget;
      setTimeout(function () { el.classList.remove('nope'); }, 420);
      return;
    }
    doPlay(card);
  }

  async function doPlay(card) {
    busy = true;
    var res = G.play(st, card);
    trickDim = false;      /* a card is landing, so nothing on the table is stale */
    render();
    G.save(st);
    if (res.trickComplete) {
      await settleTrick(res.winner);
    } else {
      await wait(CARD_MS);
      busy = false;
      step();
    }
  }

  async function settleTrick(winner) {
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
    /* The trick does not disappear — it dims and stays where it fell, so you
       can still read it while the next lead is being chosen. */
    trickDim = true;
    renderTrick();
    await wait(GHOST_MS);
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
    var row_ = G.finishHand(st);
    G.save(st);
    render();
    showResult(row_);
  }

  /* Draw a hand's result.  Separate from endHand so a finished game can be
     re-shown on resume without scoring the hand a second time. */
  function showResult(row_) {
    /* The scorecard and the log sit later in the document, so either one left
       open would paint over the result.  A finished hand takes the screen. */
    show('ov-score', false); show('ov-log', false);
    var us = R.teamOf(G.HUMAN), them = 1 - us;
    for (var p = 0; p < 4; p++) {
      var t = R.teamOf(p), d = row_.detail[t];
      var good = d.madeBid !== false && !d.nil.some(function (n) { return !n.made; });
      AV.setMood(avs[p], good ? 'win' : 'lose', 2600);
    }
    var usName = G.SEAT_NAMES[us] + ' & ' + G.SEAT_NAMES[us + 2];
    var themName = G.SEAT_NAMES[them] + ' & ' + G.SEAT_NAMES[them + 2];
    var body = $('res-body');
    var notes = $('res-notes');
    body.innerHTML = ''; notes.innerHTML = '';

    function contract(t) { return R.contractOf(st.bids[t]) + R.contractOf(st.bids[t + 2]); }
    function sign(n) { return (n > 0 ? '+' : '') + n; }
    function row(label, a, b, cls) {
      var tr = document.createElement('tr');
      if (cls) tr.className = cls;
      tr.innerHTML = '<td class="l">' + label + '</td><td>' + a + '</td><td>' + b + '</td>';
      body.appendChild(tr);
    }
    row('', '<span class="tm us">' + usName + '</span>',
            '<span class="tm them">' + themName + '</span>', 'head');
    row('Bid', contract(us), contract(them));
    row('Took', row_.tricks[us] + row_.tricks[us + 2], row_.tricks[them] + row_.tricks[them + 2]);
    row('Points',
        '<b class="' + (row_.delta[us] >= 0 ? 'pos' : 'neg') + '">' + sign(row_.delta[us]) + '</b>',
        '<b class="' + (row_.delta[them] >= 0 ? 'pos' : 'neg') + '">' + sign(row_.delta[them]) + '</b>',
        'tot');

    /* Anything out of the ordinary gets one line; a plain made bid gets none. */
    function note(txt, cls) {
      var d = document.createElement('div');
      d.className = 'note ' + (cls || '');
      d.innerHTML = txt;
      notes.appendChild(d);
    }
    [[us, usName], [them, themName]].forEach(function (pair) {
      var t = pair[0], d = row_.detail[t];
      d.nil.forEach(function (n) {
        note(G.SEAT_NAMES[n.seat] + ' ' + (n.blind ? 'blind nil' : 'nil') + ' ' +
             (n.made ? 'made' : 'failed') + ' <b>' + sign(n.points) + '</b>',
             n.made ? 'pos' : 'neg');
      });
      if (d.madeBid === false) note(pair[1] + ' set <b>-' + (10 * contract(t)) + '</b>', 'neg');
      if (d.bagPenalty) note(pair[1] + ' hit ten bags <b>-' + d.bagPenalty + '</b>', 'neg');
    });

    $('res-score').textContent = row_.after[us] + ' \u2014 ' + row_.after[them];
    $('res-title').textContent = row_.gameOver
      ? (row_.winner === 'us' ? 'You win the game' : 'They win the game')
      : 'Hand ' + row_.handNo;
    $('res-go').textContent = row_.gameOver ? 'New game' : 'Next hand';
    $('res-go').onclick = row_.gameOver ? function () { show('ov-res', false); newGame(st.target); }
                                       : function () { show('ov-res', false); newHand(); };
    show('ov-res', true);
  }

  /* ---------- scorecard & log ---------- */
  function openScore() {
    var us = R.teamOf(G.HUMAN), them = 1 - us;
    $('sc-us').textContent = G.SEAT_NAMES[us] + ' & ' + G.SEAT_NAMES[us + 2];
    $('sc-them').textContent = G.SEAT_NAMES[them] + ' & ' + G.SEAT_NAMES[them + 2];
    var t = $('sc-body');
    t.innerHTML = '';
    if (!st.history.length) {
      t.innerHTML = '<tr><td class="l" colspan="3">No hands played yet.</td></tr>';
    }
    /* Two running totals and the swing that produced them.  Bids and tricks
       live on the hand sheet, where they still mean something. */
    function cell(row, team) {
      var d = row.delta[team];
      /* a hand that went backwards should be findable at a glance */
      return '<td>' + row.after[team] +
             ' <span class="d' + (d < 0 ? ' bad' : '') + '">' +
             (d > 0 ? '+' : '') + d + '</span></td>';
    }
    st.history.forEach(function (row) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td class="l">' + row.handNo + '</td>' + cell(row, us) + cell(row, them);
      t.appendChild(tr);
    });
    renderRecords();
    show('ov-score', true);
  }

  /* ---------- finished-game records ---------- */
  function recordsJson() { return JSON.stringify(G.readLog()); }

  /* dated, so a second download does not collide with the first */
  function recordsName() {
    return 'spades-games-' + new Date().toISOString().slice(0, 10) + '.json';
  }

  function renderRecords() {
    var n = G.readLog().length, on = !!G.syncUrl();
    /* if the games are going nowhere, say so here rather than let the count
       imply they are being sent somewhere */
    $('rec-count').textContent = n
      ? n + (n === 1 ? ' game kept' : ' games kept') + (on ? '' : ' \u00b7 not syncing')
      : 'No games kept yet';
    $('rec-synctoggle').textContent = on ? 'Sync on' : 'Sync\u2026';
    $('rec-synctoggle').style.color = on ? 'var(--us)' : '';
  }

  function download(name, text) {
    try {
      var b = new Blob([text], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
      return true;
    } catch (e) { return false; }
  }

  function wireRecords() {
    $('rec-copy').onclick = function () {
      var n = G.readLog().length;
      if (!n) { toast('Nothing recorded yet'); return; }
      var txt = recordsJson();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(
          function () { toast(n + ' games copied'); },
          function () { toast(download(recordsName(), txt) ? 'Downloaded instead' : 'Could not copy'); });
      } else {
        toast(download(recordsName(), txt) ? 'Downloaded instead' : 'Could not copy');
      }
    };
    $('rec-save').onclick = function () {
      if (!G.readLog().length) { toast('Nothing recorded yet'); return; }
      toast(download(recordsName(), recordsJson()) ? 'Saved' : 'Could not save');
    };
    $('rec-synctoggle').onclick = function () {
      var row = $('rec-syncrow');
      var opening = row.classList.contains('hidden');
      row.classList.toggle('hidden', !opening);
      if (opening) { $('rec-syncurl').value = G.syncUrl(); $('rec-syncurl').focus(); }
    };
    $('rec-syncsave').onclick = function () {
      var v = $('rec-syncurl').value.trim();
      if (v && v.indexOf('https://') !== 0) { toast('Needs to start with https://'); return; }
      G.syncUrl(v);
      $('rec-syncrow').classList.add('hidden');
      renderRecords();
      toast(v ? 'Finished games will be sent there' : 'Sync off');
    };
  }

  /* The log is text, so it gets the glyph rather than the drawn pip — but in
     the same four colours, so a club still cannot be read as a spade. */
  function cardText(card) {
    var s = C.suitOf(card);
    return C.RANK_NAMES[C.rankOf(card)] +
           '<span class="su ' + SUIT_CLASS[s] + '">' + C.SUIT_GLYPH[s] + '</span>';
  }

  function trickLine(tk, i) {
    var d = document.createElement('div');
    var parts = tk.cards.map(function (x) {
      return G.SEAT_NAMES[x.player] + ' ' + cardText(x.card);
    });
    d.innerHTML = '<b>' + (i + 1) + '.</b> ' + parts.join(' \u00b7 ') +
                  ' &rarr; <b>' + G.SEAT_NAMES[tk.winner] + '</b>';
    return d;
  }

  function openLog() {
    var box = $('log-body');
    box.innerHTML = '';
    var playing = (st.phase === 'play' || st.phase === 'handEnd') &&
                  (st.moves && st.moves.length);
    if (!playing) {
      /* Between hands, show the one that just finished rather than nothing. */
      var past = st.history.length ? st.history[st.history.length - 1] : null;
      $('log-title').textContent = past ? 'Hand ' + past.handNo : 'This hand';
      if (!past || !past.plays || !past.plays.length) {
        box.innerHTML = '<div>Nothing played yet.</div>';
      } else {
        past.plays.forEach(function (tk, i) { box.appendChild(trickLine(tk, i)); });
      }
    } else {
      $('log-title').textContent = 'Hand ' + st.handNo;
      var s = G.live(st);
      s.tricks.forEach(function (tk, i) {
        box.appendChild(trickLine(tk, i));
      });
      if (s.trick.length) {
        var d2 = document.createElement('div');
        d2.innerHTML = '<b>' + (s.tricks.length + 1) + '.</b> ' +
          s.trick.map(function (x) { return G.SEAT_NAMES[x.player] + ' ' + cardText(x.card); }).join(' · ');
        box.appendChild(d2);
      }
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
    trickDim = false;
    lastMoveCount = -1;
    if (st.hideHand === undefined) st.hideHand = false;
    render();
    if (st.phase === 'bid') {
      if (G.currentBidder(st) === G.HUMAN) openBidSheet();
      else runBidding();
    } else if (st.phase === 'play') { step(); }
    else if (st.phase === 'handEnd') { endHand(); }
    else if (st.phase === 'gameOver') {
      /* The game is already over and already scored: show how it ended. */
      for (var p = 0; p < 4; p++) AV.setMood(avs[p], 'idle');
      showResult(st.history[st.history.length - 1]);
    } else { newHand(); }
  }

  function boot() {
    buildSeats();
    $('btn-score').onclick = openScore;
    $('btn-log').onclick = openLog;
    wireRecords();
    document.querySelectorAll('[data-close]').forEach(function (b) {
      b.onclick = function () { show(b.dataset.close, false); };
    });
    /* tapping the felt behind a dismissable sheet closes it */
    ['ov-score', 'ov-log'].forEach(function (id) {
      $(id).addEventListener('click', function (e) { if (e.target === $(id)) show(id, false); });
    });
    /* Two taps rather than a browser confirm(), which cannot be styled and in
       a standalone window announces the site like an error. */
    var abandon = $('sc-newgame'), abandonLabel = abandon.textContent, armed = 0;
    abandon.onclick = function () {
      if (!armed) {
        armed = setTimeout(function () { armed = 0; abandon.textContent = abandonLabel; }, 3000);
        abandon.textContent = 'Tap again to abandon';
        return;
      }
      clearTimeout(armed); armed = 0; abandon.textContent = abandonLabel;
      show('ov-score', false);
      /* file it before it is thrown away — half a game is still worth reviewing */
      var filed = G.abandonGame(st);
      G.clear();
      busy = false;
      newGame(st ? st.target : 500);
      if (filed) toast('Part-played game kept for review');
    };
    var saved = G.load();
    var tgt = 500;
    document.querySelectorAll('#targetseg button').forEach(function (b) {
      b.onclick = function () {
        document.querySelectorAll('#targetseg button').forEach(function (x) { x.classList.remove('sel'); });
        b.classList.add('sel'); tgt = parseInt(b.dataset.t, 10);
      };
    });
    $('start-new').onclick = function () {
      /* starting over from the menu discards the saved game just as abandoning
         does, so it is filed the same way */
      G.abandonGame(st || saved);   /* st once a game has been resumed */
      newGame(tgt);
    };
    if (saved && saved.handNo) {
      $('start-resume').style.display = 'block';
      $('start-resume').textContent = saved.phase === 'gameOver'
        ? 'See how the last game ended'
        : 'Resume \u2014 hand ' + saved.handNo + ', ' +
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
