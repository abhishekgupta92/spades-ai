/* avatars.js — four small characters that react while they play.
 * Pure SVG + CSS, no images, so the whole thing still works offline.
 */
(function (root) {
  'use strict';

  var CHARS = [
    { id:'you',  name:'You',   skin:'#e8b88c', hair:'#2e2420', shirt:'#2f7f66', style:'bob'  },
    { id:'rhea', name:'Rhea',  skin:'#c98a5e', hair:'#1b1512', shirt:'#9c4a3c', style:'bun'  },
    { id:'ivo',  name:'Ivo',   skin:'#f0cba6', hair:'#6b4a2a', shirt:'#2f6b8f', style:'cap'  },
    { id:'mara', name:'Mara',  skin:'#8d5a3b', hair:'#15110f', shirt:'#7a4e93', style:'afro' }
  ];

  var HAIR = {
    bob:  'M11 34c0-13 9-21 21-21s21 8 21 21c0 4-2 6-2 6s-1-9-5-12c-3 6-22 9-30 4-1 3-2 8-2 8s-3-2-3-6z',
    bun:  'M12 34c0-12 9-20 20-20s20 8 20 20c0 3-1 5-1 5s-2-10-6-12c-5 4-20 6-27 2-3 3-5 10-5 10s-1-2-1-5z' +
          'M32 6a6 6 0 1 1 0 12 6 6 0 0 1 0-12z',
    cap:  'M10 32c0-13 10-21 22-21s22 8 22 21H10z M8 32h48a2 2 0 0 1 0 4H8a2 2 0 0 1 0-4z',
    afro: 'M32 8c14 0 24 9 24 20 0 5-3 8-3 8s-2-11-7-14c-7 6-21 7-28 2-3 3-5 12-5 12s-5-3-5-8C8 17 18 8 32 8z'
  };

  var MOUTH = {
    idle:     'M26 45q6 4 12 0',
    thinking: 'M27 46q5 0 10 0',
    happy:    'M24 43q8 9 16 0q-8 4-16 0z',
    sad:      'M26 48q6-5 12 0',
    smug:     'M26 46q7 3 12-3',
    worried:  'M28 45a4 3 0 1 0 8 0a4 3 0 1 0-8 0z',
    win:      'M23 42q9 11 18 0q-9 5-18 0z',
    lose:     'M25 49q7-6 14 0'
  };

  /* [leftBrowRotate, rightBrowRotate, leftBrowDy, rightBrowDy, eyeScaleY] */
  var FACE = {
    idle:     [0, 0, 0, 0, 1],
    thinking: [-12, 6, -1, -3, .85],
    happy:    [-6, 6, -1, -1, .25],
    sad:      [14, -14, 2, 2, .7],
    smug:     [-4, -16, 0, -3, .55],
    worried:  [18, -18, -3, -3, 1.25],
    win:      [-10, 10, -3, -3, .2],
    lose:     [16, -16, 3, 3, .6]
  };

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

    g.appendChild(el('path', { d: 'M8 64c2-11 11-16 24-16s22 5 24 16z', fill: ch.shirt }));
    g.appendChild(el('path', { d: 'M27 44h10v8a5 5 0 0 1-10 0z', fill: ch.skin, opacity: '.92' }));
    g.appendChild(el('ellipse', { cx: 32, cy: 34, rx: 19, ry: 20, fill: ch.skin }));
    g.appendChild(el('path', { d: HAIR[ch.style], fill: ch.hair }));

    var eyeL = el('ellipse', { cx: 25, cy: 35, rx: 3.1, ry: 3.6, fill: '#20181a', class: 'eye' });
    var eyeR = el('ellipse', { cx: 39, cy: 35, rx: 3.1, ry: 3.6, fill: '#20181a', class: 'eye' });
    g.appendChild(eyeL); g.appendChild(eyeR);
    g.appendChild(el('circle', { cx: 26.1, cy: 33.7, r: 1.05, fill: '#fff', opacity: '.85' }));
    g.appendChild(el('circle', { cx: 40.1, cy: 33.7, r: 1.05, fill: '#fff', opacity: '.85' }));

    var browL = el('path', { d: 'M21 28.5q4-2.6 8 0', stroke: ch.hair, 'stroke-width': 2.1,
                             fill: 'none', 'stroke-linecap': 'round', class: 'brow' });
    var browR = el('path', { d: 'M35 28.5q4-2.6 8 0', stroke: ch.hair, 'stroke-width': 2.1,
                             fill: 'none', 'stroke-linecap': 'round', class: 'brow' });
    g.appendChild(browL); g.appendChild(browR);

    g.appendChild(el('ellipse', { cx: 20, cy: 40.5, rx: 3.2, ry: 2, fill: '#d9735f', opacity: '.3' }));
    g.appendChild(el('ellipse', { cx: 44, cy: 40.5, rx: 3.2, ry: 2, fill: '#d9735f', opacity: '.3' }));

    var mouth = el('path', { d: MOUTH.idle, stroke: '#5a2f2a', 'stroke-width': 2,
                             fill: 'none', 'stroke-linecap': 'round', class: 'mouth' });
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
    var f = FACE[mood] || FACE.idle;
    p.browL.setAttribute('transform', 'rotate(' + f[0] + ' 25 28) translate(0 ' + f[2] + ')');
    p.browR.setAttribute('transform', 'rotate(' + f[1] + ' 39 28) translate(0 ' + f[3] + ')');
    p.eyeL.setAttribute('ry', (3.6 * f[4]).toFixed(2));
    p.eyeR.setAttribute('ry', (3.6 * f[4]).toFixed(2));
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
