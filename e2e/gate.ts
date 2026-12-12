import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { auditContrast, formatContrastFailures } from './contrast';
import { auditControlNames, formatControlNameFailures } from './control-names';
import { auditNonText } from './nontext';
import { NONTEXT_BASELINE } from './nontext-baseline';
import { assertThisLab } from './identity';

export const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** A phone-width viewport, for the WCAG 1.4.10 reflow half of the gate. */
export const NARROW = { width: 380, height: 800 };

/**
 * Shared machinery for the WCAG gate.
 *
 * Five rules govern everything here, and each one corrects something the gate
 * this replaces did:
 *
 *  1. NOTHING IS INJECTED INTO THE PAGE BEFORE A SCAN. The old spec pushed
 *     `animation:none!important; transition:none!important` through
 *     `addStyleTag`. That BYPASSES this lab's own
 *     `@media (prefers-reduced-motion: reduce)` block instead of exercising it,
 *     so the one rendering a reduced-motion reader actually gets — `.panel` and
 *     `.reveal` with their animations cancelled by the stylesheet's own rule —
 *     was never once the rendering that got scanned. This gate sets the
 *     preference through `emulateMedia`, asserts from inside the page that it
 *     took effect (`test.use({ reducedMotion })` silently does nothing on
 *     Playwright 1.61.1), and injects nothing.
 *
 *  2. IT FORCED EVERY PANEL VISIBLE FROM SCRIPT. The old drive stripped every
 *     `[hidden]` attribute and set every `<details>.open` by JS before its only
 *     scan. Stripping `hidden` puts all six tabpanels on screen AT ONCE — a
 *     rendering no reader can reach and axe then scans instead of the real one
 *     — and script-opening the disclosures means the SHUT state, which is what
 *     every reader arrives at, was never scanned at all. This gate switches
 *     tabs by clicking them and opens each disclosure through its `<summary>`,
 *     which is the route a reader has, and scans before and after.
 *
 *  3. IT DROVE BLIND AND THEN THREW THE STATES AWAY. The old drive clicked
 *     every button whose label matched a regex, swallowed every failure with
 *     `.catch(() => {})`, waited a fixed 120ms per tab, and scanned ONCE at the
 *     end — so the invalid-key rendering, the malformed-hex branch, the
 *     rejected-preset pipeline and the stepper's intermediate reveals were all
 *     overwritten before anything measured them, and a click that silently did
 *     nothing looked identical to one that worked. This drive names every
 *     control it touches, asserts a real completion signal after each, and
 *     scans after every step, in {dark, light} x {1280, 380}.
 *
 *  4. `violations` IS NOT THE WHOLE ORACLE. See `scan`. The surfaces that carry
 *     this lab's meaning — every `.verdict-*` tone, both `.pill` states, the
 *     `.callout-danger` / `.callout-caveat` warnings, the `.learner-check`
 *     tint and the shared top bar's `color-mix()` ink — are all `color-mix()`
 *     fills axe files under `incomplete` rather than judging. So is an
 *     `aria-label` on a role-less element.
 *
 *  5. IT HAD NO REFLOW, NON-TEXT-CONTRAST OR GENERATED-CONTENT ORACLE. The old
 *     spec hand-rolled one luminance check over two input selectors, reading
 *     the DECLARED `border-top-color` and `background-color` — blind to
 *     `color-mix()`, to composited backdrops, to every `.btn`, `.seg-btn`,
 *     `.tab-btn` and preset control, and to all states past first paint.
 *     `nontext.ts` replaces it with a measured oracle over every control at
 *     every driven state, and `expectNoHorizontalOverflow` adds the 1.4.10
 *     check axe has no rule for.
 */

/**
 * Wait for every running animation and transition to drain.
 *
 * Two rAFs are not enough. A transition sampled mid-flight has a colour that
 * exists in no state of the page, and axe will happily report it: elsewhere in
 * this fleet that produced a phantom 2.00:1 failure on a button whose settled
 * ratio is 9:1. Transitions also drain in waves rather than in one batch, so a
 * poll for "nothing running right now" can exit through a gap between waves —
 * hence six consecutive quiet frames rather than one.
 *
 * Bounded three ways, because a gate that can hang is a gate nobody runs:
 * animations that never finish (`iterations: Infinity`) are excluded from the
 * quiescence test rather than waited on, a wall-clock budget inside the page
 * gives up and proceeds, and Playwright's own timeout is the backstop.
 *
 * Under the reduced motion this gate asserts, `style.css`'s reduced-motion
 * block cancels `.panel` / `.reveal` animations and every transition, so
 * `getAnimations()` is normally empty and this returns on the sixth frame. It
 * stays because the shared top bar's `.cl-btn` transitions are declared
 * OUTSIDE the lab's `@media` block — `* { transition: none !important }` wins
 * today, but that is a property of the current stylesheet, not of the page.
 */
export async function settle(page: Page, budgetMs = 4000): Promise<void> {
  await page.waitForFunction(
    (budget: number) => {
      const w = window as unknown as { __quietFrames?: number; __settleStart?: number };
      if (w.__settleStart === undefined) w.__settleStart = performance.now();
      const done = (): boolean => {
        w.__quietFrames = 0;
        w.__settleStart = undefined;
        return true;
      };
      const running = document.getAnimations().filter((a) => {
        if (a.playState !== 'running') return false;
        const timing = a.effect?.getComputedTiming?.();
        // An infinite decorative animation never drains; waiting on it hangs.
        return timing?.iterations !== Infinity;
      });
      w.__quietFrames = running.length === 0 ? (w.__quietFrames ?? 0) + 1 : 0;
      if (w.__quietFrames >= 6) return done();
      if (performance.now() - (w.__settleStart ?? 0) > budget) return done();
      return false;
    },
    budgetMs,
    { timeout: 20_000, polling: 'raf' }
  );
}

