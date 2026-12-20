# Local OCR evaluation

These are small regression fixtures, **not** an estimate of accuracy on a user's collection.
Use the locked dependencies and `npm run models` from the project README first.
Run from the project root on Windows in PowerShell. Keep the machine plugged in, and
don't run the throughput tests alongside other workloads.

```powershell
npm run unit -- tests/metrics.test.ts
npm run build
$env:PW_CHANNEL = 'chrome'
npm run e2e -- tests/quality.spec.ts --workers=1
```

To compare both tiers on CPU, prepare the optional models, build a separate test
site, and run the same reference set through both. This uses an isolated build
under `.models` with the locked Medium pair bound to the normal model slot.
The test checks the exported model version, not the requested name. No changes
to the public build or automatic retries. Each invocation creates a new local
comparison directory. The quality tests block the service worker to avoid
mixing caches and do not test offline behavior.

```powershell
npm run models -- --medium
node evaluation/build-medium.mjs
$env:OCR_MEDIUM = '1'
npm run e2e -- tests/quality.spec.ts --workers=1
```

Results: `.models/{small,medium}-quality.json`. Each image is scored independently
on the unedited exported lines, joined with LF in default order. CER is total
Levenshtein edits / total reference Unicode code points (NFC, CR/CRLF to LF,
spaces and punctuation retained), **not** mean page CER. A mixed-language page
is counted once as mixed. Missed regions use maximum one-to-one polygon
matching at IoU >= 0.5, ignoring text. One merged detection can cover at most
one reference. An edited or missing character on a nonblank page without any
uncertain line is a review miss. An exact page with an uncertain line is a
false alarm. The UI flags absent scores or scores below 0.80, not missing
regions. Blank detections are counted separately. The broken PNG must fail.
The review tests cover distinct files with duplicate names. Real and synthetic
inputs should not be conflated: see the individual category scores for the
photo and handwriting, each based on only one example.

## Data and permissions

- `references.json` is independent of model output. The checked-in images and
  quadrilaterals use the oriented pixel frame. The annotated contact sheet from
  `examples.py` is for manual inspection, not a prediction or a tuning target.
- `clean.json`, `render.py` and `examples.py` define the original generated
  text, simple graphics, artificial pen strokes and expected order. Installed
  Windows fonts are rendered to pixels, but no Windows fonts are distributed.
  The website and social images simulate screenshots, not captures of live
  accounts. The manga and comic panels are invented. The Japanese vertical
  columns read from right to left, tables and forms across rows. The rotated
  scan tests EXIF rotation, not deskew or arbitrary sideways text.
