(function () {
"use strict";
var root = document.documentElement, KEY = "gatecheck.intro_seen", again = /[?&]intro\b/.test(location.search);
function kept(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
if (matchMedia("(prefers-reduced-motion: reduce)").matches || kept("gatecheck.motion_paused") === "1" || location.hash || (!again && kept(KEY)) || !window.requestAnimationFrame) return;
root.classList.add("intro");
var cover, ended = false, saved = setTimeout(end, 6000); // whatever happens, the page is there after six seconds
var STOPS = ["pointerdown", "wheel", "keydown", "touchstart"];
function end() {
if (ended) return; ended = true; clearTimeout(saved);
STOPS.forEach(function (n) { removeEventListener(n, skip, true); });
root.classList.add("met"); root.classList.remove("intro", "intro-go", "intro-yes", "intro-out");
if (cover) cover.remove();
dispatchEvent(new Event("gatecheck:in")); // for site.js
}
function skip() { if (ended) return; ended = true; root.classList.add("met", "intro-skip"); setTimeout(function () { ended = false; root.classList.remove("intro-skip"); end(); }, 150); }
function start() {
var hero = document.querySelector(".hero-in"), title = document.querySelector("h1"), g;
if (!hero || !title || scrollY > 4 || document.hidden) return end();
try { localStorage.setItem(KEY, "1"); } catch (e) { /* private mode: it plays again next time */ }
cover = document.createElement("canvas"); cover.className = "intro-cover"; cover.setAttribute("aria-hidden", "true"); g = cover.getContext("2d"); if (!g) return end();
var W = root.clientWidth, H = window.innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
cover.width = Math.round(W * dpr); cover.height = Math.round((H + 2) * dpr); cover.style.height = H + 2 + "px"; hero.appendChild(cover);
var under = title.getBoundingClientRect().bottom, R = Math.max(22, Math.min(96, Math.max(44, Math.min(W, H) * 0.102), (H - under) * 0.21)), LINE = R * 9 / 13, DOT = R * 4.5 / 13, GAP = 0.6765;
var X = W / 2, Y = under + (H - under) * 0.46, WALL = X + R + LINE / 2 + DOT + 3, FAR = Math.hypot(Math.max(X, W - X), Math.max(Y, H - Y)) + 40, t = 0, last = 0, out = false;
function part(t, a, b) { return Math.max(0, Math.min(1, (t - a) / (b - a))); }
function soft(u) { return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(2 - 2 * u, 3) / 2; }
function tint(u) { return "rgb(" + [[255, 255], [252, 200], [244, 87]].map(function (c) { return Math.round(c[0] + (c[1] - c[0]) * u); }).join(",") + ")"; }
function draw(now) {
if (ended) return;
if (!last) root.classList.add("intro-go"); else t += Math.min(80, now - last) / 1000; // a slow moment makes it slower, and skips nothing
last = now;
if (t > 0.98) root.classList.add("intro-yes");
if (t > 1.42 && !out) { out = true; root.classList.add("intro-out"); dispatchEvent(new Event("gatecheck:out")); } // the caravan sets off
if (t >= 2.05) { cover.remove(); return void setTimeout(end, 400); } // the last words are still coming to rest
var hit = Math.max(0, t - 0.6), turn = Math.max(0, t - 0.98), into = soft(part(t, 1.16, 1.46)), open = soft(part(t, 1.36, 2.05)), hole = open * FAR;
var x = t < 0.6 ? W + DOT * 2 + (WALL - W - DOT * 2) * part(t, 0.1, 0.6) : WALL + Math.abs(Math.sin(hit * 13)) * Math.exp(-hit * 7.5) * R * 0.9, push = -Math.sin(hit * 34) * Math.exp(-hit * 11) * R * 0.09;
x += (X - x) * into;
var angle = Math.PI * (1 + turn * 15) * Math.exp(-turn * 15); // shut: the gap looks away; then it turns to the dot and rests
g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.fillStyle = "#061f13"; g.fillRect(0, 0, W, H + 2);
if (hole > 0) { g.globalCompositeOperation = "destination-out"; g.beginPath(); g.arc(X, Y, hole, 0, 7); g.fill(); g.globalCompositeOperation = "source-over"; }
g.globalAlpha = part(t, 0.02, 0.22) * (1 - part(t, 1.3, 1.5)) * 0.4; g.strokeStyle = "#fffcf4"; g.lineWidth = 1.5; g.setLineDash([7, 8]); g.lineDashOffset = t * 40; g.beginPath(); g.moveTo(X + R + LINE, Y); g.lineTo(W, Y); g.stroke(); g.setLineDash([]);
[0, 0.09].forEach(function (d) { var u = part(t, 0.6 + d, 1.05 + d); if (u > 0 && u < 1) { g.globalAlpha = 0.5 * (1 - u) * (1 - u); g.lineWidth = 1.5; g.beginPath(); g.arc(X, Y, R + LINE / 2 + (1 - Math.pow(1 - u, 3)) * R * 1.5, -0.9, 0.9); g.stroke(); } });
var thick = LINE * Math.pow(1 - open, 1.6) + 2 * open, ring = Math.max(R, hole + thick / 2);
g.globalAlpha = part(t, 0, 0.16) * (1 - part(t, 1.9, 2.05)); g.strokeStyle = tint(part(open, 0, 0.12)); g.lineWidth = thick; g.beginPath(); g.arc(X + push, Y, ring, angle + GAP * (1 - open), angle + 2 * Math.PI - GAP * (1 - open)); g.stroke();
if (into < 1 || open < 0.02) { g.globalAlpha = 1 - part(t, 1.4, 1.5); g.fillStyle = "#fffcf4"; g.beginPath(); g.arc(x, Y, DOT, 0, 7); g.fill(); }
requestAnimationFrame(function (n) { try { draw(n); } catch (e) { end(); } });
}
STOPS.forEach(function (n) { addEventListener(n, skip, { capture: true, passive: true }); });
requestAnimationFrame(draw);
}
function go() { try { start(); } catch (e) { end(); } }
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();
