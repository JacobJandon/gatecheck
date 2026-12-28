(() => {
"use strict";
const root = document.documentElement, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = "gatecheck.motion_paused", less = matchMedia("(prefers-reduced-motion: reduce)"), wide = matchMedia("(min-width: 900px)");
const kept = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } }, keep = (on) => { try { if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* private mode */ } };
let moves = !less.matches && !kept();
root.classList.add("js"); root.classList.toggle("m", moves);
const el = (tag, cls, more = {}) => Object.assign(document.createElement(tag), { className: cls, ...more });
$$("code[data-copy]").forEach((code) => {
const box = el("div", "cmd-box"), b = el("button", "", { type: "button", textContent: "Copy" }), text = code.textContent; let back;
code.before(box); box.append(code, b);
b.addEventListener("click", async () => {
try { await navigator.clipboard.writeText(text); b.textContent = "Copied"; } catch { getSelection().selectAllChildren(code); b.textContent = "Selected"; }
clearTimeout(back); back = setTimeout(() => { b.textContent = "Copy"; }, 1800);
});
});
const STRIDE = 116 / 3, SPEED = 88, FRAMES = 12, OUT = 1760, STAND = [innerWidth < 720 ? 868 : 900, 1115, 1330], hero = $(".hero");
const PLACE = { ask: STAND, yes: [110, STAND[1], STAND[2]], no: [OUT, OUT + 215, OUT + 430] };
const scenes = $$(".scene").map((box) => ({ box, march: box.dataset.mode === "march", seen: false, k: 1,
cams: $$(".cam", box).map((c, i) => ({ c, body: $(".body", c), strip: $(".strip", c), load: $(".load", c), x: STAND[i], to: STAND[i], face: -1, turn: 0, gone: i * 13, frame: 0 })) }));
const put = (s, m, walking) => {
const u = (m.gone / STRIDE) % 1, f = walking ? 1 + Math.floor(u * FRAMES) : 0;
m.c.style.transform = `translate3d(${(m.x * s.k).toFixed(2)}px,0,0)`;
if (m.turn !== m.face) { m.turn = m.face; m.body.style.transform = `scaleX(${m.face})`; }
if (f !== m.frame) { m.frame = f; m.strip.style.transform = `translate3d(${(-f * 100 / 13).toFixed(4)}%,0,0)`; }
m.load.style.transform = walking ? `translate3d(0,${(-Math.abs(Math.sin(u * 2 * Math.PI)) * 1.7 * s.k).toFixed(2)}px,0)` : "";
};
const size = () => scenes.forEach((s) => { s.k = s.box.clientWidth / 1600; s.cams.forEach((m) => put(s, m, m.frame > 0)); });
const bar = () => hero && hero.classList.toggle("open", hero.dataset.answer === "yes" || scenes[0].cams[0].x < 640);
let raf = 0, last = 0;
const step = (now) => {
const dt = Math.min(.05, (now - last) / 1000 || 0); let busy = false; last = now; raf = 0;
if (!moves || document.hidden) return;
for (const s of scenes) if (s.seen) for (const m of s.cams) {
if (s.march) { const d = SPEED * .62 * dt; m.x += d; m.gone += d; if (m.x > OUT) m.x -= OUT + 320; m.face = 1; put(s, m, true); busy = true; continue; }
const far = m.to - m.x, d = Math.min(Math.abs(far), SPEED * dt);
if (Math.abs(far) < .01) { if (m.frame || m.face !== -1) { m.x = m.to; m.face = -1; put(s, m, false); } continue; }
m.face = Math.sign(far); m.x += m.face * d; m.gone += d; put(s, m, true); busy = true;
}
bar(); if (busy) raf = requestAnimationFrame(step);
};
const wake = () => { if (!raf && moves) { last = performance.now(); raf = requestAnimationFrame(step); } };
const arrive = () => { scenes.forEach((s) => s.cams.forEach((m) => { if (!s.march) { m.x = m.to; m.face = -1; } put(s, m, false); })); bar(); };
scenes.forEach((s) => {
s.cams.forEach((m, i) => { if (s.march) { m.x = 760 + i * 230; m.face = 1; } else if (moves) m.x += 330; });
new IntersectionObserver(([e]) => { s.seen = e.isIntersecting; s.box.classList.toggle("off", !s.seen); if (s.seen && !(root.classList.contains("intro") && !s.march)) wake(); }).observe(s.box);
});
size(); addEventListener("resize", size); document.addEventListener("visibilitychange", wake);
["gatecheck:out", "gatecheck:in"].forEach((n) => addEventListener(n, wake)); // the caravan sets off when the opening opens (intro.js)
const said = {
no: ["No AI on our code.", "It turns round. Nothing is read and nothing is changed."],
ask: ["Ask us first.", "It waits outside until your yes is written down."],
yes: ["Yes, but only this.", "Only docs gets in. The rest stays outside."],
};
const day = () => Promise.all($$("img[data-src]").map((img) => { img.src = img.dataset.src; delete img.dataset.src; return img.decode().catch(() => {}); }));
const choices = $(".choices");
if (choices) {
["pointerover", "pointerdown", "focusin"].forEach((n) => choices.addEventListener(n, day, { once: true, passive: true }));
$$("[data-say]").forEach((b) => b.addEventListener("click", async () => {
const a = b.dataset.say;
$$("[data-say]").forEach((x) => x.setAttribute("aria-pressed", x === b));
$("#sign").textContent = said[a][0]; $("#then").textContent = said[a][1];
if (a === "yes") await day();
if (b.getAttribute("aria-pressed") !== "true") return;
hero.dataset.answer = a; scenes[0].cams.forEach((m, i) => { m.to = PLACE[a][i]; });
if (moves) { bar(); wake(); } else arrive();
}));
}
const heads = $$(".chapters button"), panels = heads.map((h) => document.getElementById(h.getAttribute("aria-controls")));
let at = 0, turning = false, inView = false, timer;
const show = (i) => { at = i; heads.forEach((h, n) => h.setAttribute("aria-expanded", n === i)); panels.forEach((p, n) => { p.hidden = n !== i; p.classList.toggle("in", n === i); }); };
const turn = () => { clearTimeout(timer); if (turning && moves && inView && wide.matches) timer = setTimeout(() => { show((at + 1) % heads.length); turn(); }, 7000); };
if (heads.length) {
heads.forEach((h, i) => h.addEventListener("click", () => { turning = false; clearTimeout(timer); if (i === at && !wide.matches && !panels[i].hidden) { panels[i].hidden = true; h.setAttribute("aria-expanded", "false"); } else show(i); }));
wide.addEventListener("change", () => { if (wide.matches) show(at); turn(); });
["pointerenter", "focusin"].forEach((n) => $("#chapters").addEventListener(n, () => clearTimeout(timer))); ["pointerleave", "focusout"].forEach((n) => $("#chapters").addEventListener(n, turn));
show(0); turning = true;
new IntersectionObserver(([e]) => { inView = e.isIntersecting; turn(); }, { threshold: .4 }).observe($("#chapters"));
}
const ways = $(".ways"); let waiting = [];
if (moves) {
waiting = $$("main h2, .tale .pic, .big, .cmds li, .chapters, .side, .sheet, .six li, .checks li, details").filter((e) => !e.closest(".answer, .doc, .lines") && e.getBoundingClientRect().top > innerHeight);
const come = new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; come.unobserve(e.target); e.target.classList.add("go"); e.target.classList.remove("w8"); setTimeout(() => e.target.classList.remove("go"), 800); }), { rootMargin: "0px 0px -8% 0px" });
waiting.forEach((e) => { e.classList.add("w8"); come.observe(e); });
if (ways && ways.getBoundingClientRect().top > innerHeight * .8) {
$$("tbody tr", ways).forEach((tr, i) => tr.style.setProperty("--i", i)); ways.classList.add("wait");
const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); ways.classList.replace("wait", "run"); } }, { rootMargin: "0px 0px -30% 0px" }); io.observe($("tbody", ways));
}
}
const stop = el("button", "still-btn", { type: "button" }), foot = $(".foot nav");
const face = () => { stop.setAttribute("aria-label", moves ? "Stop motion" : "Play motion"); stop.title = stop.getAttribute("aria-label"); stop.innerHTML = `<svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false"><path d="${moves ? "M4 3h3v10H4zM9 3h3v10H9z" : "M4.500 2.500l9 5.500-9 5.500z"}"/></svg>`; };
const motion = (on) => { moves = on; root.classList.toggle("m", on); if (on) wake(); else { $$(".w8").forEach((e) => e.classList.remove("w8")); if (ways) ways.classList.remove("wait", "run"); arrive(); } turn(); face(); };
if (foot && !less.matches) { face(); foot.append(stop); stop.addEventListener("click", () => { keep(moves); motion(!moves); }); }
less.addEventListener("change", () => { if (less.matches) { motion(false); stop.remove(); } });
if (!moves) arrive();
})();