/**
 * Assert that reduced motion left the page visible, not merely un-animated.
 *
 * The failure mode this guards against is an element whose only route to its
 * visible state is an animation, in a stylesheet whose reduced-motion block
 * cancels that animation without restoring its end state — the element then
 * renders at `opacity: 0` for every reader with the preference set. This lab
 * has EXACTLY that shape in miniature: `@keyframes fade` starts
 * `from { opacity: 0 }` and every one of the six tab panels rides it. The
 * reduced-motion block cancels it with `animation: none`, which restores the
 * static `opacity: 1` — correct today, and this assertion is what makes that
 * a measurement rather than a reading.
 *
 * `aria-hidden` subtrees are excluded; what this lab hides is verdict and
 * pill glyphs beside their own words, the two histogram legend swatches, and
 * the tab numbers — see `contrast.ts` for the full inventory and why they are
 * measured for contrast anyway.
 */
async function expectNotBlank(page: Page, label: string): Promise<void> {
  const invisible = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const own = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? '')
        .join('')
        .trim();
      if (!own) continue;
      // Deliberately hidden subtrees are not "blank", they are closed.
      if (!(el as HTMLElement).checkVisibility?.({ checkVisibilityCSS: true })) continue;
      if (el.closest('[aria-hidden="true"]')) continue;
      let effective = 1;
      let node: Element | null = el;
      while (node) {
        effective *= parseFloat(getComputedStyle(node).opacity);
        node = node.parentElement;
      }
      if (effective === 0) {
        out.push(`${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').trim()}`);
      }
    }
    return Array.from(new Set(out));
  });
  expect(invisible, `no visible text may render at opacity 0 in state: ${label}`).toEqual([]);
}

/**
 * Uncaught page errors and console errors, collected from the moment the page
 * is created. Every panel here renders synchronously at first activation, so a
 * renderer that throws leaves that tabpanel EMPTY — and an empty region is
 * exactly what a scan reports as perfectly accessible. Attach before `boot`,
 * assert after the drive.
 */
export function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}

/**
 * Exactly one banner landmark.
 *
 * The shared `.cl-topbar` carries an explicit `role="banner"`. This lab's own
 * hero is a `<div class="cl-hero">`, not a `<header>`, so nothing here implies
 * a second banner today — but the shared bar's `dedupeBanner()` exists because
 * other labs in this fleet DID ship one, and the hero markup is the part of
 * this page most likely to be re-templated from a lab that uses `<header>`.
 * Asserting the OUTCOME rather than the markup is what catches that edit.
 */
export async function assertSingleBanner(page: Page): Promise<void> {
  const banners = await page.evaluate(() => {
    const scoped = new Set(['MAIN', 'ARTICLE', 'ASIDE', 'NAV', 'SECTION']);
    const isBanner = (el: Element): boolean => {
      if (el.getAttribute('role') === 'banner') return true;
      if (el.tagName !== 'HEADER') return false;
      if (el.getAttribute('role')) return false; // explicit non-banner role wins
      for (let p = el.parentElement; p; p = p.parentElement) if (scoped.has(p.tagName)) return false;
      return true;
    };
    return [...document.querySelectorAll('header,[role="banner"]')].filter(isBanner).length;
  });
  expect(banners, 'exactly one banner landmark').toBe(1);
}

/**
 * List semantics survive their styling.
 *
 * This lab has three such lists, all styled `list-style: none` — the sample
 * rows of P and the XOR steps in exhibit 1 (`ul.matrix-rows`), the comparison
 * pairs in exhibit 5 (`ul.pair-list`), and the "what this lab does NOT show"
 * inventory in exhibit 6 (`ul.not-built`). `list-style: none` is exactly the
 * declaration that makes Safari and VoiceOver DROP a list's implicit role, so
 * `dom.ts`'s `roleList()` compensates the documented way: an explicit
 * `role="list"` on the `<ul>` and `role="listitem"` on every child. Here,
 * unlike most of this fleet, an explicit role on a list is the fix rather
 * than the defect. What is asserted
 * is therefore the SHAPE of that fix: any explicit role on a `ul`/`ol` must be
 * `list` (any other value orphans every `<li>` under it), and a `role="list"`
 * must never sit on an empty element, because axe applies
 * `aria-required-children` to the explicit role and fails it the day the
 * pipeline renders with no stages. Roles can be assigned as JS properties in
 * an element-creation helper, so ask the DOM rather than grepping the source.
 */
export async function assertListSemantics(page: Page): Promise<void> {
  const broken = await page.$$eval('ul[role], ol[role]', (els) =>
    els
      .filter((e) => e.getAttribute('role') !== 'list' || e.children.length === 0)
      .map(
        (e) =>
          `${e.tagName.toLowerCase()}[role=${e.getAttribute('role')}] with ${e.children.length} children`
      )
  );
  expect(
    broken,
    'an explicit non-list role on a list deletes its semantics; an empty role="list" fails aria-required-children'
  ).toEqual([]);
}

