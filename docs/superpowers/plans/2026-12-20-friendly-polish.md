# Friendly Polish and Interactive Loading Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make OCR Studio feel welcoming and alive through motion, tactile feedback and interactive loading, without changing any behavior.

**Architecture:** Pure CSS transform/opacity animations plus small conditional elements in existing Svelte components. No new dependencies, no layout restructuring. Everything disabled under prefers-reduced-motion.

**Tech Stack:** Svelte 5, TypeScript, Vite, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-20-friendly-polish-design.md`

## Global Constraints

- No em dashes or semicolons in any new user-facing copy or generated output.
- No new dependencies. No new fonts or colors. No changes to OCR, privacy, offline, history, updates or exports.
- Animations use only transform and opacity. Touch targets stay at least 40px.
- All decorative animation must be disabled inside `@media (prefers-reduced-motion: reduce)`.
- Test assertions must not depend on exact animation timing beyond the documented waits.
- Verification commands: `npm run check`, `npm run unit`, `npm run build`, `npm run e2e -- --workers=2` all green at the end of every task.

## Review Focus

1. Reduced motion users: every animation must collapse to instant or hidden, verified by emulation, not just code inspection.
2. Fast WebGPU extraction: scanline and shimmer visibility windows are short. Tests must use several images or the model-loading phase, never assume multi-second single-image runs.
3. The `.file` rows are buttons inside a virtualized list: transforms or animation must not break row height (fixed 68px) or keyboard navigation.
4. Copy feedback swap must not change button width enough to shift layout: reserve width with min-width on the copy button.
5. First-run model loading on slow connections can take minutes: rotating reassurance must never promise a time.

---

### Task 1: Motion foundation, entrance and tactile buttons

**Files:**
- Modify: `src/app.css`
- Test: `tests/polish.spec.ts` (create)

**Interfaces:**
- Produces: CSS keyframes `rise`, `press` behavior on all buttons, `@media (prefers-reduced-motion: reduce)` block disabling every animation and transition added in this plan. Later tasks rely on these patterns.

- [ ] **Step 1: Write the failing test**

Create `tests/polish.spec.ts` mirroring the setup style of `tests/imports.spec.ts` (read it first). Tests:

```ts
test('landing entrance animates and respects reduced motion', async ({ page }) => {
  await page.goto('/')
  const drop = page.locator('.drop')
  await expect(drop).toBeVisible()
  const name = await drop.evaluate(el => getComputedStyle(el).animationName)
  expect(name).not.toBe('none')
})

