# OCR Studio

Extract editable text from local PNG, JPEG and WebP images in current desktop
Chrome or Edge on Windows. The app targets printed English, Simplified and
Traditional Chinese, Japanese and Indonesian, including mixed pages.

## Run locally

Use Node.js 26 with npm 11 (packaging environment: Node 26.15.1, npm 11.21.3).
From the project root, with internet access for the initial downloads:

```sh
npm ci
npm run models
npm run dev
```

Open the localhost URL printed by Vite. To try the **offline-capable build**,
stop the development server with Ctrl+C and run:

```sh
npm run build
npx vite preview
```

Open the preview URL (normally `http://localhost:4173/`), not `dist/index.html`
as a file. Preview serves the built `dist/` locally, but it isn't a production
server. Development mode doesn't install the offline worker.

`npm ci` installs the versions in `package-lock.json`. `npm run models` checks
the SDK, worker, runtime and PP-OCRv6 Small model files against
[models.lock.json](models.lock.json), reuses verified archives in `.models/`
and prepares `public/ocr/`. Run it again after changing the locks. If an
integrity check fails, stop. For a damaged cached archive, set aside only
the named `.tar` and rerun preparation online. For a package mismatch, repeat
`npm ci`. Don't change the pins to accept a different download.

## Publish the website

After `npm run models` and `npm run build`, sign in with `npx cf@1.2.0 auth login` if needed. Check the account with `npx cf@1.2.0 auth whoami`. Run `npx cf@1.2.0 deploy ./dist --dry-run` to review the upload, then `npx cf@1.2.0 deploy ./dist` to publish only the static build to Cloudflare Workers. Use a dedicated site root so offline files and models share the same origin. A Git push alone does not update the live site.

## Extract and review

The moon button in the header switches between light and dark themes. The
choice stays in this browser only.

1. Drop images, click **Choose images** or **Try a sample**, then **Start
   extraction**. Keep the tab open. Use **Pause** and **Resume** to stop
   between images. After cancellation, select an image to **Retry** it.
2. Select a result and compare the lines with the original. Correct text
   and reading order in the editor. Review flags aren't a guarantee: check
   for omissions too, especially on handwriting, vertical Japanese, comics,
   tables and complex layouts. The app doesn't reconstruct spreadsheets.
3. Below the editor, **Copy** and **Download TXT** use exactly the text
   shown, without a heading. Clearing it disables copy and leaves TXT empty.
   **Download JSON** keeps the original lines, positions and scores alongside
   any edit. Individual filenames start with the image number.
4. For multiple images, **Copy all** joins nonempty completed text with a
   blank line. **Download all TXT** and **Download all JSON** include file
   labels. These actions use import order regardless of the file filter.
   Unfinished or failed images are marked in partial downloads, even for
   a single image. If clipboard access fails, copy the selected text manually.

Each OCR attempt has a 120-second watchdog per image. If WebGPU times out,
the app retries that image on the local CPU. If the CPU times out, the app
marks the image as failed and pauses any remaining work.

## Privacy and recovery

OCR runs on this device using WebGPU when available or local CPU (WASM).
The browser fetches app assets and models from the app's own origin. OCR
Studio doesn't upload images, filenames or text, or send telemetry.

**History** stores filenames, status, results and edits in this browser's
IndexedDB, not the original images. Use the same browser profile and URL
(including port) to **Restore batch**. Use **Reattach image** for each
original needed for preview or unfinished work. **Clear history** removes
saved batches and stops saving the open batch, which remains exportable.
It doesn't remove downloaded exports. Export before closing, especially if
saving fails: private browsing, storage limits or clearing site data can
remove local records.

For offline use, open the built app while the local server is reachable.
Run an extraction or choose **Help → Download offline files**. Wait for
**Offline ready** before disconnecting. Reopen the same URL in the same
profile. If files are missing, reconnect or restart preview at that URL,
check browser storage space and permissions, then choose **Retry offline
download**. Clearing site data removes both offline files and history.

The app checks for updates when the tab opens or regains focus or connectivity.
An idle tab reloads itself to the latest version. While a batch is open or
busy, an Update available notice appears instead and nothing reloads until you
choose **Update now**. Saved text, edits, history, models and offline files
carry over. If a tab still shows an older version without this feature, finish your work and reload once the download completes. You do not need to clear site data.

## Model sources and evaluation

The app uses PP-OCRv6 Small only. `npm run models -- --medium` prepares
optional comparison parts under `.models/medium/ocr/` only. It neither
replaces Small nor adds Medium weights to the build. There is no automatic
model escalation. See [third-party notices](THIRD_PARTY.md) for sources
and licenses, and [evaluation notes](evaluation/README.md) for repeatable
commands, evidence and limitations.