/**
 * Shared setup. Runs before EVERY test that imports it, so an assertion here
 * fails all of them at once, under whatever name those tests carry.
 *
 * SO THIS FUNCTION ASSERTS STRUCTURE AND NEVER PRODUCT COPY. On 2026-09-26
 * crypto-lab-mceliece-gate changed one textarea's default string; its gate.ts
 * still asserted the old sentence, boot() threw, both axe runs failed, the
 * build job failed, the deploy was skipped, and deploy-sync reported the lab
 * stale. The step that went red was called "Accessibility gate", and four of
 * its six a11y tests had passed. For three days the live site served security
 * claims that main had already corrected, and the one red thing in sight named
 * the wrong subject.
 *
 * Structure: the control exists, the arrival panel is the one that ships,
 * counts, [hidden]/toBeEmpty on lazily-rendered panels, a default matching a
 * SHAPE. Copy — what a string SAYS — belongs in e2e/claims.spec.ts, where a
 * failure names copy as the subject.
 *
 * ONE THING HERE IS NOT A STRUCTURAL ASSERTION AND HAS TO BE: this lab
 * generates its key in a Web Worker, so the page's first paint is a set of
 * "generating…" placeholders and every panel renders its real content only
 * once that promise lands. A scan that ran before it would measure six
 * waiting states and report them perfectly accessible. `boot()` therefore
 * WAITS on a real completion signal — the key-ready status line — rather than
 * on a timeout, and then asserts the arrival evidence is present. That it
 * waits on text at all is a concession to the worker; what the text SAYS is
 * still claims.spec.ts's business, so the wait is on a stable substring and
 * the sentence around it is never asserted here.
 *
 * `test.use({ reducedMotion })` silently does nothing on Playwright 1.61.x, so
 * the emulation is applied imperatively BEFORE the navigation and then
 * *asserted* from inside the page.
 */
export async function boot(page: Page, theme: 'dark'): Promise<void> {
  // A click on a control that never becomes actionable otherwise burns the
  // whole test timeout and reports nothing useful. 30s turns that silent hang
  // into a named failure naming the locator — generous here because every
  // interaction waits on a worker that is doing real arithmetic.
  page.setDefaultTimeout(30_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The document pins its only supported theme before first paint. Do not use
  // addInitScript for localStorage here: Playwright also injects it into the
  // opaque-origin Python sandbox, where storage is intentionally unavailable.
  /* Not page.goto: a suite that navigates and starts asserting cannot
   * tell this lab's server from anyone else's. See e2e/identity.ts. */
  await assertThisLab(page, '.');
  expect(
    await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
    'reduced-motion emulation must actually be in effect'
  ).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await assertSingleBanner(page);

  // ── The worker finished, so what follows is the page and not its waiting
  //    state. Waiting on a real signal, never a timeout. ──────────────────
  await expect(page.locator('#key-status')).toContainText('Key ready', { timeout: 120_000 });

  await assertListSemantics(page);

  // ── The page really rendered ────────────────────────────────────────────
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('.tab-btn')).toHaveCount(7);

  // The shared skip link points at an id that exists. axe's skip-link rule is
  // best-practice, not WCAG-tagged, so `withTags` never runs it — a skip link
  // aimed at a missing element is exactly the kind of thing a green axe run
  // says nothing about.
  await expect(page.locator('a.cl-skip-link')).toHaveAttribute('href', '#app');
  await expect(page.locator('#app')).toHaveCount(1);

  // Dark is the only theme, so the page must carry no theme control at all —
  // not the shared bar's, which was removed, and not a lab-local one. The
  // shared CSS hides any lab toggle with `display:none !important`, which would
  // leave a dead-but-known element; asserting the count at zero catches the day
  // one is added without going through that list.
  await expect(
    page.locator('#theme-toggle, #themeToggle, .theme-toggle, .theme-toggle-btn, [data-theme-toggle]')
  ).toHaveCount(0);
  await expect(page.locator('#cl-theme-toggle')).toHaveCount(0);

  // ── The key bar's shipped defaults, as SHAPES ───────────────────────────
  // n and t are the two parameters every exhibit reads, and the whole lab's
  // arithmetic changes with them. Asserted as the values that ship, because a
  // changed default silently changes what every later assertion is about —
  // and asserted as values rather than as the sentences around them.
  await expect(page.locator('#n-select')).toHaveValue('4096');
  await expect(page.locator('#t-select')).toHaveValue('3');
  await expect(page.locator('#eta-range')).toHaveValue('5');
  await expect(page.locator('#generate-key')).toBeEnabled();

  // ── The arrival state: exhibit 1 active and already rendered ────────────
  // The other five panels are lazily rendered: hidden AND EMPTY until their
  // tab is first activated — asserted, because "empty" is this lab's tell
  // that a renderer threw (see `watchPageErrors`).
  await expect(page.locator('#panel-keys [data-verdict="pg-zero"]')).toBeVisible();
  await expect(page.locator('#panel-keys [data-verdict="row-sum"]')).toBeVisible();
  await expect(page.locator('#panel-keys .matrix-row')).not.toHaveCount(0);
  for (const id of ['detect', 'robust', 'randomness', 'weak', 'choose']) {
    await expect(page.locator(`#panel-${id}`)).toBeHidden();
    await expect(page.locator(`#panel-${id}`)).toBeEmpty();
  }

  // ── Disclosures ship shut ───────────────────────────────────────────────
  await expect(page.locator('#panel-keys details[open]')).toHaveCount(0);

  await settle(page);
  await expectNotBlank(page, `${theme} first paint`);
}

/**
 * Assert the page does not require horizontal scrolling.
 *
 * WCAG 1.4.10 (Reflow, AA). axe has no rule for this at all. This lab's long
 * values are hex previews and comparison lines — every `.field-value` and
 * `.matrix-row-cols` relies on `overflow-wrap: anywhere` instead of a scroll
 * region, the `.two-up` grid collapses to one column at 760px, and the data
 * tables are each inside their own `.scroll-x` region so a seven-column table
 * scrolls itself rather than the document. The shapes at risk are a new
 * unwrapped `<code>` run, a grid item whose automatic minimum size is the
 * min-content of a long line, and a table that escapes its scroller. At 380px
 * that is precisely what this check exists to catch.
 */