- `handwriting.png`: [Handwriting, Max Naylor](https://commons.wikimedia.org/wiki/File:Handwriting.png),
  released into the public domain, unmodified. Transcribed and boxed by eye.
- `sign.jpg`: [Jefferson Highway, Old Jefferson Louisiana, 23 August 2021 -
  Framed stop sign](https://commons.wikimedia.org/wiki/File:Jefferson_Highway,_Old_Jefferson_Louisiana,_23_August_2021_-_Framed_stop_sign.jpg),
  Infrogmation of New Orleans, 960px Commons rendition. `photo.png` is a crop
  excluding unrelated distant signage. Both images under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  These two photographic files and the handwriting sample are test data only.
- Regeneration is optional: Pillow 13.0.0 and fonttools 4.69.1, then run
  `python evaluation/render.py` and `python evaluation/examples.py`. Review
  `.models/regions.png` and the source text before accepting new references.
  Do not regenerate between model runs.

## Throughput

```powershell
python -m pip install --target .tools Pillow==13.0.0
$env:PYTHONPATH = '.tools'
python evaluation/workload.py
$env:OCR_BENCH = '1'
npm run e2e -- tests/release.spec.ts --workers=1
```

This is an opt-in workload. One worker runs a separate cancellation/retry
check followed by a dedicated browser per device, CPU first. Each browser
warms up with one small English PNG. Cold wall time includes click, local
model loading, initialization and recognition. Resource timings cover the
model part requests on loopback, **not** an internet download. Warm timing
is from the Start click until the UI reports the first and final processed
items, excluding import, export and any pending history flush. The 1,000
distinct 1920 x 1080 JPEG paths have three printed lines each, page numbers
and varying first-line positions. Detecting some text on every page, correct
device, oriented dimensions, unique IDs and entire export order are required.
This test is not an accuracy assessment of all 3,000 lines.

`.models/{wasm,webgpu}-run.json` records passing runs. A skipped GPU case is
unverified. Peak is the largest sampled sum of WorkingSet64 for the browser
processes reported by Chromium, sampled about every 500 ms. Shared pages may
be counted more than once, short spikes can be missed, and GPU VRAM isn't
measured. No machine-independent deadline or performance guarantee.

## Observations, 2026-12-20

Chrome 159, Windows, X15 AT 23, i5-13500HX, RTX 4060 Laptop, about 24 GB
installed (25,459,286,016 bytes visible to Windows). This is **not** the
proposed 16 GB test system. That configuration remains unverified.

Small `d218f6fb-d267ab07` and Medium `c5adb0b1-d8cc46c7` were run separately
with WASM on the same 21 files. There were 19 pages with text, one blank (no
false positives) and one correctly isolated decode failure. Both matched all
42 reference regions at the specified overlap. This doesn't rule out extra
detections: Small split the pen-drawn exclamation mark onto a new line as `1`.
Values below are character edits divided by reference length. 0 means exact
on **these examples only**. Rows by language and by category are two views of
the same pages, not independent samples.

| Language | Small | Medium |
|---|---:|---:|
| English | 6/222 | 3/222 |
| Simplified Chinese | 0/15 | 0/15 |
| Traditional Chinese | 0/15 | 0/15 |
| Japanese | 0/27 | 0/27 |
| Indonesian | 1/68 | 1/68 |
| Mixed | 0/19 | 0/19 |
| Overall | 7/366 (1.91%) | 4/366 (1.09%) |

| Category | Small | Medium |
|---|---:|---:|
| Clean printed | 0/55 | 0/55 |
| Rotated scan | 0/11 | 0/11 |
| Website | 0/23 | 0/23 |
| Social post | 0/27 | 0/27 |
| Book | 0/15 | 0/15 |
| Invoice | 0/34 | 0/34 |
| Receipt | 1/33 | 1/33 |
| Form | 0/11 | 0/11 |
| Table | 0/11 | 0/11 |
| Vertical manga | 0/7 | 0/7 |
| Comic | 0/12 | 0/12 |
| Synthetic pen strokes | 2/6 | 0/6 |
| Handwriting (real) | 4/111 | 3/111 |
| Photo (real) | 0/10 | 0/10 |

Both tiers collapsed a doubled space on the receipt. Neither flagged any
of the incorrect pages at 0.80: 3 review misses for Small and 2 for Medium,
0 false alarms each. **Review unflagged text too.** With no observed gain
on the short Japanese examples and roughly 139 MB vs 31 MB of model archives,
the comparison does not justify automatic Medium retries. Keep the threshold
provisional. Complex comics, real forms and multilingual handwriting still need
representative samples.

### 1,000-image run

Chrome 159.0.8154.108 on the same PC. Both runs finished all 1,000 with
nonempty text, 1,000 distinct IDs and unchanged export order. Warm metrics
use the Small build immediately before the automatic table/vertical ordering
change. These three-line horizontal pages use column ordering in both builds.
Correctness and quality tests cover the newer ordering. Its speed was not
remeasured. This was an interactive machine with other development activity,
including model preparation and reference checks, not a controlled lab.

| Execution | Cold first result | Model requests (sum) | Warm first result | Warm batch | Images/s | Peak sampled working set |
|---|---:|---:|---:|---:|---:|---:|
| WASM, one thread | 3.262 s | 780.1 ms | 2.137 s | 2,071.19 s | 0.483 | 1,540,763,648 bytes (4,092 samples) |
| WebGPU | 4.700 s | 888.6 ms | 0.732 s | 205.34 s | 4.870 | 1,838,411,776 bytes (407 samples) |

Both detector and recognizer reported the requested backend. Runtime warnings
indicate some operations may still run on CPU in a WebGPU session. The cold
single-line PNG is smaller than the warm JPEGs and measures a different path.
Do not extrapolate these numbers to phone hardware, dense documents or busy
comic pages. The separate progress/cancel/retry run also passed.
