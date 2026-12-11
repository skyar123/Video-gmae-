/**
 * The phone layout, measured on a phone.
 *
 * Two separate things this guards, because they failed for two different
 * reasons and conflating them sends the next reader down the wrong path.
 *
 * 1. Tap target sizes. Twenty-six controls on the browse shelf, thirty-four
 *    on PS Plus and twenty-six on search were 24px tall and shipped that way
 *    for months. No sweep had ever measured a control's size, at any
 *    viewport, so nothing was hiding the bug: nobody had looked. That is all
 *    this needs to keep being true.
 *
 * 2. The section nav. That one does depend on the context flags below.
 *    Playwright's default context is a mouse (`pointer: fine`, no touch), and
 *    the nav is `.touch-only`, which is `display: none` under
 *    `@media (pointer: fine)`. So a sweep without `hasTouch` cannot see the
 *    nav on any screen: it is not in the DOM. Run this file with those flags
 *    removed and all ten screens report "no section nav" while the real
 *    phone is fine. That false failure cost a round of chasing a nav bug
 *    that did not exist, so do not remove them to make a check pass.
 *
 * Worth knowing when a size check seems not to bite: the chip rows are
 * `flex` containers with the default `align-items: stretch`. Shrinking one
 * chip proves nothing, because its taller siblings set the row height and
 * the short one stretches back up. The shipped bug was a whole row being
 * small at once, and that is what reproduces here.
 *
 *   npm run check:touch
 */
import { spawn, execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Playwright, from wherever it is. Same reasoning as scripts/smoke.mjs. */
async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    try {
      const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
      return await import(pathToFileURL(join(root, 'playwright', 'index.mjs')).href);
    } catch {
      console.error('This needs playwright. Install it globally (npm i -g playwright) or locally.');
      process.exit(1);
    }
  }
}

const { chromium } = await loadPlaywright();

const PORT = Number(process.env.PORT) || 4225;
const BASE = `http://127.0.0.1:${PORT}`;

/*
 * 36px, not 44px.
 *
 * Apple asks for 44 and WCAG 2.5.8 accepts 24. This app's own thumb size is
 * `h-9`, which is 36, so 36 is the floor the design already committed to and
 * the one worth defending. Raising this to 44 is a design change, not a
 * tightening of a check: it would ask for a taller header than the app has.
 *
 * Width is checked at 28 rather than 36 because a lone icon button can be
 * narrower than it is tall and still be an easy target.
 */
const MIN_HEIGHT = 36;
const MIN_WIDTH = 28;

/*
 * The shelves, and the things that open on top of them.
 *
 * The drawers are the half that was missing. The first version of this file
 * swept the ten shelves and called the app clean, while the chip rows inside
 * the goss and upcoming drawers were never rendered on any of them, so
 * breaking one on purpose changed nothing and the check looked blind when it
 * was merely pointed somewhere else. A control the nav can reach is in
 * scope. `open` is the thumb that reaches it.
 */
const SURFACES = [
  ['opening', '/'],
  ['browse', '/?mode=grid&view=all'],
  ['for you', '/?mode=grid&view=genius'],
  ['deals', '/?mode=grid&view=deals'],
  ['plus', '/?mode=grid&view=plus'],
  ['soon', '/?mode=grid&view=soon'],
  ['played', '/?mode=grid&view=backlog'],
  ['curated', '/?mode=grid&view=curated'],
  ['search', '/?mode=grid&q=hollow%20knight'],
  ['trending', '/?mode=grid&view=trending'],
  ['goss', '/?read=goss'],
  ['upcoming', '/?read=upcoming'],
  // Opened by a tap rather than a link, so the check has to do the tapping.
  /*
   * With the Portal switch on, which is the configuration this is used in.
   *
   * It matters more than it looks: the Portal caveat is three lines, and
   * those three lines are what take the filter sheet from 852px to 917px on
   * an 874px screen. Swept without it, the sheet fits, nothing is pinned
   * past the fold, and the unreachable apply button never shows up.
   */
  ['filters', '/?mode=grid&view=all&portal=1', { open: 'button[aria-label="Filters"]' }],
  ['character', '/?mode=grid&view=all', { open: 'button[aria-label^="Level "]' }],
  /*
   * A game's own page, which nothing here opened until it turned out to be
   * the one screen with content stranded under the navigation.
   */
  ['game', '/?mode=grid&view=curated', { open: 'main h2, main h3, section h2, section h3' }],
  /*
   * The two sheets that exist to be answered. Both put their answers at the
   * foot of a tall sheet, which is exactly where the nav is, so neither can
   * be taken on trust from the shelf that opens it.
   */
  ['quick run', '/?view=genius', { open: 'button:has-text("Quick run")' }],
  ['tonight', '/?view=genius', { open: 'button:has-text("What should I play tonight?")' }],
];