export async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    if (doc.scrollWidth <= doc.clientWidth) return null;

    // Only elements that actually push the DOCUMENT sideways are culprits. A
    // wide box inside an `overflow: auto` wrapper has a huge bounding rect but
    // is clipped by its scroller and contributes nothing to the document's
    // scroll width — naming it sends you off fixing the wrong element.
    const clipped = (el: Element): boolean => {
      // An absolutely positioned box is clipped by its CONTAINING BLOCK, not by
      // the nearest scroller, so skip ancestors that do not establish one.
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed') return false;
      let needPositioned = pos === 'absolute';
      let n = el.parentElement;
      while (n && n !== doc) {
        const style = getComputedStyle(n);
        if (needPositioned) {
          if (
            style.position === 'static' &&
            style.transform === 'none' &&
            style.filter === 'none' &&
            style.perspective === 'none' &&
            !style.contain.includes('paint') &&
            !style.contain.includes('layout')
          ) {
            n = n.parentElement;
            continue;
          }
          needPositioned = false;
        }
        const ox = style.overflowX;
        if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return true;
        n = n.parentElement;
      }
      return false;
    };

    const over = Array.from(document.querySelectorAll('body *'))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter((x) => x.r.width > 0 && x.r.right > doc.clientWidth + 1)
      .sort((a, b) => b.r.right - a.r.right);
    const widest = over.filter((x) => !clipped(x.el))[0] ?? over[0];
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      widest: widest
        ? `${clipped(widest.el) ? '[clipped] ' : ''}${widest.el.tagName.toLowerCase()}${widest.el.id ? '#' + widest.el.id : ''}` +
          `${widest.el.getAttribute('class') ? '.' + widest.el.getAttribute('class')!.trim().split(/\s+/).join('.') : ''}` +
          ` @${Math.round(widest.r.width)}px right=${Math.round(widest.r.right)}`
        : '(none identified)',
    };
  });
  expect(overflow, `page must not scroll horizontally in state: ${label}`).toBeNull();
}

/**
 * Every scrolling container must be operable from the keyboard (WCAG 2.1.1).
 * If it holds no focusable content it needs `tabindex="0"`, so it becomes a
 * focus target arrow keys can then scroll.
 *
 * This lab SHIPS scrollers, so the assertion bites here rather than standing
 * by: every data table is wrapped by `dom.ts`'s `table()` in a `.scroll-x`
 * region, and at phone width several of them really do scroll. `table()`
 * gives each one `tabindex="0"`, a `role="region"` and an `aria-label` for
 * exactly this reason — a scroller born without a keyboard route is invisible
 * to axe, and a table built by hand rather than through that helper is how
 * one would arrive.
 */
export async function expectScrollersReachable(page: Page, label: string): Promise<void> {
  const unreachable = await page.evaluate(() => {
    const FOCUSABLE = 'a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])';
    return Array.from(document.querySelectorAll<HTMLElement>('body *'))
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      .filter((el) => {
        const cs = getComputedStyle(el);
        return ['auto', 'scroll'].includes(cs.overflowX) || ['auto', 'scroll'].includes(cs.overflowY);
      })
      .filter((el) => el.tabIndex < 0 && !el.querySelector(FOCUSABLE))
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').trim()}` +
          ` (${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight})`
      );
  });
  expect(
    Array.from(new Set(unreachable)),
    `scrolling regions with no keyboard route in state: ${label}`
  ).toEqual([]);
}

/**
 * Nothing may be focusable while it paints nothing (WCAG 2.4.3 / 2.4.7).
 *
 * `opacity: 0` with `pointer-events: none` is NOT hiding: the element keeps
 * `tabIndex: 0`, so a keyboard reader tabs to a control that is not on screen
 * and the focus ring lands nowhere. `display: none` and `visibility: hidden`
 * DO remove an element from the tab order, so those are skipped rather than
 * flagged — the failure is specifically the invisible-but-tabbable pair. The
 * `hidden` tabpanels here take the `display: none` route, which is why five
 * panels' worth of buttons are legitimately absent from the tab order.
 *
 * Off-screen-but-focusable is the WCAG-sanctioned skip-link idiom and is
 * deliberately not flagged: the shared skip link parks at `top:-3rem` with
 * full opacity and slides in on focus. The drive scans it focused.
 */
export async function expectNoInvisibleFocusTargets(page: Page, label: string): Promise<void> {
  const bad = await page.evaluate(() => {
    const FOCUSABLE = 'a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])';
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE))) {
      if (el.tabIndex < 0) continue;
      // display:none / visibility:hidden already remove it from the tab order.
      if (!el.checkVisibility?.({ checkVisibilityCSS: true })) continue;
      let effective = 1;
      for (let n: Element | null = el; n; n = n.parentElement) {
        effective *= parseFloat(getComputedStyle(n).opacity);
      }
      const r = el.getBoundingClientRect();
      if (effective !== 0 && r.width > 0 && r.height > 0) continue;
      // Confirm it really is reachable rather than inferring it.
      const before = document.activeElement;
      el.focus();
      const took = document.activeElement === el;
      (before as HTMLElement | null)?.focus?.();
      if (took) {
        out.push(
          `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${(el.getAttribute('class') ?? '').trim()}` +
            ` (opacity ${effective}, ${Math.round(r.width)}x${Math.round(r.height)})`
        );
      }
    }
    return Array.from(new Set(out));
  });
  expect(bad, `focusable elements that paint nothing in state: ${label}`).toEqual([]);
}

