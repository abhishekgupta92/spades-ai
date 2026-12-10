/* avatars.js — four characters that react while they play.
 *
 * Each one is a single flat blob that fills its circle: big eyes, a mouth, and
 * a shape on top to tell them apart.  No skin tones, no hair, no shirts — at
 * the size these sit on a phone, a drawn person is a smudge, while a face that
 * fills the frame still reads at a glance.  The team shows in the colour: the
 * two of us are cool, the two of them are warm.
 *
 * Pure SVG + CSS, no images, so the whole thing still works offline.
 */
(function (root) {
  'use strict';

  var CHARS = [
    { id:'you',  name:'You',  body:'#7d5ae8', dark:'#4a2fa8', tint:'#b9a4f6', top:'sprout' },
    { id:'rhea', name:'Rhea', body:'#e2614a', dark:'#9c3523', tint:'#f6b0a2', top:'ears'   },
    { id:'ivo',  name:'Ivo',  body:'#3f8fd8', dark:'#1f5b94', tint:'#a6d2f3', top:'flat'   },
    { id:'mara', name:'Mara', body:'#e3a333', dark:'#9b6a12', tint:'#f6d99a', top:'bumps'  }
  ];

  /* The head: one closed shape, drawn edge to edge, different on top for each
   * character so they are told apart by silhouette and not by colour alone. */
  var HEAD = {
    sprout: 'M32 8c14 0 24 10 24 24s-10 26-24 26S8 46 8 32 18 8 32 8z',
    ears:   'M14 14c0-5 5-7 8-4l3 3a26 26 0 0 1 14 0l3-3c3-3 8-1 8 4v5a24 24 0 0 1 6 15' +
            'c0 14-10 24-24 24S8 48 8 34a24 24 0 0 1 6-15z',
    flat:   'M11 26c0-10 9-17 21-17s21 7 21 17v6c0 14-9 26-21 26S11 46 11 32z',
    bumps:  'M32 6c5 0 8 2 10 5 4-2 9 0 10 5 3 1 5 5 4 9a24 24 0 0 1 2 9c0 14-12 24-26 24' +
            'S6 48 6 34a24 24 0 0 1 2-9c-1-4 1-8 4-9 1-5 6-7 10-5 2-3 5-5 10-5z'
  };

  /* A small thing above the head, so the four read apart in a row. */
  var CREST = {
    sprout: 'M41 9c3-6 9-7 10-3 1 3-2 5-5 6z',
    ears:   '',
    flat:   'M9 22h46a2.5 2.5 0 0 1 0 5H9a2.5 2.5 0 0 1 0-5z',
    bumps:  ''
  };

  var MOUTH = {
    idle:     'M25 45q7 5 14 0',
    thinking: 'M26 46q6 0 12 0',
    happy:    'M23 42q9 11 18 0q-9 5-18 0z',
    sad:      'M25 49q7-6 14 0',
    smug:     'M25 46q8 4 14-4',
    worried:  'M28 45a4.5 3.5 0 1 0 9 0a4.5 3.5 0 1 0-9 0z',
    win:      'M21 41q11 13 22 0q-11 6-22 0z',
    lose:     'M24 50q8-7 16 0'
  };

  /* [leftBrowRotate, rightBrowRotate, leftBrowDy, rightBrowDy, eyeScaleY] */
  var FACE = {
    idle:     [0, 0, 0, 0, 1],
    thinking: [-14, 7, -1, -3, .85],
    happy:    [-7, 7, -1, -1, .25],
    sad:      [16, -16, 2, 2, .7],
    smug:     [-4, -18, 0, -3, .5],
    worried:  [20, -20, -3, -3, 1.3],
    win:      [-12, 12, -4, -4, .2],
    lose:     [18, -18, 3, 3, .55]
  };

  var EYE_Y = 32, EYE_DX = 8.4, EYE_RX = 5.1, EYE_RY = 6;

  function el(tag, attrs) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function build(seatIndex) {
    var ch = CHARS[seatIndex % CHARS.length];
    var wrap = document.createElement('div');
    wrap.className = 'avatar m-idle';
    wrap.dataset.char = ch.id;

    var ring = document.createElement('div');
    ring.className = 'av-ring';
    wrap.appendChild(ring);

    var svg = el('svg', { viewBox: '0 0 64 64' });
    var g = el('g', { class: 'body' });

    /* The band sits behind the head, so only its ends show; the sprout sits in
     * front, or the head would swallow it. */
    if (ch.top === 'flat') g.appendChild(el('path', { d: CREST.flat, fill: ch.dark }));
    g.appendChild(el('path', { d: HEAD[ch.top], fill: ch.body }));
    if (ch.top === 'sprout') g.appendChild(el('path', { d: CREST.sprout, fill: ch.dark }));
    /* a soft highlight across the top, so the flat colour still has a form */
    g.appendChild(el('ellipse', { cx: 25, cy: 20, rx: 13, ry: 8, fill: '#fff', opacity: '.13' }));

    var eyeL = el('ellipse', { cx: 32 - EYE_DX, cy: EYE_Y, rx: EYE_RX, ry: EYE_RY,
                               fill: '#1b1424', class: 'eye' });
    var eyeR = el('ellipse', { cx: 32 + EYE_DX, cy: EYE_Y, rx: EYE_RX, ry: EYE_RY,
                               fill: '#1b1424', class: 'eye' });
    g.appendChild(eyeL); g.appendChild(eyeR);
    g.appendChild(el('circle', { cx: 32 - EYE_DX + 1.9, cy: EYE_Y - 2.1, r: 1.7, fill: '#fff', opacity: '.95' }));
    g.appendChild(el('circle', { cx: 32 + EYE_DX + 1.9, cy: EYE_Y - 2.1, r: 1.7, fill: '#fff', opacity: '.95' }));

    var browL = el('path', { d: 'M18.5 23q5-3.2 10 0', stroke: ch.dark, 'stroke-width': 2.4,
                             fill: 'none', 'stroke-linecap': 'round', class: 'brow' });
    var browR = el('path', { d: 'M35.5 23q5-3.2 10 0', stroke: ch.dark, 'stroke-width': 2.4,
                             fill: 'none', 'stroke-linecap': 'round', class: 'brow' });
    g.appendChild(browL); g.appendChild(browR);

    g.appendChild(el('ellipse', { cx: 17, cy: 41, rx: 4, ry: 2.5, fill: ch.tint, opacity: '.55' }));
    g.appendChild(el('ellipse', { cx: 47, cy: 41, rx: 4, ry: 2.5, fill: ch.tint, opacity: '.55' }));

    var mouth = el('path', { d: MOUTH.idle, stroke: ch.dark, 'stroke-width': 2.6,
                             fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
                             class: 'mouth' });
    g.appendChild(mouth);

    svg.appendChild(g);
    wrap.appendChild(svg);

    var dots = document.createElement('div');
    dots.className = 'think-dots';
    dots.innerHTML = '<i></i><i></i><i></i>';
    wrap.appendChild(dots);

    var bub = document.createElement('div');
    bub.className = 'bubble';
    wrap.appendChild(bub);

    wrap._parts = { mouth: mouth, browL: browL, browR: browR, eyeL: eyeL, eyeR: eyeR,
                    dots: dots, bubble: bub, ring: ring };
    wrap._char = ch;
    return wrap;
  }

  var MOODS = ['idle','thinking','happy','sad','smug','worried','win','lose'];

  function setMood(av, mood, holdMs) {
    if (!av || !av._parts) return;
    if (MOODS.indexOf(mood) === -1) mood = 'idle';
    var p = av._parts;
    p.mouth.setAttribute('d', MOUTH[mood] || MOUTH.idle);
    /* a filled mouth for the open ones, a stroked line for the rest */
    var filled = mood === 'happy' || mood === 'win' || mood === 'worried';
    p.mouth.setAttribute('fill', filled ? av._char.dark : 'none');
    var f = FACE[mood] || FACE.idle;
    p.browL.setAttribute('transform', 'rotate(' + f[0] + ' 23.5 23) translate(0 ' + f[2] + ')');
    p.browR.setAttribute('transform', 'rotate(' + f[1] + ' 40.5 23) translate(0 ' + f[3] + ')');
    p.eyeL.setAttribute('ry', (EYE_RY * f[4]).toFixed(2));
    p.eyeR.setAttribute('ry', (EYE_RY * f[4]).toFixed(2));
    p.dots.classList.toggle('show', mood === 'thinking');

    MOODS.forEach(function (m) { av.classList.remove('m-' + m); });
    /* restart the CSS animation */
    void av.offsetWidth;
    av.classList.add('m-' + mood);

    if (av._t) clearTimeout(av._t);
    if (holdMs) av._t = setTimeout(function () { setMood(av, 'idle'); }, holdMs);
  }

  function say(av, text, ms) {
    if (!av || !av._parts) return;
    var b = av._parts.bubble;
    b.textContent = text;
    b.classList.add('show');
    if (av._bt) clearTimeout(av._bt);
    if (ms) av._bt = setTimeout(function () { b.classList.remove('show'); }, ms);
  }
  function hush(av) { if (av && av._parts) av._parts.bubble.classList.remove('show'); }

  root.avatars = { build: build, setMood: setMood, say: say, hush: hush, CHARS: CHARS };
})(typeof globalThis !== 'undefined' ? (globalThis.SP = globalThis.SP || {}) : (this.SP = this.SP || {}));
