# Image Imports and Result Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give OCR Studio a matching tab and header mark, paste and link imports, and clear single and batch result actions.

**Architecture:** Feed imported files through the existing add callback. Isolate explicit URL downloads in a short-lived browser worker. Use a shared actions component and the existing ordered serializer for downloads.

**Tech Stack:** Svelte 5, TypeScript, Vite, Vitest and Playwright.

**Spec:** [Approved design](../specs/2026-12-20-image-actions-design.md)

## Global Constraints

- Keep OCR local. No relay, new dependencies or automatic network imports.
- Support PNG, JPEG and WebP. Preserve local privacy and offline use.
- No em dashes or semicolons in app copy. Preserve user content verbatim.

## Review Focus

- A paste into the editor should not attach another file.
- A cancelled or blocked link must not add a file or store the link.
- The header mark must survive an offline reload.
- A cleared edit must never reveal the old text on copy.
- A filter and duplicate names must not change which results get exported.

---

### Task 1: Branding and image import

**Files:** `public/ocr-studio.svg`, `index.html`, `scripts/build-cache.mjs`, `src/App.svelte`, `src/app.css`, `src/ui/{Icon,Import,ImageLink}.svelte`, `src/image-link.worker.ts`, `tests/{imports,cpu,privacy,offline}.spec.ts`.

**Interfaces:** Reuse `add(files: File[]): void`. `ImageLink` accepts `add` and `disabled: boolean`. Worker accepts a URL string and returns `{file: File}` or `{error: string}`.

- [ ] Write `imports.spec.ts` tests for matching tab and offline header, pasted images and untouched editor paste, invalid links, blocked, cancelled and successful downloads. Intercept the host in Playwright. Assert no external requests before submit and no link metadata in history.

```ts
expect(icon).toBe('/ocr-studio.svg')
expect(requests).toHaveLength(0)
expect(await page.locator('[data-item-id]').count()).toBe(1)
expect(request.headers().cookie).toBeUndefined()
expect(request.headers().referer).toBeUndefined()
```

- [ ] Run `npm run build && npm run e2e -- tests/imports.spec.ts` and confirm missing logo and controls fail.
- [ ] Add the shared SVG and cache it. Allow only the exact new asset in existing network checks. Accept pasted files outside editors, dialogs and busy processing.
- [ ] Add the link dialog on both screens. Launch the worker on submit only. Use credential-free HTTPS GET with no referrer, no redirects, no cache, a 30 second deadline and 25 MiB streamed limit. Validate MIME and image bytes. Use generated local names, discard cancelled results and terminate the worker. Keep the document CSP unchanged.
- [ ] Repeat the build and run `npm run e2e -- tests/imports.spec.ts tests/privacy.spec.ts tests/cpu.spec.ts` expecting all green.
- [ ] Commit `feat: brand OCR Studio and import pasted or linked images`.

### Task 2: Result actions

**Files:** `src/batch/export.ts`, `src/ui/{ResultActions,Icon,Review}.svelte`, `src/App.svelte`, `src/app.css`, `tests/{export.test,actions.spec,download}.ts`, `README.md`.

**Interfaces:** `plainText(items: readonly Item[]): string` consumes edited records. `ResultActions` takes `items: Item[]` and `all: boolean`. Keep `serialize` for JSON and batch TXT.

- [ ] Test `plainText` in `export.test.ts` and real clipboard and download actions in `actions.spec.ts`. Cover denied clipboard access, filtered duplicate names, empty edits, filename distinction and 390 px width.

```ts
expect(plainText([second, failed, first])).toBe('Edited\n\nSecond')
expect(plainText([{ ...first, edit: '' }])).toBe('')
expect(await download(page, 'TXT', 'one')).toBe('Edited')
expect(JSON.parse(await download(page, 'JSON', 'one')).items).toHaveLength(1)
expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
```

- [ ] Run `npm run unit -- tests/export.test.ts` and `npm run e2e -- tests/actions.spec.ts` and confirm missing helper and actions.
- [ ] Implement the shared controls, snapshot edits on click, show feedback and preserve partial downloads. Put single actions under the editor and batch actions above the list only for multiple files. Update the download test helper to target the exact visible scope, defaulting to all for multiple files. Update help and README.
- [ ] Run `npm run check && npm run unit && npm run build && npm run e2e -- --workers=2`. Require green checks apart from opt-in benchmarks and Medium. Inspect phone and desktop views.
- [ ] Commit `feat: copy and download individual or batch results`.