/**
 * When `A11Y_COLLECT` is set, `scan` records failures instead of throwing.
 *
 * A strict gate reports the first failing assertion in the first failing state
 * and stops, so a page with defects in several states needs one full run per
 * defect to enumerate them. The collection pass turns that into a single run.
 * It is a debugging aid only: `A11Y_COLLECT` is never set in CI, and a run
 * with it set prints every finding as it happens and then fails at the end, so
 * a green collection run cannot be mistaken for a green gate.
 */
const COLLECTING = !!process.env.A11Y_COLLECT;
const collected: string[] = [];

function record(entry: string): void {
  collected.push(entry);
  // Printed as it happens, not only at the end: a hard assertion later in the
  // drive would otherwise abort the test before anything collected so far was
  // ever shown.
  console.log(`\n[A11Y_COLLECT #${collected.length}] ${entry}`);
}

export function softExpect(actual: unknown, message: string, expected: unknown): void {
  if (!COLLECTING) {
    expect(actual, message).toEqual(expected);
    return;
  }
  try {
    expect(actual, message).toEqual(expected);
  } catch {
    record(`${message}\n  ${JSON.stringify(actual, null, 2)}`);
  }
}

/**
 * Fail the test if the collection pass recorded anything. Without this a
 * collection run would end green, and a green collection run is
 * indistinguishable from a green gate — which is the exact confusion the whole
 * exercise exists to remove.
 */
export function reportCollected(): void {
  if (!COLLECTING) return;
  expect(collected, `A11Y_COLLECT recorded ${collected.length} failure(s)`).toEqual([]);
}

async function soft(fn: () => Promise<void>): Promise<void> {
  if (!COLLECTING) return fn();
  try {
    await fn();
  } catch (e) {
    // Generous, not 900: a truncated oracle dump is how a second and third
    // finding in the same state get missed on a collection pass.
    record(String(e).slice(0, 6000));
  }
}

/**
 * WCAG 1.4.11 and generated content, ratcheted against a per-repo baseline.
 *
 * Neither class has ANY other oracle: axe has no rule for non-text contrast,
 * and the arithmetic text walk cannot reach a control's boundary or a
 * `::before` glyph, because a pseudo-element is not an element and owns no
 * text node.
 *
 * IT IS CALLED FROM `scan()`, deliberately and not by accident. Fleet-wide
 * this oracle had been called from inside a soft wrapper AFTER its
 * `if (!COLLECTING) return` guard — so in a strict run, which is every run in
 * CI and every run anyone reads as a pass, the guard returned first and
 * `nontext.ts` never executed at all. Thirteen repos certified themselves
 * clean on an oracle that had never looked. Calling it here means it runs at
 * every driven state, including `:hover`, and this repo's baseline was
 * captured by that live path.
 *
 * A check that merely logs is not a gate, so it ratchets: anything NOT in the
 * baseline fails, anything in the baseline that got WORSE fails, and anything
 * in the baseline that has been FIXED fails until its entry is deleted. That
 * last rule is what stops the allowlist becoming a permanent exemption.
 */
const nonTextSeen = new Set<string>();

export async function expectNoNewNonTextFailures(page: Page, label: string): Promise<void> {
  const found = await auditNonText(page);
  // Capture mode: emit every finding and assert nothing, so a baseline can be
  // generated by the SAME path that checks it.
  if (process.env.NT_BASELINE_CAPTURE) {
    for (const f of found) {
      console.log(`NTCAP|${f.kind}|${f.selector}|${f.ratio}|${f.required}|${/POSITIONED/.test(f.detail)}`);
    }
    return;
  }
  const problems: string[] = [];
  for (const f of found) {
    const key = `${f.kind}|${f.selector}`;
    nonTextSeen.add(key);
    const base = NONTEXT_BASELINE[key];
    if (!base) {
      problems.push(`NEW ${f.ratio}:1 (needs ${f.required}:1) [${f.kind}] ${f.selector} — ${f.detail}`);
    } else if (f.ratio < base.ratio - 0.01) {
      problems.push(`WORSE ${f.selector}: ${f.ratio}:1, baseline recorded ${base.ratio}:1`);
    }
  }
  expect(problems, `new or worsened non-text contrast in state: ${label}`).toEqual([]);
}

/**
 * Fail if a baselined finding never appeared during the whole drive.
 *
 * It has either been fixed — in which case delete the entry, which is the
 * point — or the drive stopped reaching the state that shows it, which is a
 * coverage regression worth knowing about. Call once, after `driveAllStates`.
 */
export function expectBaselineNotStale(): void {
  const unseen = Object.keys(NONTEXT_BASELINE).filter((k) => !nonTextSeen.has(k));
  expect(
    unseen,
    'baselined non-text findings that no longer appear — delete them from nontext-baseline.ts (or restore the drive state that showed them)'
  ).toEqual([]);
}