test('reduced motion disables entrance animation', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  await page.goto('/')
  const drop = page.locator('.drop')
  const name = await drop.evaluate(el => getComputedStyle(el).animationName)
  expect(name).toBe('none')
  await context.close()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run e2e -- tests/polish.spec.ts --workers=1`
Expected: FAIL, animationName is `none` in the first test.

- [ ] **Step 3: Implement the foundation in `src/app.css`**

- Add `@keyframes rise` from `opacity: 0; transform: translateY(18px)` to `opacity: 1; transform: none`.
- Apply `animation: rise .45s ease-out both` to `header`, `.workspace > h1`, `.intro`, `.drop`, `.notes` with staggered `animation-delay` 0ms, 60ms, 120ms, 180ms, 240ms.
- Buttons: extend the existing `button` transition with `transform .12s, box-shadow .12s`. Add `button:hover:not(:disabled) { transform: translateY(-1px) }` and `button:active:not(:disabled) { transform: translateY(1px) scale(.98) }`. Exclude `.file` rows from the hover lift (`.file` keeps its own treatment, rows must stay 68px).
- Progress smoothing: `progress::-webkit-progress-value { transition: width .3s ease }`.
- Sample arrow nudge: `.sample:hover:not(:disabled) svg { transform: translateX(3px) }` with `transition: transform .15s` on `.sample svg`.
- Add the reduced-motion block:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run e2e -- tests/polish.spec.ts --workers=1`
Expected: PASS both tests. Also run `npm run check` and `npm run unit` green.

- [ ] **Step 5: Commit**

```bash
git add src/app.css tests/polish.spec.ts
git commit -m "feat: animate entrance and button feedback"
```

---

### Task 2: Drop zone scan sweep and illustration tilt

**Files:**
- Modify: `src/ui/Import.svelte`
- Modify: `src/app.css`
- Test: `tests/polish.spec.ts`

**Interfaces:**
- Consumes: `rise` foundation and reduced-motion guard from Task 1.
- Produces: `.scanbeam` element rendered inside `.drop` only while `dragging`; CSS class hooks `.drop.dragging` and `.drop.dragging .illustration`.

- [ ] **Step 1: Write the failing test**

```ts
test('dragging over the drop zone shows the scan beam', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.scanbeam')).toHaveCount(0)
  await page.locator('.drop').dispatchEvent('dragover')
  await expect(page.locator('.scanbeam')).toBeVisible()
  const tilt = await page.locator('.illustration').evaluate(el => getComputedStyle(el).transform)
  expect(tilt).not.toBe('none')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run e2e -- tests/polish.spec.ts --workers=1`
Expected: FAIL, no `.scanbeam` element.

- [ ] **Step 3: Implement**

In `src/ui/Import.svelte`, inside the `.drop` section after `<Illustration />`:

```svelte
{#if dragging}<div class="scanbeam" aria-hidden="true"></div>{/if}
```

In `src/app.css`:

- `.scanbeam`: position absolute, inset-inline 24px, height 3px, border-radius 2px, background linear-gradient orange (use `--accent` with transparency), box-shadow soft orange glow, `animation: sweep 1.6s ease-in-out infinite`, pointer-events none, z-index above dots.
- `@keyframes sweep`: translateY from top of card to bottom and back (use `top` keyframes or translateY with a large offset, pick one reasonable approach).
- `.drop.dragging`: `transform: translateY(-4px)` plus transition on `.drop` for transform and background, border glow on `.drop.dragging::after` using `--accent` instead of `--pine`.
- `.drop.dragging .illustration`: `transform: rotate(-2deg) scale(1.03)` with `transition: transform .25s` on `.illustration`.
- `.drop` itself must not jump on hover: only the dragging state transforms.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run e2e -- tests/polish.spec.ts --workers=1`
Expected: PASS. Run `npm run check` green.

- [ ] **Step 5: Commit**

```bash
git add src/ui/Import.svelte src/app.css tests/polish.spec.ts
git commit -m "feat: react to dragged images with a scan sweep"
```

---

### Task 3: File row entrance, done check pop and processing shimmer

**Files:**
- Modify: `src/ui/FileList.svelte`
- Modify: `src/app.css`
- Test: `tests/polish.spec.ts`

**Interfaces:**
- Consumes: foundation from Task 1.
- Produces: `.done-check` svg inside `.file` rows when `item.state === 'done'`; `.file.processing` class binding when `item.state === 'running'`.

- [ ] **Step 1: Write the failing test**

```ts
test('finishing an image pops a check and running rows shimmer', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await page.getByRole('button', { name: 'Start extraction' }).click()
  await expect(page.locator('.file.processing').first()).toBeAttached({ timeout: 15000 }).catch(() => {})
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello\n日本語\nIndonesia', { timeout: 90000 })
  await expect(page.locator('.done-check').first()).toBeVisible()
})
```

Note: the intermediate `.file.processing` assertion is a best-effort catch because extraction can be fast. The `.done-check` assertion is mandatory. If the processing assertion flakes in practice, drop it and keep only the mandatory one, recording the decision in the commit message.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run e2e -- tests/polish.spec.ts --workers=1`
Expected: FAIL, no `.done-check`.

- [ ] **Step 3: Implement**

In `src/ui/FileList.svelte`:

- Add class binding on the row button: `class={['file', { processing: item.state === 'running' }]}`.
- Inside the row `<small>` line, before the status text, render when done:

```svelte
{#if item.state === 'done'}
  <svg class="done-check" width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4 12.5l5 5L20 6.5" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
{/if}
```

In `src/app.css`:

