// Scramble effect: links, buttons, the name and the location shuffle their letters for a
// moment, then settle back left to right. Body text never moves; only the "chrome" does.
// This is the only script on the home and CV pages.
//
// Phones have no hover, so there it happens three ways: as each one scrolls into view
// (a beat apart, so the eye catches a wave rather than one blink), on touch (the link
// inverts and scrambles under the finger, and the page waits a breath before leaving so
// the effect is seen), and on numbers that change (data-scramble="digits").

const TARGETS = 'nav a, .links a, button, [data-scramble]';
const touch = matchMedia('(hover: none)').matches;
// 50 frames whatever the length; a little slower on phones, where it is the main effect.
// The OS "Reduce Motion" setting does not shorten it: letters change in place and nothing
// moves (the owner's iPhone has that setting on, and a 0.36 s flicker went unnoticed).
const FRAMES = 50;
const MS = touch ? 36 : 30;            // 1.8 s on a phone, 1.5 s with a mouse
const STAGGER = touch ? 110 : 70;      // ms between items that come into view together
const LEAVE = 240;                     // ms a tapped link shows its effect before the page changes

// Random printable character from "A" (65) to "}" (125): letters plus [ \ ] ^ _ ` { | }
const randomChar = () => String.fromCharCode(65 + Math.floor(Math.random() * 61));
const randomDigit = () => String.fromCharCode(48 + Math.floor(Math.random() * 10));

function scramble(el) {
  const text = (el.dataset.text ??= el.textContent); // remember the real text once
  // Numbers roll through digits only, keeping ₹ , . in place.
  const digits = el.dataset.scramble === 'digits';
  let frame = 0;
  clearInterval(el.timer);
  el.timer = setInterval(() => {
    const settled = Math.floor((++frame / FRAMES) * text.length); // characters already back in place
    el.textContent = [...text].map((ch, i) =>
      i < settled || ch === ' ' ? ch : digits ? (/\d/.test(ch) ? randomDigit() : ch) : randomChar()).join('');
    if (frame >= FRAMES) clearInterval(el.timer);
  }, MS);
}

/** Show new text through the effect (used by the coins page when a value changes). */
window.scrambleTo = (el, text) => { clearInterval(el.timer); el.dataset.text = text; el.textContent = text; scramble(el); };

// First sight: once each, when it is properly on screen (not a sliver at the edge).
// Items arriving together go one after another.
let queue = 0;
const firstSight = new IntersectionObserver((entries) => {
  const seen = entries.filter((e) => e.isIntersecting).map((e) => e.target);
  seen.forEach((el, i) => { firstSight.unobserve(el); setTimeout(() => scramble(el), (queue + i) * STAGGER); });
  queue += seen.length;
  setTimeout(() => { queue = Math.max(0, queue - seen.length); }, seen.length * STAGGER);
}, { threshold: 0.6 });
document.querySelectorAll(TARGETS).forEach((el) => firstSight.observe(el));

// Hover and touch are listened for on the whole page, so links and buttons the coins
// pages add later (the map's panel, the list) get the effect too.
const target = (ev) => ev.target.closest?.(TARGETS);
document.addEventListener('mouseover', (ev) => {
  const el = target(ev);
  if (el && !el.contains(ev.relatedTarget)) scramble(el);
});
document.addEventListener('pointerdown', (ev) => {
  const el = ev.pointerType === 'touch' && target(ev);
  if (!el) return;
  scramble(el);
  // The inverted "hover" look, held long enough to be seen (CSS :active ends with the touch).
  el.classList.add('pressed');
  setTimeout(() => el.classList.remove('pressed'), LEAVE + 260);
}, { passive: true });

// A tapped link waits a breath before the page changes, so the effect is seen.
// Only for plain taps on touch screens; new tabs, modified clicks and in-page links go at once.
document.addEventListener('click', (ev) => {
  const a = touch && ev.target.closest?.('a[href]');
  if (!a || !a.matches(TARGETS) || ev.defaultPrevented || a.target === '_blank' || a.hasAttribute('download')
      || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  const url = new URL(a.href, location.href);
  // Other sites (LinkedIn, twitter…) open at once, so the phone can hand them to their app;
  // the old page stays on screen while they load anyway, so the scramble still shows.
  if (url.origin !== location.origin || (url.hash && url.pathname === location.pathname)) return;
  ev.preventDefault();
  setTimeout(() => { location.href = url.href; }, LEAVE);
});