/**
 * Scan the page as it currently stands.
 *
 * Nine assertions, because axe's `violations` array alone is not a complete
 * oracle:
 *
 *  - reduced-motion end state — see `expectNotBlank`.
 *  - `violations` — the usual WCAG A/AA rule failures, plus four landmark
 *    best-practice rules `withTags` does not run on its own.
 *  - `incomplete` — axe's "could not decide" bucket, which never reaches the
 *    violations array. The one rule id allowed to remain incomplete is
 *    `color-contrast`, and only because the next assertion computes those
 *    ratios arithmetically — which matters here because the surfaces carrying
 *    this lab's meaning are `color-mix()` fills axe cannot resolve: every
 *    verdict tone, all three pill states, the danger/caveat/scope callouts,
 *    the learner-check tint, the marked table row, the hero aside and the
 *    shared bar's ink. Everything
 *    else in that bucket is a real result axe simply could not finish —
 *    including `aria-prohibited-attr`, which is where an `aria-label` on a
 *    role-less element hides. This page leans on getting that right: the key
 *    bar's parameter cluster, every learner-check option row and every
 *    `.scroll-x` table region pair their labels with a `role`. Drop any of
 *    those roles and the label is silently discarded.
 *  - arithmetic contrast — composite-aware WCAG 1.4.3 over every text node.
 *  - the same walk over `aria-hidden` content with the exemption lifted —
 *    SC 1.4.3 is about what a reader SEES; see `contrast.ts` for what this
 *    lab hides and why it is measured anyway.
 *  - non-text contrast and generated content — SC 1.4.11, ratcheted; see
 *    `expectNoNewNonTextFailures`. This is the only oracle that judges a
 *    control's boundary against the surface OUTSIDE it.
 *  - keyboard reachability of scrolling regions — WCAG 2.1.1.
 *  - no focusable element that paints nothing — WCAG 2.4.3/2.4.7.
 *  - reflow — WCAG 1.4.10, which axe has no rule for at all.
 */
export async function scan(page: Page, label: string): Promise<void> {
  await settle(page);
  await expectNotBlank(page, label);
  // TWO axe runs, deliberately, and this is not a style choice.
  //
  // `AxeBuilder.withTags()` and `AxeBuilder.withRules()` both write the same
  // `options.runOnly` field, so the second call SILENTLY REPLACES the first —
  // the axe-core/playwright source says so in as many words on `withRules`
  // ("Cannot be used with AxeBuilder#withTags"). Chained as
  // `.withTags(TAGS).withRules([...4 landmark rules])`, axe runs those FOUR
  // best-practice rules and NOT ONE WCAG RULE, while a green result reads
  // exactly like a full A/AA pass. For scale, `withTags(TAGS)` selects 69 of
  // axe-core 4.12's 105 rule definitions; the chained form executes 4.
  //
  // The landmark four are still wanted because they are best-practice rather
  // than WCAG-tagged, so `withTags` alone does not reach them — and this page
  // has the shape they catch: a sticky `<header role="banner">` above a
  // `<div id="app">` holding an `<aside class="cl-hero-why">`, two `<nav>`s
  // (the shared actions and the tablist wrapper), one `<main>` and a footer.
  const wcag = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const landmarks = await new AxeBuilder({ page })
    .withRules([
      'landmark-no-duplicate-banner',
      'landmark-unique',
      'landmark-one-main',
      'landmark-complementary-is-top-level',
    ])
    .analyze();
  const results = {
    violations: [...wcag.violations, ...landmarks.violations],
    incomplete: [...wcag.incomplete, ...landmarks.incomplete],
  };

  const violations = results.violations.map((v) => ({
    state: label,
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 8),
  }));
  softExpect(violations, `axe violations in state: ${label}`, []);

  // The `incomplete` bucket is asserted, not skimmed. `aria-prohibited-attr`
  // and `aria-required-children` appear ONLY here — never in `violations` — so
  // a gate that ignores this bucket cannot see either. Only `color-contrast`
  // is allowed to remain, and only because the arithmetic walk below judges
  // those ratios for real; no other rule is filtered out.
  const unexplainedIncomplete = results.incomplete
    .filter((v) => v.id !== 'color-contrast')
    .map((v) => ({
      state: label,
      id: v.id,
      nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 8),
    }));
  softExpect(unexplainedIncomplete, `axe incomplete results in state: ${label}`, []);

  const contrast = Array.from(new Set(formatContrastFailures(await auditContrast(page))));
  softExpect(contrast, `measured contrast failures in state: ${label}`, []);

  // axe's `label` rule accepts a bare `placeholder` as an accessible name, so a
  // deleted label can leave this gate green. See `control-names.ts`.
  const unnamed = formatControlNameFailures(await auditControlNames(page));
  softExpect(unnamed, `form controls named only by placeholder/title in state: ${label}`, []);

  // The aria-hidden walk, exemption lifted — axe skips this text entirely and
  // the default walk honours the same boundary, so this second call is the
  // ONLY thing that ever measures it. See `contrast.ts` for the inventory.
  const hiddenContrast = Array.from(
    new Set(
      formatContrastFailures(
        await auditContrast(page, '[aria-hidden="true"], [aria-hidden="true"] *', true)
      )
    )
  );
  softExpect(hiddenContrast, `measured aria-hidden contrast failures in state: ${label}`, []);

  await soft(() => expectNoNewNonTextFailures(page, label));
  await soft(() => expectScrollersReachable(page, label));
  await soft(() => expectNoInvisibleFocusTargets(page, label));
  await soft(() => expectNoHorizontalOverflow(page, label));
}

// ── The drive ───────────────────────────────────────────────────────────────

/** Switch to a tab by clicking it, and prove the switch happened. */
async function openTab(page: Page, name: RegExp, panelId: string): Promise<void> {
  await page.getByRole('tab', { name }).click();
  await expect(page.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator(panelId)).toBeVisible();
  await expect(page.locator(panelId)).not.toBeEmpty();
}

/** Wait for the worker to hand back a key, rather than for a duration. */
async function waitForKey(page: Page): Promise<void> {
  await expect(page.locator('#key-status')).toContainText('Key ready', { timeout: 120_000 });
}