const server = spawn('node', ['scripts/serve-local.mjs', '--port', String(PORT)], {
  cwd: new URL('..', import.meta.url).pathname,
  stdio: 'ignore',
});
const stop = () => server.kill();
process.on('exit', stop);

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      if ((await fetch(`${BASE}/`)).ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
};

if (!(await ready())) {
  console.error(`no server on ${BASE} after 30s`);
  process.exit(1);
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });
/*
 * A real phone context, and a blocked service worker.
 *
 * The worker serves its own cached copy of the app, so with it running the
 * page under test is whatever was cached on some earlier run rather than the
 * build this check just made. That mistake has been made in this repo before.
 */
/*
 * Two phones, because one of them was the wrong one.
 *
 * This swept 390x844, an iPhone 13, and the phone actually in use is an
 * iPhone 16 Pro at 402x874. Twelve more pixels of width sounds like nothing
 * and is exactly the margin a row of chips either fits in or does not, so a
 * check that only ever saw the narrower screen could pass while the real one
 * spilled. The taller screen matters for the opposite reason: more of a list
 * is on screen at once, so more of it can collide with the nav.
 */
const PHONES = [
  { name: 'iPhone 13', width: 390, height: 844, scale: 2 },
  { name: 'iPhone 16 Pro', width: 402, height: 874, scale: 3 },
];

/**
 * Everything a thumb can hit, with what is wrong with it.
 *
 * Returning the offenders rather than a count is deliberate: a count says a
 * screen is broken without saying which control to go and fix, and the first
 * version of this sweep printed `small taps 26` and sent me reading the whole
 * component tree.
 */