- `.file` entrance: `animation: rise .3s ease-out both` (reuses Task 1 keyframes).
- `.file:hover` lift: `transform: translateY(-1px)` with `transition: transform .15s` on `.file`. Transforms do not affect layout, so the fixed 68px row height and virtualization math stay exact.
- `.done-check`: inline-block, color `--pine` or a green within the existing palette (`#286751` is already used for polygon strokes, reuse it), vertical-align middle, margin-right 3px, `animation: pop .35s ease-out` with `@keyframes pop` scaling 0 to 1 with slight overshoot (scale 1.25 at 60%).
- `.file.processing`: shimmering background using a subtle animated gradient sweep (`@keyframes shimmer` moving background-position), colors derived from `--wash` and white only. Must not change row height or layout.
- Selection behavior and fixed 68px row height unchanged.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run e2e -- tests/polish.spec.ts --workers=1`
Expected: PASS. Run `npm run check` and `npm run unit` green.

- [ ] **Step 5: Commit**

```bash
git add src/ui/FileList.svelte src/app.css tests/polish.spec.ts
git commit -m "feat: celebrate finished rows and shimmer running ones"
```

---

### Task 4: Copy feedback inside the button

**Files:**
- Modify: `src/ui/ResultActions.svelte`
- Modify: `src/app.css`
- Modify: `tests/actions.spec.ts`
- Test: `tests/polish.spec.ts`

**Interfaces:**
- Consumes: existing `copied` state and 2000ms timer in `ResultActions.svelte`.
- Produces: copy button content swaps to check icon plus `Copied` or `Copied all` while `copied` is true. The `aria-live` small remains in the DOM for screen readers but becomes visually hidden.

- [ ] **Step 1: Write the failing test**

In `tests/polish.spec.ts`:

```ts
test('copy button confirms in place then reverts', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await page.getByRole('button', { name: 'Start extraction' }).click()
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello\n日本語\nIndonesia', { timeout: 90000 })
  const copy = page.getByRole('button', { name: 'Copy', exact: true })
  await copy.click()
  await expect(page.getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
  await expect(copy).toBeVisible({ timeout: 5000 })
})
```

Note clipboard permissions: mirror whatever `tests/actions.spec.ts` does to grant clipboard access (read it first).

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run e2e -- tests/polish.spec.ts --workers=1`
Expected: FAIL, no `Copied` button.

- [ ] **Step 3: Implement**

In `src/ui/ResultActions.svelte`:

- Copy button content becomes conditional: when `copied`, render a check svg (same path as Task 3) plus text `Copied` or `Copied all` when `all`; otherwise the existing copy icon and label.
- Give the check svg class `copied-check` reusing the `pop` animation.
- Keep `<small aria-live="polite">` for announcements but visually hide it: add class `sr-only` and define `.sr-only` in app.css with the standard visually-hidden pattern (position absolute, 1px size, clip). Remove the now-unused `.result-actions small` visual positioning rules if nothing else uses them, or keep whichever part `.sr-only` does not replace. Do not leave dead CSS.
- The button width must not jump: add a `min-width` to the copy button sized so `Copied` fits in both states.

In `src/app.css`: copy button gets `transition` covering color/background already present.

- [ ] **Step 4: Update the existing actions test**

In `tests/actions.spec.ts` line 52: the assertion on `[aria-live="polite"]` visibility must change because the element is now visually hidden. Replace it with an assertion that the element is attached and contains the copied text, or assert on the `Copied` button state instead. Run `npm run e2e -- tests/actions.spec.ts` green.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run e2e -- tests/polish.spec.ts tests/actions.spec.ts --workers=1`
Expected: PASS. Run `npm run check` and `npm run unit` green.

- [ ] **Step 6: Commit**

```bash
git add src/ui/ResultActions.svelte src/app.css tests/actions.spec.ts tests/polish.spec.ts
git commit -m "feat: confirm copies inside the button"
```

---

### Task 5: Interactive loading scanner and scanline overlay

**Files:**
- Modify: `src/App.svelte`
- Modify: `src/ui/Review.svelte`
- Modify: `src/app.css`
- Test: `tests/polish.spec.ts`

**Interfaces:**
- Consumes: `loading`, `progress` state in App.svelte; `item.state` in Review.svelte.
- Produces:
  - `.scanner` element shown in the batch bar while `loading` is true, containing the sweeping beam and percentage plus one rotating reassurance line.
  - `.scanline` overlay inside `.image` in Review.svelte while `item.state === 'running'`.

- [ ] **Step 1: Write the failing tests**

```ts
test('model loading shows the animated scanner with reassurance', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await page.getByRole('button', { name: 'Start extraction' }).click()
  const scanner = page.locator('.scanner')
  await expect(scanner).toBeVisible({ timeout: 15000 })
  await expect(scanner).toContainText(/once|offline/i)
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello\n日本語\nIndonesia', { timeout: 90000 })
  await expect(scanner).toHaveCount(0)
})

test('processing an image sweeps a scanline over its preview', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await page.getByRole('button', { name: 'Start extraction' }).click()
  await expect(page.locator('.scanline')).toBeVisible({ timeout: 15000 })
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello\n日本語\nIndonesia', { timeout: 90000 })
  await expect(page.locator('.scanline')).toHaveCount(0)
})
```

Notes for the implementer: these run in fresh contexts, so the model downloads during the first test. The scanner must be visible while `loading` is true. If the scanline test proves flaky because extraction is faster than the polling, it is acceptable to use two sample-sized images instead of one (attach `evaluation/english.png` twice or use the multi-file pattern from `tests/imports.spec.ts`) so the running state lasts longer. Record the choice in the commit message.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run e2e -- tests/polish.spec.ts --workers=1`
Expected: FAIL, no `.scanner` or `.scanline`.