/**
 * Wait for a trial run to finish: the Run button re-enables when the worker's
 * promise settles, whether it resolved or was cancelled.
 */
async function waitForRun(page: Page, id: string): Promise<void> {
  await expect(page.locator(`#${id}-run`)).toBeEnabled({ timeout: 120_000 });
}

/**
 * Drive the lab through the states that render content, scanning each.
 *
 * Six things shape this drive:
 *
 *  - THE ARRIVAL STATE IS SCANNED FIRST, exactly as a reader gets it: exhibit
 *    1 active with its key already verified, five panels hidden and
 *    unrendered, every disclosure shut.
 *
 *  - EVERY PANEL IS RENDERED LAZILY, so a tab that is never clicked is a
 *    panel that is never even IN the DOM. Each of the six is activated
 *    through its real tab button and scanned in its own driven states.
 *
 *  - NOTHING WAITS ON A DURATION. This lab's key generation and trial runs
 *    happen in a worker, so every wait here is on a real completion signal —
 *    the key-ready status line, a Run button re-enabling, a verdict marker
 *    appearing. A `waitForTimeout` would be the scan race the retired fleet
 *    gate shipped: axe scanning an empty container and passing having checked
 *    nothing.
 *
 *  - THE REFUSAL AND NO-VERDICT STATES ARE DRIVEN, not just the happy path.
 *    The distinguisher has three ways to decline — no repeated rows, too few
 *    comparisons, and an honest "not distinguished from noise" — and at
 *    t = 8, n = 8192 the first two are reachable through the real controls.
 *    So is the retirement notice, which only appears after a measured result
 *    has been invalidated by a parameter change. None of those had ever been
 *    scanned in the lab this gate was copied from, because none of them
 *    existed there.
 *
 *  - HOVER IS A STATE, AND IT PERSISTS AFTER A CLICK. `:hover` stays on the
 *    element under the pointer after `page.click()` resolves, so it is the
 *    state a reader occupies the instant after pressing Run — and
 *    `.tab-btn:hover` and `.cl-btn:hover` both repaint their fill. It is
 *    scanned explicitly.
 *
 *  - THE HISTOGRAM IS SCANNED BOTH WAYS. `.hist-bar` is a bare div with a
 *    fill and no text, which is a 1.4.11 case; the `<details>` beside it holds
 *    the same bins as a table, which is the text alternative. Both are driven,
 *    because an alternative nobody opens is an alternative nobody has
 *    measured.
 */