const measure = ({ minHeight, minWidth }) => {
  const doc = document.documentElement;
  const tooSmall = [];
  const selector = 'button, a[href], [role="button"], input, select, summary';

  /*
   * What a thumb can actually land on, which is not always the element's box.
   *
   * This app uses a stretched-overlay idiom in its cards: the headline is an
   * `<a>` with `after:absolute after:inset-0`, so an invisible layer covers
   * the whole card and a tap anywhere on it opens the story. The anchor's own
   * rect is one line of text, around 19px, and measuring that reported forty
   * perfectly good headlines as unhittable. Reading the pseudo-element is the
   * difference between measuring the target and measuring the label.
   */
  const hitBox = (node) => {
    const box = node.getBoundingClientRect();
    const after = getComputedStyle(node, '::after');
    const stretched =
      after.position === 'absolute' &&
      after.content !== 'none' &&
      ['top', 'right', 'bottom', 'left'].every((side) => after.getPropertyValue(side) === '0px');
    if (!stretched) return box;
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).position === 'static') continue;
      const outer = parent.getBoundingClientRect();
      return outer.width > 0 && outer.height > 0 ? outer : box;
    }
    return box;
  };

  for (const node of document.querySelectorAll(selector)) {
    const box = hitBox(node);
    if (box.width === 0 || box.height === 0) continue;
    const style = getComputedStyle(node);
    if (style.visibility === 'hidden' || style.pointerEvents === 'none') continue;
    if (node.closest('[aria-hidden="true"]')) continue;
    if (box.height >= minHeight && box.width >= minWidth) continue;
    tooSmall.push({
      label: (node.getAttribute('aria-label') || node.textContent || node.tagName).trim().slice(0, 34),
      height: Math.round(box.height),
      width: Math.round(box.width),
    });
  }
  /*
   * Any scrolling box that runs under the navigation has to pad for it.
   *
   * This is the invariant a game page broke: its sheet padded by the home
   * indicator alone, 34px, under a 91px bar, so the last 91px of every game
   * page was unreachable. Four things straddled the bar at the end of the
   * scroll and two were completely behind it.
   *
   * Stated as padding rather than as "is anything covered right now",
   * because the obvious version of that counts everything below the fold on
   * a grid that loads more as you go, and reports every shelf in the app as
   * broken. Padding is the thing that is either right or wrong.
   */
  /*
   * Nothing pinned may be taller than the screen.
   *
   * A sticky or fixed box that does not fit is pinned where it is and never
   * moves, so whatever hangs off the bottom can never be scrolled to. The
   * filter sheet renders inside the top bar, which made that bar 976px tall
   * on an 874px screen: the "Show N games" button sat at 906 and stayed
   * there through ten thousand pixels of scrolling. Reported as a button
   * that could not be pressed, which is exactly what it was.
   */
  const pinned = [];
  for (const node of document.querySelectorAll('header, nav, aside, div, section, form')) {
    const style = getComputedStyle(node);
    if (style.position !== 'sticky' && style.position !== 'fixed') continue;
    const box = node.getBoundingClientRect();
    if (box.height <= window.innerHeight + 1) continue;
    // A pinned box that scrolls inside itself can still reach its own end.
    if (/auto|scroll/.test(style.overflowY)) continue;
    pinned.push(
      `${node.tagName.toLowerCase()} is ${Math.round(box.height)}px ${style.position} in a ${window.innerHeight}px screen`,
    );
  }

  const nav = document.querySelector('nav[aria-label="Sections"]');
  const navBox = nav ? nav.getBoundingClientRect() : null;
  const navHeight = navBox ? navBox.height : 0;
  const short = [];
  if (navBox) {
    for (const node of document.querySelectorAll('div, aside, main, section, ul')) {
      const style = getComputedStyle(node);
      /*
       * Only boxes that scroll on their own, and only those that reach under
       * the bar. The page itself is not one of them: it scrolls in the
       * window, its main already pads, and counting it reported the feed,
       * whose slides are sized to stop above the bar and are perfectly fine.
       */
      if (!/auto|scroll/.test(style.overflowY)) continue;
      if (node.scrollHeight - node.clientHeight < 80) continue;
      /*
       * A paged scroller is not a list. The feed snaps one slide to the
       * screen at a time and each slide lays its own content out clear of
       * the bar, so asking it to pad underneath would be asking it to leave
       * a strip of nothing at the bottom of every slide.
       */
      if (style.scrollSnapType && style.scrollSnapType !== 'none') continue;
      const box = node.getBoundingClientRect();
      if (box.height === 0) continue;
      if (box.bottom < navBox.top + 2) continue;
      const pad = Number.parseFloat(style.paddingBottom) || 0;
      if (pad + 1 < navHeight) {
        short.push(
          `${node.tagName.toLowerCase()} pads ${Math.round(pad)}px under a ${Math.round(navHeight)}px nav`,
        );
      }
    }
  }
  return {
    pinned: pinned.slice(0, 2),
    pinnedCount: pinned.length,
    short: short.slice(0, 2),
    shortCount: short.length,
    // Anything wider than the screen is a horizontal-scroll bug on a phone.
    overflow: doc.scrollWidth - doc.clientWidth,
    tooSmall,
    // The nav is how you leave a screen. A screen without it is a dead end.
    hasNav: Boolean(nav) && nav.getBoundingClientRect().height > 0,
  };
};