- [ ] **Step 3: Implement the scanner in `src/App.svelte`**

In the `.bar` progress area, when `loading` render:

```svelte
<div class="scanner" role="img" aria-label="Loading the recognition model">
  <div class="scanner-track"><div class="scanner-beam"></div></div>
  <small>{reassurance}</small>
</div>
```

- `reassurance` is a `$state` string rotating while `loading` is true, cycling every 4 seconds through exactly these three phrases: `This download happens once`, `Then recognition works offline`, `Your images stay on this device`. Implement with a small effect or interval that starts when `loading` becomes true and clears when it becomes false. Never show a time estimate.
- The scanner replaces nothing: the existing status text and progress element stay. The scanner appears alongside them.

In `src/app.css`:

- `.scanner`: full width of its container, margin-top 8px.
- `.scanner-track`: height 8px, border-radius 4px, background `--wash`, overflow hidden, position relative.
- `.scanner-beam`: position absolute, width 35%, height 100%, border-radius inherit, background linear-gradient of `--accent` fading at edges, `animation: beam 1.4s ease-in-out infinite` sliding left to right and back via translateX.
- `.scanner small`: muted, margin-top 4px, display block, `animation: fade-swap .4s ease` keyed by content change is optional and may be skipped if complex. Simple static rendering of the rotating text is acceptable.

- [ ] **Step 4: Implement the scanline in `src/ui/Review.svelte`**

Inside the `.image` div (after the `</svg>` closing the detected lines, or after the img when no result exists yet), render while running:

```svelte
{#if item.state === 'running'}<div class="scanline" aria-hidden="true"></div>{/if}
```

Careful: during processing there is no result yet, so the svg block does not render. The scanline must be a sibling inside `.image` regardless of result presence. Verify the `.image` wrapper exists whenever a file preview shows.

In `src/app.css`:

- `.scanline`: position absolute, inset-inline 0, height 3px, top 0, background `--accent` with soft glow box-shadow, `animation: scan 1.8s ease-in-out infinite` translating from top to bottom of the image and back (translateY using percentage of container via keyframes on `top` or transform, pick one reasonable approach).
- `.image` already has `position: relative`. Pointer events none.
- The processing placeholder gets a gentle pulse: `.placeholder h3` opacity pulse animation only when its parent has no result yet. If this proves complicated, skip it and record the decision.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run e2e -- tests/polish.spec.ts --workers=1`
Expected: PASS all tests in the file. Run `npm run check` and `npm run unit` green.

- [ ] **Step 6: Commit**

```bash
git add src/App.svelte src/ui/Review.svelte src/app.css tests/polish.spec.ts
git commit -m "feat: show interactive scanning while the model and images load"
```

---

### Task 6: Visual verification, mobile, documentation and full gates

**Files:**
- Modify: `README.md` (only if behavior worth documenting changed; likely nothing user-facing to document beyond feel, so this may be a no-op. Decide and record.)
- Test: visual evidence in `.models/`

- [ ] **Step 1: Full test suite**

Run in order: `npm run check`, `npm run unit`, `npm run build`, `npm run e2e -- --workers=2`.
Expected: check 0 errors 0 warnings, 59+ unit tests pass, build clean, all e2e pass with only the three known opt-in skips (1000-image benchmarks and Medium quality).

- [ ] **Step 2: Visual capture**

Serve the production build locally. Capture with Playwright into `.models/`:
1. Desktop 1440x900 landing, mid-entrance and settled.
2. Desktop dragging state with scan beam (dispatch dragover).
3. Mobile 390x844 landing.
4. Batch screen with scanline during processing, done-check after completion, copied button state.
5. Reduced-motion landing confirming no motion.

Inspect each capture yourself. Any visual defect (overlap, jump, clipping, glow spilling outside the card) must be fixed before proceeding.

- [ ] **Step 3: No forbidden characters**

Run: `rg -n '—|;' src/ui src/App.svelte tests/polish.spec.ts` (excluding pre-existing code uses, only check new copy strings).
Expected: no new em dashes or semicolons in user-facing copy.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "test: verify polish across viewports and motion preferences"
```