export async function driveAllStates(page: Page, theme: string): Promise<void> {
  const scanAt = (s: string): Promise<void> => scan(page, `${theme} / ${s}`);

  await scanAt('arrival: exhibit 1 with a verified key, five panels unrendered, disclosures shut');

  // ── The shared skip link, focused ───────────────────────────────────────
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Tab');
  await expect(page.locator('a.cl-skip-link')).toBeFocused();
  await scanAt('the shared skip link focused, slid in from top:-3rem');

  // ── Exhibit 1: Keys ─────────────────────────────────────────────────────
  await page.locator('#panel-keys details.learner-check > summary').click();
  await expect(page.locator('#panel-keys details.learner-check[open]')).toHaveCount(1);
  await scanAt('Keys: the quick check opened, no answer chosen');

  // The wrong answer before the right one, so BOTH pills get scanned.
  await page.locator('#panel-keys .check-opt').first().click();
  await expect(page.locator('#panel-keys .pill-bad')).toBeVisible();
  await scanAt('Keys: quick check answered wrong — the Not quite pill');

  await page.locator('#panel-keys .check-opt').last().click();
  await expect(page.locator('#panel-keys .pill-ok')).toBeVisible();
  await scanAt('Keys: quick check answered right — the Correct pill');

  // ── Exhibit 2: Encode & detect ──────────────────────────────────────────
  await openTab(page, /Encode & detect/, '#panel-detect');
  await expect(page.locator('[data-verdict="codeword-verdict"]')).toBeVisible();
  await expect(page.locator('[data-verdict="random-verdict"]')).toBeVisible();
  await scanAt('Detect: a codeword accepted and a random string rejected, side by side');

  await page.locator('#new-sample').click();
  await expect(page.locator('[data-verdict="codeword-verdict"]')).toBeVisible();
  await scanAt('Detect: a freshly drawn pair, the Draw button still hovered');

  await page.locator('#detect-run').click();
  await waitForRun(page, 'detect');
  await expect(page.locator('#panel-detect [data-claim="trial-prediction"]')).toBeVisible();
  await scanAt('Detect: 300 trials of each, counted and tabled');

  // ── Exhibit 3: Robustness ───────────────────────────────────────────────
  // The panel auto-runs once on first open, so the histogram is present
  // without a click — and that first run is itself a state worth scanning.
  await openTab(page, /Robustness/, '#panel-robust');
  await waitForRun(page, 'robust');
  await expect(page.locator('#panel-robust .hist-bar').first()).toBeVisible();
  await scanAt('Robustness: the automatic first run, histogram painted');

  await page.locator('#panel-robust details.disclosure > summary').click();
  await expect(page.locator('#panel-robust details.disclosure[open]')).toHaveCount(1);
  await scanAt('Robustness: the histogram’s table alternative opened');

  // Moving the slider retires the counts — a state that only exists after a
  // measurement has been invalidated, and the only place `.evidence-retired`
  // paints.
  await page.locator('#delta-range').fill('22');
  await expect(page.locator('#panel-robust .evidence-retired')).toBeVisible();
  await scanAt('Robustness: δ raised, the previous counts retired');

  await page.locator('#robust-run').click();
  await waitForRun(page, 'robust');
  await expect(page.locator('[data-verdict="robust-verdict"]')).toBeVisible();
  await scanAt('Robustness: re-run at δ = 0.22, where most codewords no longer decode');

  // ── Exhibit 4: Does it look random? ─────────────────────────────────────
  await openTab(page, /Does it look random/, '#panel-randomness');
  await expect(page.locator('[data-verdict="randomness-verdict"]')).toBeVisible();
  await scanAt('Randomness: both tests on both strings');

  await page.locator('#rerun-randomness').click();
  await expect(page.locator('[data-verdict="randomness-verdict"]')).toBeVisible();
  await scanAt('Randomness: fresh strings, re-tested, the button still hovered');

  await page.locator('#panel-randomness details.learner-check > summary').click();
  await page.locator('#panel-randomness .check-opt').nth(1).click();
  await expect(page.locator('#panel-randomness .pill-ok')).toBeVisible();
  await scanAt('Randomness: quick check answered');

  // ── Exhibit 5: the attack, and the negative claim ───────────────────────
  await openTab(page, /The public key gives it away/, '#panel-weak');
  await expect(page.locator('[data-verdict="negative-claim"]')).toBeVisible();
  await expect(page.locator('[data-verdict="dist-codeword-verdict"]')).toBeVisible();
  await scanAt('Attack: the negative-claim state — everything green and the key tells them apart');

  await page.locator('#weak-run').click();
  await waitForRun(page, 'weak');
  await expect(page.locator('#panel-weak [data-claim="weak-trials-prediction"]')).toBeVisible();
  await scanAt('Attack: the distinguisher over 300 of each');

  // ── The refusal states, reached through the real controls ───────────────
  // n = 8192 with t = 8 is the corner where C(k, t-1) finally outruns r, so
  // a key there usually has NO repeated rows — and when it has a handful, the
  // comparison floor refuses a verdict instead of claiming one. Either way
  // the panel paints a state the happy path never reaches.
  // The retirement notice is asserted after the FIRST change and before the
  // second, because that is how it behaves: each change clears the panel and
  // the notice is re-posted only while a result from the previous parameters
  // is the thing being retired. Asserting it after two changes would be
  // asserting that a retired notice is itself never retired.
  await page.locator('#n-select').selectOption('8192');
  await waitForKey(page);
  await expect(page.locator('#panel-weak .evidence-retired')).toBeVisible();
  await scanAt('Attack: the retirement notice, after the key changed under a measured result');

  await page.locator('#t-select').selectOption('8');
  await waitForKey(page);
  await expect(page.locator('[data-verdict="negative-claim-unmet"]')).toBeVisible();
  await scanAt('Attack: n = 8192, t = 8 — the distinguisher declines to claim anything');

  await page.locator('#weak-run').click();
  await waitForRun(page, 'weak');
  await scanAt('Attack: 300 of each on a key the attack cannot touch');

  // ── Exhibit 6: Choosing t ───────────────────────────────────────────────
  await openTab(page, /Choosing t/, '#panel-choose');
  await expect(page.locator('#panel-choose table.data')).toHaveCount(2);
  await scanAt('Choosing t: both tables at n = 8192');

  await page.locator('#panel-choose details.learner-check > summary').click();
  await page.locator('#panel-choose .check-opt').first().click();
  await expect(page.locator('#panel-choose .pill-bad')).toBeVisible();
  await scanAt('Choosing t: quick check answered wrong');

  // ── Back to the shipped parameters, and the error-free path through the
  //    key bar's other controls ─────────────────────────────────────────────
  await page.locator('#n-select').selectOption('4096');
  await waitForKey(page);
  await page.locator('#eta-range').fill('0');
  await page.locator('#eta-range').dispatchEvent('change');
  // NOT waitForKey: an η change does not resample the key, so the status line
  // reports the same-key path instead of "Key ready". Waiting on the wrong
  // signal here is how a drive ends up asserting that η silently regenerates.
  await expect(page.locator('#key-status')).toContainText('unchanged', { timeout: 120_000 });
  await scanAt('Key bar: η set to 0 on the SAME key — the same-key notice');

  await page.locator('#generate-key').click();
  await waitForKey(page);
  await scanAt('Key bar: a freshly generated key, the Generate button still hovered');

  // ── Hover, which persists after a click ─────────────────────────────────
  await page.getByRole('tab', { name: /Keys/ }).hover();
  await scanAt('an inactive tab hovered — its surface-2 fill repainted');

  await page.locator('.cl-topbar .cl-btn').first().hover();
  await scanAt('a shared top bar control hovered');

  // ── Focus rings on the controls that take them ──────────────────────────
  await page.locator('#t-select').focus();
  await expect(page.locator('#t-select')).toBeFocused();
  await scanAt('the t select focused, showing its focus-visible outline');

  await page.locator('#eta-range').focus();
  await scanAt('the η slider focused');

  await page.getByRole('tab', { name: /Choosing t/ }).focus();
  await scanAt('the active tab focused');

  // ── Challenge: real Python completion and fail-closed error ─────────────
  // The shared shell itself is fleet-tested once; this drive proves that this
  // lab's contract and oracle stay accessible at both gate viewports.
  await openTab(page, /Challenge/, '#challenge');
  await page.locator('#student-code').fill(
    'def adversary(oracle) -> int:\n    oracle.challenge(None)\n    return 0\n',
  );
  await page.locator('#student-trials').fill('10');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 180_000 });
  await scanAt('Challenge: Python experiment complete');

  await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    return 2\n');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 180_000 });
  await scanAt('Challenge: wrong return type fails closed');
}