const failed = [];
for (const phone of PHONES) {
  const context = await browser.newContext({
    viewport: { width: phone.width, height: phone.height },
    deviceScaleFactor: phone.scale,
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  });
  /*
   * The home indicator, which the browser does not emulate.
   *
   * Playwright reports env(safe-area-inset-bottom) as 0, so the nav measured
   * 57px tall here and 91px on the phone in your hand. Every screen in this
   * sweep was therefore checked against a nav a third shorter than the real
   * one, and the quick run passed with its three answers 4px above a nav
   * edge that does not exist. Forcing the inset is what turned that into a
   * failure.
   */
  await context.addInitScript(() => {
    const rule = document.createElement('style');
    rule.textContent = ':root{--inset-bottom:34px !important;}';
    const attach = () => document.head.appendChild(rule);
    if (document.head) attach();
    else document.addEventListener('DOMContentLoaded', attach);
  });
  console.log(`\n${phone.name}, ${phone.width}x${phone.height}`);

  for (const [name, url, options] of SURFACES) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message.slice(0, 80)));
  await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2600);
  if (options?.open) {
    /*
     * A missing opener is a failure, not a skip.
     *
     * Silently sweeping the shelf underneath would report a pass for a panel
     * this check never opened, which is the failure mode that let the drawers
     * go unmeasured in the first place.
     */
    const opener = page.locator(options.open).first();
    if ((await opener.count()) === 0) {
      failed.push(`${name}: nothing matches ${options.open}, so the panel never opened`);
      console.error(`FAIL ${name.padEnd(10)} nothing matches ${options.open}`);
      await page.close();
      continue;
    }
    await opener.tap();
    await page.waitForTimeout(900);
  }

  /*
   * To the end of whatever is actually scrolling, before measuring.
   *
   * A drawer and a sheet scroll inside themselves, so scrolling the window
   * moves nothing and the last item is never reached.
   */
  await page.evaluate(() => {
    let deepest = null;
    for (const node of document.querySelectorAll('div, aside, section, main, ul')) {
      if (!/auto|scroll/.test(getComputedStyle(node).overflowY)) continue;
      if (node.scrollHeight - node.clientHeight < 120) continue;
      deepest = node;
    }
    if (deepest) deepest.scrollTop = deepest.scrollHeight;
    else window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await page.waitForTimeout(1200);

  const result = await page.evaluate(measure, { minHeight: MIN_HEIGHT, minWidth: MIN_WIDTH });
  const problems = [];
  if (result.overflow > 0) problems.push(`scrolls ${result.overflow}px sideways`);
  if (!result.hasNav) problems.push('no section nav');
  if (result.shortCount > 0) problems.push(result.short.join('; '));
  if (result.pinnedCount > 0) problems.push(result.pinned.join('; '));
  for (const hit of result.tooSmall) {
    problems.push(`"${hit.label}" is ${hit.height}x${hit.width}`);
  }
  for (const message of errors) problems.push(`threw: ${message}`);

  if (problems.length > 0) {
    failed.push(`${phone.name} ${name}: ${problems.join('; ')}`);
    console.error(`FAIL ${name.padEnd(10)} ${problems.join('; ')}`);
  } else {
    console.log(` ok  ${name.padEnd(10)} no overflow, every target >= ${MIN_HEIGHT}px, nav present`);
  }
  await page.close();
  }
  await context.close();
}

await browser.close();
stop();

const total = SURFACES.length * PHONES.length;
if (failed.length > 0) {
  console.error(`\n${failed.length} of ${total} screens have problems:`);
  for (const line of failed) console.error(`  ${line}`);
  process.exit(1);
}
console.log(
  `\nall ${total} screens pass on ${PHONES.map((phone) => phone.name).join(' and ')}`,
);
