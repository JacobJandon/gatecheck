/* Gatecheck, the site's script. Plain, loaded with "defer"; both pages are whole without it.
   It puts "m" on <html> when motion is wanted, "w8" on a thing that waits below the screen and "go" on one that plays;
   site.css does the moving. Drawings are drawn on one clock, only while they are on the screen, the tab is in front and
   motion is on. If anything here fails, or the system asks for less motion, "m" comes off and the page stands finished. */
(function () {
  "use strict";
  var root = document.documentElement, all = function (s, e) { return Array.prototype.slice.call((e || document).querySelectorAll(s)); };

  /* A button on each command that can be copied. It is made here, so without a script there is no button that does nothing. */
  all("code[data-copy]").forEach(function (code) {
    var text = code.textContent, box = document.createElement("div"), b = document.createElement("button"), back;
    var SHEETS = '<path d="M5.500 5.500h8v8h-8z"/><path d="M10.500 5.500v-3h-8v8h3"/>', DONE = '<path d="M3 8.500l3.500 3.500L13 4.500"/>';
    var face = function (d) { b.innerHTML = '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true" focusable="false">' + d + "</svg>"; };
    box.className = "cmd-box"; b.type = "button"; b.setAttribute("aria-label", "Copy"); face(SHEETS);
    code.parentNode.insertBefore(box, code); box.appendChild(code); box.appendChild(b);
    b.addEventListener("click", function () {
      var done = function () { face(DONE); b.setAttribute("aria-label", "Copied"); clearTimeout(back); back = setTimeout(function () { face(SHEETS); b.setAttribute("aria-label", "Copy"); }, 1800); };
      /* Where the browser refuses, the command is marked, to be copied by hand. */
      var hand = function () { var r = document.createRange(); r.selectNodeContents(code); var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, hand); else hand();
    });
  });

  var less = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (less.matches || !("IntersectionObserver" in window)) return;
  var KEY = "gatecheck.motion_paused", paused = false, clocks = [], endCount = function () {}, unpin = function () {}, pictures = [];
  try { paused = localStorage.getItem(KEY) === "1"; } catch (e) { /* private mode */ }
  function later(fn, ms) { clocks.push(setTimeout(guard(fn), ms)); }
  /* Everything back to its finished, still state. */
  function off() {
    root.classList.remove("m"); unpin(); clocks.forEach(clearTimeout); endCount(); paused = true;
    all(".herd, .foot .art").forEach(function (b) { b.classList.remove("runs"); }); all(".herd canvas, .art canvas, .rings canvas").forEach(function (c) { c.remove(); }); all(".rings").forEach(function (b) { b.classList.remove("runs"); });
    all(".live").forEach(function (b) { b.classList.remove("runs"); }); all(".live canvas").forEach(function (c) { c.remove(); }); pictures = [];
    all(".still-btn").forEach(function (b) { b.remove(); });
  }
  function guard(fn) { return function () { try { return fn.apply(this, arguments); } catch (e) { off(); } }; }

  /* Mark "w8" now if the thing is below the screen; the first time it is in view, mark "go" and call play. */
  function once(el, opts, play, probe) {
    if (!el || (probe || el).getBoundingClientRect().top <= window.innerHeight) return false;
    el.classList.add("w8");
    var io = new IntersectionObserver(guard(function (entries) {
      if (!entries.some(function (en) { return en.isIntersecting; })) return;
      io.disconnect();
      el.classList.remove("w8");
      el.classList.add("go");
      if (play) play(el);
    }), opts);
    io.observe(el);
    return true;
  }

  guard(function () {
    root.classList.add("m");

    /* How it works: on a wide screen the panel stands still while the page is scrolled past it, and one step after
       the other is the marked one. All three texts can be read the whole time. */
    var how = document.querySelector(".how");
    var steps = how ? how.querySelectorAll(".steps li") : [];
    var wide = window.matchMedia("(min-width: 900px) and (min-height: 620px)");
    var at = -1, asked = 0;
    var mark = guard(function () {
      asked = 0;
      var box = how.getBoundingClientRect();
      var part = -box.top / Math.max(1, box.height - window.innerHeight);
      var now = Math.max(0, Math.min(steps.length - 1, Math.floor(part * steps.length)));
      if (now === at) return;
      at = now;
      Array.prototype.forEach.call(steps, function (li, i) { li.classList.toggle("on", i === at); });
    });
    var onScroll = function () { if (!asked) asked = requestAnimationFrame(mark); };
    var pin = function () {
      var want = wide.matches && root.classList.contains("m");
      how.classList.toggle("pin", want);
      window.removeEventListener("scroll", onScroll);
      if (want) { window.addEventListener("scroll", onScroll, { passive: true }); at = -1; mark(); }
    };
    if (steps.length) {
      unpin = function () { how.classList.remove("pin"); window.removeEventListener("scroll", onScroll); };
      pin();
      if (wide.addEventListener) wide.addEventListener("change", pin);
      window.addEventListener("beforeprint", unpin);
      window.addEventListener("afterprint", pin);
    }

    /* The sections: one entrance, the same for each. */
    var riseAt = 0;
    Array.prototype.forEach.call(document.querySelectorAll(".sec > .wrap, .band > .wrap"), function (wrap) {
      once(wrap, { rootMargin: "0px 0px -8% 0px" }, function () {
        if (wrap.parentNode.id === "twelve") riseAt = performance.now();
      });
    });

    /* The twelve rows. The table waits as a whole and plays on one clock. The two numbers above it never move. */
    var ways = document.querySelector(".ways");
    var rows = ways ? ways.querySelectorAll("tbody tr") : [];
    Array.prototype.forEach.call(rows, function (tr, i) { tr.style.setProperty("--i", i); });
    once(ways, { rootMargin: "0px 0px -20% 0px" }, function () {
      ways.classList.remove("go");
      ways.classList.add("w8");
      /* If the section is still coming in, let it land first. */
      later(function () {
        later(wave, riseAt ? Math.max(0, riseAt + 280 - performance.now()) : 0);
      }, 0);
    });

    function wave() {
      var over = false;
      endCount = function () {
        if (over) return;
        over = true;
        ways.classList.remove("w8", "go");
      };
      ways.classList.remove("w8");
      ways.classList.add("go");
      later(endCount, (rows.length - 1) * 110 + 460 + 240);
    }

    /* Less motion asked for, the tab put away, or the page sent to paper: finish at once. */
    var ask = function (e) { if (e.matches) off(); };
    if (less.addEventListener) less.addEventListener("change", ask);
    document.addEventListener("visibilitychange", function () { if (document.hidden) endCount(); });
    window.addEventListener("beforeprint", function () { endCount(); });
    alive();
  })();

  function alive() {
  /* ── Is it on the screen? */
  var eye = new IntersectionObserver(function (es) { es.forEach(function (e) { e.target.__on = e.isIntersecting; if (e.target.__see) e.target.__see(e.isIntersecting); }); wake(); }, { rootMargin: "60px" });
  function watch(el, f) { el.__see = f; eye.observe(el); }

  /* ── The clock */
  var ticking = 0, last = 0, cost = 0, odd = false, mouse = { x: 0, y: 0 }, ease = { x: 0, y: 0 };
  function wake() { if (!ticking && !paused && !document.hidden && pictures.some(function (p) { return p.box.__on; })) { last = 0; ticking = requestAnimationFrame(tick); } }
  function tick(now) {
    ticking = 0;
    if (paused || document.hidden || !root.classList.contains("m")) return;
    /* Where drawing is slow (an older phone), every second picture is left out. */
    if (cost > 6 && (odd = !odd)) { ticking = requestAnimationFrame(tick); return; }
    var began = performance.now();
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
    ease.x += (mouse.x - ease.x) * 0.06; ease.y += (mouse.y - ease.y) * 0.06;
    var any = false;
    pictures.forEach(function (p) { if (p.box.__on && p.box.getClientRects().length && shown(p)) { any = true; p.t += dt; if (!p.slow || (p.turn = !p.turn)) paint(p); } });
    cost += (performance.now() - began - cost) * 0.1;
    if (any || pictures.some(function (p) { return p.box.__on; })) ticking = requestAnimationFrame(tick);
  }
  function shown(p) { return !p.step || p.step.classList.contains("on") || !p.how.classList.contains("pin"); }
  if (window.matchMedia("(pointer: fine)").matches) window.addEventListener("pointermove", function (e) { mouse.x = e.clientX / window.innerWidth * 2 - 1; mouse.y = e.clientY / window.innerHeight * 2 - 1; }, { passive: true });
  document.addEventListener("visibilitychange", wake);

  /* ── Drawing: the same ground as drawings.mjs, that can turn */
  var css = getComputedStyle(root), col = function (n, d) { return css.getPropertyValue(n).trim() || d; };
  var INK = col("--d-ink", "#14201a"), DOOR = col("--d-door", "#0e5a36"), KEEP = col("--d-keep", "#0f7a46"), FACE = col("--d-face", "#eef3ef"), PAPER = col("--d-paper", "#fff"), LINE = col("--d-line", "#b9c8be"), OPEN = col("--d-open", "#e3f1e8"), LANE = col("--d-lane", "#e4ece6"), RED = "#a8321d";
  var g, T;
  function ground(ox, oy, s, cx, cy, yaw) { var c = Math.cos(yaw), n = Math.sin(yaw); var f = function (x, y, z) { var dx = x - cx, dy = y - cy, rx = dx * c - dy * n + cx, ry = dx * n + dy * c + cy; return [ox + (rx - ry) * 0.866 * s, oy + (rx + ry) * 0.5 * s - (z || 0) * s, rx + ry]; }; f.yaw = yaw; f.s = s; return f; }
  function shape(pts, fill, stroke, w, dash) { g.beginPath(); pts.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = w || 1.2; g.setLineDash(dash ? [2.5, 3] : []); g.lineDashOffset = dash ? -T * 5 : 0; g.stroke(); } }
  function seg(a, b, stroke, w, dash, off) { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.strokeStyle = stroke; g.lineWidth = w; g.setLineDash(dash || []); g.lineDashOffset = off || 0; g.stroke(); }
  function dot(p, r, fill) { g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fillStyle = fill || INK; g.fill(); }
  function floor(at, c, r) { for (var i = -1; i <= c + 1; i++) seg(at(i, -1), at(i, r + 1), LINE, 0.6); for (i = -1; i <= r + 1; i++) seg(at(-1, i), at(c + 1, i), LINE, 0.6); }
  /* h: height now, 0 is flat and open. green: 0 to 1, how closed the top is. */
  function block(at, x, y, h, green, name) {
    var a = x, b = y, c = x + 0.82, d = y + 0.82, z = h, cs = [[a, b], [c, b], [c, d], [a, d]];
    if (h > 0.02) for (var i = 0; i < 4; i++) { var p = cs[i], q = cs[(i + 1) % 4], nx = q[1] - p[1], ny = p[0] - q[0], yc = Math.cos(at.yaw), ys = Math.sin(at.yaw); if (nx * yc - ny * ys + nx * ys + ny * yc > 0.01) shape([at(p[0], p[1], z), at(q[0], q[1], z), at(q[0], q[1]), at(p[0], p[1])], i % 2 ? PAPER : FACE, INK, 1.1, true); }
    var top = cs.map(function (p) { return at(p[0], p[1], z); });
    shape(top, h > 0.02 ? PAPER : OPEN, INK, 1.1, true);
    if (green > 0) { g.globalAlpha = green; shape(top, KEEP, DOOR, 1.1); g.globalAlpha = 1; }
    if (name) { var o = at(x + 0.09, y + 0.5, z), ex = at(x + 1.09, y + 0.5, z), ey = at(x + 0.09, y + 1.5, z), s = at.s; g.save(); g.transform((ex[0] - o[0]) / s, (ex[1] - o[1]) / s, (ey[0] - o[0]) / s, (ey[1] - o[1]) / s, o[0], o[1]); g.font = "500 " + (s * (name.length > 4 ? 0.2 : 0.23)) + "px 'IBM Plex Mono', monospace"; g.fillStyle = green > 0.5 ? "#fff" : INK; g.fillText(name, 0, 0); g.restore(); }
  }
  function blocks(at, list) { list.map(function (b) { return { b: b, k: at(b[0] + 0.41, b[1] + 0.41)[2] }; }).sort(function (p, q) { return p.k - q.k; }).forEach(function (e) { block.apply(null, [at].concat(e.b)); }); }
  function gate(at, x, y, up, hit) { var lift = up * 0.95, w = 0.95 - lift; if (w < 0.03) w = 0.03; shape([at(x, y - 0.5, lift), at(x, y + 0.5, lift), at(x, y + 0.5, 0.95), at(x, y - 0.5, 0.95)], "rgba(15,122,70," + (0.16 + hit * 0.4) + ")", KEEP, 1.6 + hit * 1.6); }
  function mix(a, b, k) { return a + (b - a) * k; }
  function soft(k) { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); }
  /* It runs up to a gate, is thrown back a little and waits. Returns [where from 0 to 1.., how hard the gate is hit]. */
  function run(t, len) { var k = (t % len) / len; if (k < 0.42) return [soft(k / 0.42), 0]; if (k < 0.6) { var b = (k - 0.42) / 0.18; return [1 - Math.sin(b * Math.PI) * 0.16 * (1 - b * 0.4), 1 - b]; } if (k < 0.88) return [1, 0]; return [1 - soft((k - 0.88) / 0.12), 0]; }
  function cells(c, r) { var o = []; for (var x = 0; x < c; x++) for (var y = 0; y < r; y++) o.push([x, y]); return o; }
  function sway(k) { return Math.sin(T * 0.55 + k) * 0.17 + ease.x * 0.24; }
  function say(words, x, y, size, fill, align) { g.font = "500 " + size + "px 'IBM Plex Mono', monospace"; g.textAlign = align || "center"; g.fillStyle = fill; g.fillText(words, x, y); g.textAlign = "left"; }
  function typed(words, t) { return words.slice(0, Math.max(0, Math.floor(t * 26))); }

  var NAMES = ["data", "infra", "keys", "legal", "money", "ops", "docs", "src", "test"];
  var SCENES = {
    /* The three answers, one after another, on one project. */
    answer: function () {
      var at = ground(210, 104, 62, 1.5, 1.5, sway(0)), len = 4.2, n = Math.floor(T / len) % 3, was = (n + 2) % 3, t = T % len; if (T < len) was = -1;
      var look = function (mode, i) { return mode < 0 ? [0, 0] : mode === 0 ? [0.5, 1] : mode === 1 ? [0.5, 0] : i > 5 ? [0, 0] : [0.5, 1]; };
      floor(at, 3, 3);
      blocks(at, NAMES.map(function (name, i) { var k = soft((t - 0.05 * i) / 0.55), a = look(was, i), b = look(n, i), pop = Math.sin(Math.min(1, k) * Math.PI) * 0.12 * (a[0] !== b[0] || a[1] !== b[1] ? 1 : 0); return [i % 3, Math.floor(i / 3), mix(a[0], b[0], k) + pop, mix(a[1], b[1], k), name]; }));
      say(typed(["“No AI on our code.”", "“Ask us first.”", "“Yes, but only this.”"][n], t), 210, 396, 17, DOOR);
    },
    /* The C with its depth; the tool runs at the bar and is thrown back. */
    gate: function () {
      var R = 104, r = 56, a = 0.6765, cx = 172, cy = 226, dx = 7 + Math.sin(T * 0.6) * 5 + ease.x * 6, dy = -7.5 + Math.cos(T * 0.45) * 3 + ease.y * 4, k, q = run(T, 3.1);
      for (k = 13; k > 0; k--) { g.globalAlpha = 1 - k * 0.055; g.strokeStyle = INK; g.lineWidth = 1; g.setLineDash([2.5, 4]); g.lineDashOffset = -T * 9; [R, r].forEach(function (u) { g.beginPath(); g.arc(cx + k * dx, cy + k * dy, u, a, 2 * Math.PI - a); g.stroke(); }); }
      g.globalAlpha = 1; dot([cx, cy], r, PAPER); g.fillStyle = LANE; g.fillRect(cx, cy - 27, 420 - cx, 54);
      g.beginPath(); g.arc(cx, cy, R, a, 2 * Math.PI - a); g.arc(cx, cy, r, 2 * Math.PI - a, a, true); g.closePath(); g.fillStyle = DOOR; g.fill();
      var bx = cx + R + 14; g.fillStyle = KEEP; g.fillRect(bx - 3.5 - q[1] * 2, cy - 40 - q[1] * 5, 7 + q[1] * 4, 80 + q[1] * 10);
      dot([mix(432, bx + 19, q[0]), cy], 11, INK);
      var u = T % 3.1; if (u > 1.3 && u < 2.75) say(typed("refused", u - 1.3), bx + 6, cy + 74, 16, RED, "left");
    },
    /* The sheets come apart and together; the top one is written, sealed, and found unchanged. */
    check: function () {
      var at = ground(222, 128, 50, 1.6, 2, sway(1)), W = 3.2, H = 4, gap = 0.2 + (Math.sin(T * 0.9) + 1) * 0.09, t = T % 6.5, k, z = 5 * gap;
      for (k = -1; k <= 5; k++) { seg(at(k, -1), at(k, 5), LINE, 0.6); seg(at(-1, k), at(5, k), LINE, 0.6); }
      for (k = 0; k < 6; k++) shape([at(0, 0, k * gap), at(W, 0, k * gap), at(W, H, k * gap), at(0, H, k * gap)], PAPER, INK, k === 5 ? 1.4 : 1.1, k !== 5);
      [2.4, 2.1, 2.5, 1.6].forEach(function (w, i) { var p = soft((t - 0.2 - i * 0.35) / 0.4); if (p > 0) seg(at(0.3, 0.7 + i * 0.45, z), at(0.3 + w * p, 0.7 + i * 0.45, z), LINE, 3.4); });
      var p = soft((t - 1.9) / 0.35); if (p > 0) { var o = at(2.2, 3.1, z), ex = at(3.2, 3.1, z), ey = at(2.2, 4.1, z), s = at.s, m = (1.5 - p * 0.5); g.save(); g.globalAlpha = p; g.transform((ex[0] - o[0]) / s * m, (ex[1] - o[1]) / s * m, (ey[0] - o[0]) / s * m, (ey[1] - o[1]) / s * m, o[0], o[1]); g.beginPath(); g.arc(0, 0, 19, 0.6765, 2 * Math.PI - 0.6765); g.strokeStyle = DOOR; g.lineWidth = 11; g.setLineDash([]); g.stroke(); dot([24, 0], 5, INK); g.restore(); }
      if (t > 2.7) say(typed("network off: unchanged", t - 2.7), 210, 404, 16, DOOR);
    },
    closed: function () {
      var at = ground(170, 92, 43, 2, 2, sway(2) * 0.8), hits = [[4.55, 0.41, 0, 1, 0], [4.55, 2.41, 0, 1, 1.1], [1.41, 4.55, 1, 0, 0.55]].map(function (h) { return { h: h, q: run(T + h[4], 3.4) }; });
      floor(at, 4, 4);
      blocks(at, cells(4, 4).map(function (c) { var up = 0; hits.forEach(function (e) { var d = Math.abs(c[0] + 0.41 - e.h[0]) + Math.abs(c[1] + 0.41 - e.h[1]); up += e.q[1] * Math.max(0, 1 - d / 2.6) * 0.32; }); return [c[0], c[1], 0.52 + up, 1]; }));
      hits.forEach(function (e) { var h = e.h, side = h[2] === 0, far = 2.1, near = 0.42, d = mix(far, near, e.q[0]); var gx = side ? h[0] : h[0], from = side ? at(h[0] + 0.1, h[1]) : at(h[0], h[1] + 0.1), to = side ? at(h[0] + far, h[1]) : at(h[0], h[1] + far); seg(from, to, DOOR, 2, [1, 5], -T * 14); if (side) gate(at, gx, h[1], 0, e.q[1]); else { shape([at(h[0] - 0.5, h[1]), at(h[0] + 0.5, h[1]), at(h[0] + 0.5, h[1], 0.95), at(h[0] - 0.5, h[1], 0.95)], "rgba(15,122,70," + (0.16 + e.q[1] * 0.4) + ")", KEEP, 1.6 + e.q[1] * 1.6); } dot(side ? at(h[0] + d, h[1]) : at(h[0], h[1] + d), 6.2, INK); });
    },
    /* It waits at the gate until the approval is there. Then one folder opens and it goes in. */
    ask: function () {
      var at = ground(170, 56, 34, 1.5, 1.5, sway(3) * 0.8), t = T % 7.5, yes = soft((t - 3.1) / 0.5) * (1 - soft((t - 6.7) / 0.5)), go = soft((t - 3.6) / 0.9) * (1 - soft((t - 6.3) / 0.4)), come = soft(t / 0.9), y = 1.41;
      floor(at, 3, 3);
      blocks(at, cells(3, 3).map(function (c) { var o = c[0] === 2 && c[1] === 1 ? yes : 0; return [c[0], c[1], 0.5 * (1 - o) + (o ? 0 : Math.max(0, Math.sin(T * 2.2 - c[0] - c[1])) * 0.05), 0]; }));
      seg(at(3, y), at(5.6, y), DOOR, 2, [1, 5], -T * 14); gate(at, 3.45, y, yes, 0);
      var x = mix(mix(5.6, 4, come), 2.41, go); dot(at(x, y), 5.6, INK);
      if (t < 3.1 && come > 0.95) { var p = at(4, y); say("?", p[0], p[1] - 14 - Math.abs(Math.sin(T * 3)) * 5, 19, DOOR); } else if (t >= 3.1 && t < 6.2) say(typed("yes", t - 3.1), 292, 186, 16, KEEP);
    },
    /* Two folders are open: it goes about in them, and is stopped at the third. */
    only: function () {
      var at = ground(170, 56, 34, 1.5, 1.5, sway(4) * 0.8), way = [[4.9, 2.41], [2.41, 2.41], [2.41, 1.41], [2.41, 0.98], [2.41, 1.41], [2.41, 2.41], [1.98, 2.41], [2.41, 2.41], [4.9, 2.41]], n = way.length - 1, u = (T % 9) / 9 * n, i = Math.floor(u), k = soft((u - i) * 1.25), x = mix(way[i][0], way[i + 1][0], k), y = mix(way[i][1], way[i + 1][1], k), bump = function (a) { return i === a ? soft((u - i) * 1.4) : i === a + 1 ? 1 - soft((u - i) * 2) : 0; };
      floor(at, 3, 3);
      var list = cells(3, 3).map(function (c) { var o = c[0] === 2 && c[1] > 0, h = c[0] === 2 && c[1] === 0 ? bump(2) : c[0] === 1 && c[1] === 2 ? bump(5) : 0; return [c[0], c[1], o ? 0 : 0.5 + h * 0.22, o ? 0 : 1]; });
      blocks(at, list); seg(at(2.9, 2.41), at(5.2, 2.41), DOOR, 2, [1, 5], -T * 14); dot(at(x, y), 5.6, INK);
    },
    /* Everything is open but the secrets: they stand up when it comes near. */
    secrets: function () {
      var at = ground(150, 38, 39, 2, 1.5, sway(5) * 0.8), shut = { "1,0": ".env", "3,1": "keys", "0,2": ".pem" }, way = [[0.41, 0.41], [0.41, 1.41], [1.41, 1.41], [2.41, 1.41], [2.41, 0.41], [3.41, 0.41], [2.41, 0.41], [2.41, 2.41], [3.41, 2.41], [1.41, 2.41], [1.41, 1.41], [0.41, 1.41], [0.41, 0.41]], n = way.length - 1, u = (T % 13) / 13 * n, i = Math.floor(u), k = soft((u - i) * 1.2), x = mix(way[i][0], way[i + 1][0], k), y = mix(way[i][1], way[i + 1][1], k);
      floor(at, 4, 3);
      var me = false, list = cells(4, 3).map(function (c) { var s = shut[c[0] + "," + c[1]], d = Math.hypot(c[0] + 0.41 - x, c[1] + 0.41 - y); return [c[0], c[1], s ? 0.36 + Math.max(0, 1 - d / 1.9) * 0.62 : 0, s ? 1 : 0, s]; });
      var here = at(x, y)[2], back = list.filter(function (b) { return !b[4] || at(b[0] + 0.41, b[1] + 0.41)[2] <= here; }), front = list.filter(function (b) { return back.indexOf(b) < 0; });
      blocks(at, back); dot(at(x, y), 6, INK); blocks(at, front); me = true;
    }
  };
  /* The moment of each picture that is shown when nothing moves. */
  var STILL = { answer: 1.6, gate: 2.2, check: 5.5, closed: 1.7, ask: 2, only: 1.2, secrets: 5.2 };
  function paint(p) { if (p.camels && !(herd && herd.ready)) return; g = p.g; T = p.t; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, p.c.width, p.c.height); g.setTransform(p.k, 0, 0, p.k, p.x || 0, p.y || 0); p.draw(); }
  function size(p) { if (p.camels) return; if (p.fit) { p.fit(); return paint(p); } var w = p.box.clientWidth || p.w, dpr = Math.min(2, window.devicePixelRatio || 1); p.k = w * dpr / p.w; p.c.width = Math.round(p.w * p.k); p.c.height = Math.round(p.h * p.k); paint(p); }
  all("svg[data-live]").forEach(function (s) {
    var name = s.getAttribute("data-live"); if (!SCENES[name]) return;
    var box = document.createElement("div"), c = document.createElement("canvas"), v = s.viewBox.baseVal; box.className = "live"; c.setAttribute("aria-hidden", "true");
    s.parentNode.insertBefore(box, s); box.appendChild(s); box.appendChild(c);
    var p = { draw: SCENES[name], box: box, c: c, g: c.getContext("2d"), w: v.width, h: v.height, t: STILL[name], step: box.closest(".steps li"), how: box.closest(".how") };
    if (!p.g) return;
    box.classList.add("runs"); size(p); pictures.push(p); watch(box, function (on) { if (on && !paused && !p.begun) { p.begun = true; p.t = 0; } });
  });
  window.addEventListener("resize", function () { pictures.forEach(size); inkAll(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { pictures.forEach(function (p) { paint(p); }); });

  /* ── The camels. Each leg, neck, tail, body and pack is made into a picture once, from the drawing that stands in the page,
     and from then on only turned about its joint: redrawing every line at every step took Firefox down to 7 frames a second.
     A camel paces: both legs of one side move together. A leg on the ground turns back while the camel moves on at the same
     speed, so a planted foot stays where it is; a lifted leg swings on and bends at its second joint. Where a leg is comes
     from the way gone, never from a clock, so no foot slides. Three strides are 116 units of the drawing. */
  var STRIDE = 116 / 3, SPEED = STRIDE / 1.05, FAR = STRIDE * 16;
  var GROUND = [[0, 0], [0.5, 18], [0.6, 16.3], [0.7, 11.8], [0.8, 6.2], [0.9, 1.7], [1, 0]], BEND = [[0, 0], [0.5, 0], [0.62, 20], [0.75, 32], [0.88, 16], [1, 0]];
  function along(list, u) { for (var i = 1; i < list.length; i++) if (u <= list[i][0]) return mix(list[i - 1][1], list[i][1], (u - list[i - 1][0]) / (list[i][0] - list[i - 1][0])); return 0; }
  function part(u) { return u - Math.floor(u); }
  var herd = null;
  /* The drawing as a tree: a joint, the pictures that hang on it, and the joints further out, in the order they are drawn. */
  function read(svg) {
    var defs = svg.querySelector("defs").outerHTML, made = {}, pics = [];
    function picture(els) {
      var words = els.map(function (e) { return e.outerHTML; }).join(""); if (made[words]) return made[words];
      var a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      els.forEach(function (e) { if (!e.getBBox || e.nodeName === "clipPath") return; var r = e.getBBox(); if (!r.width && !r.height) return; a = Math.min(a, r.x); b = Math.min(b, r.y); c = Math.max(c, r.x + r.width); d = Math.max(d, r.y + r.height); });
      var p = made[words] = { words: words, x: a - 2, y: b - 2, w: c - a + 4, h: d - b + 4, c: null }; pics.push(p); return p;
    }
    function node(el) {
      var m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(el.getAttribute("transform") || ""), r = /rotate\(([-\d.]+)\)/.exec(el.getAttribute("transform") || "");
      var n = { x: m ? +m[1] : 0, y: m ? +m[2] : 0, r: r ? +r[1] : 0, k: (el.getAttribute("class") || "").split(" ").pop(), kids: [] }, still = [];
      var flush = function () { if (still.length) n.kids.push({ pic: picture(still) }); still = []; };
      Array.prototype.forEach.call(el.children, function (e) {
        if (e.nodeName === "g") { flush(); n.kids.push(node(e)); }
        else if (e.getAttribute("href") === "#cm-tl") { flush(); n.kids.push({ x: 0, y: 0, r: 0, k: "tail", kids: [{ pic: picture([e]) }] }); }
        else still.push(e);
      });
      flush(); return n;
    }
    var group = svg.querySelector(".cv"), camels = Array.prototype.map.call(group.children, node);
    return { defs: defs, pics: pics, camels: camels, scale: 0, ready: false };
  }
  function ink(h, scale, done) {
    var left = h.pics.length; h.scale = scale;
    h.pics.forEach(function (p) {
      var W = Math.ceil(p.w * scale), H = Math.ceil(p.h * scale), img = new Image();
      img.onload = guard(function () { var c = document.createElement("canvas"); c.width = W; c.height = H; c.getContext("2d").drawImage(img, 0, 0, W, H); p.c = c; if (!--left) done(); });
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="' + [p.x, p.y, p.w, p.h].join(" ") + '" fill="none" stroke="#0e5a36" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' + h.defs + p.words + "</svg>");
    });
  }
  /* One camel. gone: its way on the ground; go: 0 standing to 1 walking; i: which one, so that no two do the same. */
  function camel(n, gone, go, i, side) {
    var u = part(gone / STRIDE + go * i * 0.37), turn = 0, up = 0;
    if (n.k === "cm-b") up = -Math.abs(Math.sin(u * 2 * Math.PI)) * 1.7 * go - (1 - go) * Math.sin(T * 1.3 + i) * 0.35;
    else if (n.k === "cm-n") turn = Math.sin(u * 4 * Math.PI) * 2.6 * go + (1 - go) * Math.max(0, Math.sin(T * 0.8 + i * 2.1)) * 7;
    else if (n.k === "tail") turn = Math.sin(T * 2.4 + i * 1.7) * (5 + 3 * go);
    else if (n.k === "lg-s") { turn = along(GROUND, u) * go; side = "s"; }
    else if (n.k === "lg-w") { turn = (along(GROUND, part(u + 0.5)) - 18) * go; side = "w"; }
    else if (n.k === "kn-f") turn = along(BEND, side === "s" ? u : part(u + 0.5)) * go;
    else if (n.k === "kn-h") turn = along(BEND, side === "s" ? u : part(u + 0.5)) * -0.75 * go;
    g.save(); g.translate(n.x, n.y + up); if (n.r) g.rotate(n.r * Math.PI / 180);
    if (n.k === "tail") { g.translate(-52, -80); g.rotate(turn * Math.PI / 180); g.translate(52, 80); } else if (turn) g.rotate(turn * Math.PI / 180);
    n.kids.forEach(function (e) { if (e.pic) g.drawImage(e.pic.c, e.pic.x, e.pic.y, e.pic.w, e.pic.h); else camel(e, gone, go, i, side); });
    g.restore();
  }
  function caravan(gone, go, first) { herd.camels.forEach(function (c, i) { camel(c, gone, go, first + i, ""); }); }

  /* The first screen: a caravan waits at the bar, the owner says yes, the bar goes up, it walks in, and the next one comes. */
  var words = document.querySelector(".sign-t"), WAIT = 3.4, YES = 0.9, WALK = FAR / SPEED + 1, CYCLE = WAIT + YES + WALK;
  function cls(n, on) { if (root.classList.contains(n) !== on) root.classList.toggle(n, on); }
  function atGate() {
    var round = Math.floor(T / CYCLE), t = T % CYCLE, w = t - WAIT - YES, open = t > WAIT && w < WALK * 0.88, line = open ? "Yes, but only this." : "Ask us first.";
    /* It sets off and comes to rest over one second each. */
    var on = Math.max(0, Math.min(WALK, w)), gone = SPEED * (on < 1 ? on * on / 2 : on > WALK - 1 ? WALK - 1 - Math.pow(WALK - on, 2) / 2 : on - 0.5), go = soft(Math.min(on, WALK - on));
    cls("open", open); cls("walk", go > 0.5); if (words && words.textContent !== line) words.textContent = line;
    g.save(); g.beginPath(); g.rect(97, -20, 1200, 400); g.clip(); g.translate(1952, 0); g.scale(-1, 1);
    for (var k = 0; k < 2; k++) { g.save(); g.translate(gone - k * FAR, 0); caravan(gone, go, (round + k) * 3); g.restore(); }
    g.restore();
  }
  /* The foot of the page: they go on and on. */
  function goesOn() { var gone = T * SPEED, k = Math.floor(gone / FAR); for (var c = k - 1; c < k + 4; c++) { g.save(); g.translate(gone - c * FAR + 200, 0); caravan(gone, 1, (c % 7) * 3 + 21); g.restore(); } }
  all(".herd, .foot .art").forEach(function (box) {
    var svg = box.querySelector(".mf-camels"), hero = box.classList.contains("herd"), c = document.createElement("canvas"); if (!svg) svg = document.querySelector(".mf-camels"); if (!svg) return;
    herd = herd || read(svg); c.setAttribute("aria-hidden", "true"); box.appendChild(c);
    var p = { box: box, c: c, g: c.getContext("2d"), t: hero ? 0.6 : 3, draw: hero ? atGate : goesOn, camels: true, fit: function () {
      var r = box.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1), s = hero ? r.width / 1180 : Math.max(r.width / 2400, r.height / 360);
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); p.k = s * dpr; p.x = hero ? 0 : (r.width - 2400 * s) / 2 * dpr; p.y = hero ? 0 : (r.height - 360 * s) * dpr;
    } };
    pictures.push(p); watch(box);
  });
  /* The rings that go out over the sky, open to the right like the mark. */
  all(".rings").forEach(function (box) {
    var c = document.createElement("canvas"), sky = document.querySelector(".hero-in"), logos = document.querySelector(".logos"), p; box.appendChild(c); box.classList.add("runs");
    p = { box: sky, c: c, g: c.getContext("2d"), t: 4, slow: true, fit: function () {
      var r = sky.getBoundingClientRect(), h = box.getBoundingClientRect(), dpr = 1;
      p.X = h.left - r.left; p.Y = h.top - r.top; var l = logos.getBoundingClientRect(); p.L = { x: l.left - r.left + l.width / 2, y: l.top - r.top + l.height / 2, w: l.width / 2 + 90 }; c.style.left = -p.X + "px"; c.style.top = -p.Y + "px"; c.style.width = r.width + "px"; c.style.height = r.height + "px"; c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); p.k = dpr;
    }, draw: function () {
      for (var i = 0; i < 4; i++) { var u = part(T / 11 + i / 4), R = 190 + u * 620; g.globalAlpha = Math.min(1, u * 6) * (1 - u) * 0.75; g.beginPath(); g.arc(p.X, p.Y, R, 0.6765, 2 * Math.PI - 0.6765); g.setLineDash([7, 8]); g.lineDashOffset = T * 9; g.strokeStyle = "#fff"; g.lineWidth = 1.4; g.stroke(); }
      // No line runs through the logos: the rings fade out behind them.
      g.save(); g.globalAlpha = 1; g.globalCompositeOperation = "destination-out"; g.translate(p.L.x, p.L.y); g.scale(p.L.w / 56, 1); g.fillStyle = p.fade; g.fillRect(-56, -56, 112, 112); g.restore();
    } };
    p.fade = p.g.createRadialGradient(0, 0, 38, 0, 0, 56); p.fade.addColorStop(0, "#000"); p.fade.addColorStop(1, "transparent");
    p.fit(); pictures.push(p); paint(p); watch(sky);
  });
  function inkAll() {
    var mine = pictures.filter(function (p) { return p.camels; }); if (!herd || !mine.length) return;
    var need = Math.max.apply(null, mine.map(function (p) { p.fit(); return p.k; }));
    if (herd.scale >= need * 0.95 && herd.ready) return mine.forEach(paint);
    ink(herd, need, function () { herd.ready = true; mine.forEach(function (p) { p.box.classList.add("runs"); paint(p); }); wake(); });
  }
  inkAll();

  /* ── The dashes that march round a box, on four thin strips that only slide */
  function strips(box, k) { var m = document.createElement("span"); m.className = "march"; m.setAttribute("aria-hidden", "true"); if (k !== undefined) m.style.setProperty("--k", k); ["t", "r", "b", "l"].forEach(function (s) { var i = document.createElement("i"); i.className = s; m.appendChild(i); }); box.appendChild(m); box.classList.add("marching"); }
  all(".br, .cards li").forEach(function (b) { strips(b); });
  var doors = document.querySelector(".doors-in"); if (doors) for (var k = 0; k < 4; k++) strips(doors, k);
  [".hero", ".band", ".doors-in", ".sides"].forEach(function (s) { var e = document.querySelector(s); if (e) watch(e, function (on) { e.classList.toggle("off-view", !on); }); });
  all(".br").forEach(function (e) { if (!e.__see) watch(e, function (on) { e.classList.toggle("off-view", !on); }); });
  all(".cards li").forEach(function (li, i) { li.style.setProperty("--n", i); });

  /* ── The headings type themselves in, once. A screen reader gets the whole heading as one name. */
  all(".band h2, .sec h2").forEach(function (h) {
    if (h.getBoundingClientRect().top <= window.innerHeight) return;
    var text = h.textContent, n = 0; h.setAttribute("aria-label", text); h.textContent = "";
    text.split(" ").forEach(function (w, i) { if (i) h.appendChild(document.createTextNode(" ")); var s = document.createElement("span"); s.className = "w"; s.setAttribute("aria-hidden", "true"); w.split("").forEach(function (ch) { var c = document.createElement("span"); c.className = "c"; c.textContent = ch; c.style.setProperty("--c", n++); s.appendChild(c); }); h.appendChild(s); });
    h.style.setProperty("--step", Math.min(26, 620 / n) + "ms"); h.classList.add("typed", "w8");
    var io = new IntersectionObserver(function (es) { if (!es[0].isIntersecting) return; io.disconnect(); h.classList.remove("w8"); h.classList.add("go"); }, { rootMargin: "0px 0px -12% 0px" }); io.observe(h);
  });

  /* ── The twelve ways are tried again and again, one row at a time */
  var ways = document.querySelector(".ways"), rows = all(".ways tbody tr"), turn = 0, onWays = false;
  if (ways) { watch(ways, function (on) { onWays = on; }); setInterval(function () { if (!onWays || paused || document.hidden || ways.matches(".w8, .go")) return; var r = rows[turn++ % rows.length]; r.classList.add("again"); setTimeout(function () { r.classList.remove("again"); }, 700); }, 950); }

  /* ── The button that stops all of it, small, at the foot of the page. The choice is kept in this browser. */
  var end = document.querySelector(".foot-end"), stop = document.createElement("button"); stop.type = "button"; stop.className = "still-btn";
  stop.addEventListener("click", function () { set(!paused); }); if (end) end.appendChild(stop);
  function set(on) { paused = on; root.classList.toggle("paused", on); stop.setAttribute("aria-label", on ? "Play motion" : "Stop motion"); stop.innerHTML = '<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true" focusable="false"><path d="' + (on ? "M3 1l9 6-9 6z" : "M2.500 1.500h3v11h-3zM8.500 1.500h3v11h-3z") + '"/></svg>'; try { if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch (e) { /* private mode */ } wake(); }
  set(paused);
  }
})();
