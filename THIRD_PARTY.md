# Browser OCR distributions

`models.lock.json` is the exact inventory: source URLs, revisions, byte
counts and SHA-256 for each tar file, each part, embedded `inference.onnx`,
`inference.yml`, dictionary, SDK entries and ORT glue/binary. The application
bundles the lock rather than trusting a downloaded replacement. Default preparation
copies the inventory and these notices to `/ocr/`. License texts in
`public/licenses/` ship at `/licenses/`.

## PaddlePaddle (Apache-2.0, see `/licenses/Apache-2.0.txt`)

- PaddlePaddle Authors, [PaddleOCR.js 0.4.2](https://github.com/PaddlePaddle/PaddleOCR/tree/e5046169b225bcdfbe25d45b4e809ff0f1a69c2c/paddleocr-js/packages/core).
  npm `package.json` declares Apache-2.0. `dist/index.mjs` selects the
  Small BCE BOS tar URLs in the lock and the bundled module worker
  `dist/assets/worker-entry-C9UNuyOJ.js`. Vite packages the client for this app.
- [PP-OCRv6_small_det ONNX](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx/blob/28fe5895c24fd108c19eb3e8479f4ab385fbfc62/README.md)
  and [PP-OCRv6_small_rec ONNX](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/blob/b8f84f0b80c529de40b4fbb3544b84fa7233a513/README.md):
  both official ONNX model cards declare `license: apache-2.0`. Both
  ONNX SHA-256 values match these revisions' LFS metadata. Config Git blob IDs
  match `9ce7e05c2621f968d47d4011c04c30cbd91be173` and
  `f1887595d177511e6af56fabd0baa25756d33bd8` respectively. The original
  tar bytes are split for distribution and rejoined without changing the models.

Small compatibility verified with ONNX checker and the published SDK:
detector opset 14, BGR scaled by 1/255, mean (0.485,0.456,0.406),
std (0.229,0.224,0.225), stride-32 resize, `[N,3,H,W]` → `[N,1,H',W']`
DB map. Recognizer opset 11, BGR normalized with mean/std 0.5, aspect
resize and pad (base 3×48×320), `[N,3,48,W]` → `[N,T,18710]`.
CTC uses index 0 blank, 18,708 `PostProcess.character_dict` entries in
order and an SDK-appended space. Dictionary pin covers `character_dict:`
through EOF of that same `inference.yml`.

### PP-OCRv6 Medium (Apache-2.0, evaluation only)

The official [PP-OCRv6_medium_det ONNX](https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_det_onnx/blob/61323801669c338b7891481ec7bac61ce31b576a/README.md)
and [PP-OCRv6_medium_rec ONNX](https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_rec_onnx/blob/50c7eacafc52fa7bcf4194e8cd08e46f8558504b/README.md)
cards declare `license: apache-2.0`. The BCE BOS archives pinned in
`models.lock.json` match the ONNX lengths and SHA-256 values for these
revisions and the `inference.yml` Git blob IDs
`1c5c05809877e4c7385f899019fff0ac9017ca80` (detector) and
`c53a96fcd315a86cb4748d2746f3d90941e1c6d8` (recognizer).

ONNX checker passed for the opset 14 detector `[N,3,H,W]` → `[N,1,H',W']`
and opset 11 recognizer `[N,3,48,W]` → `[N,T,18710]`. The recognizer's
18,708-entry dictionary is pinned within its own config. PaddleOCR.js
0.4.2 accepts custom asset URLs but does not list these Medium names in
its built-in catalog. `npm run models -- --medium` splits the unmodified
archives into parts of at most 16 MiB in `.models/medium/ocr/` only.
The app ships Small weights, not Medium.

## Runtime and client

- Microsoft ONNX Runtime Web 1.24.3, MIT: `/licenses/onnxruntime-LICENSE.txt`
  and `/licenses/onnxruntime-ThirdPartyNotices.txt` from upstream `v1.24.3`.
  This matches the worker's embedded `ort.bundle.min.mjs`, which selects
  `ort-wasm-simd-threaded.jsep.*` even for WASM CPU.
- OpenCV.js via `@techstark/opencv-js`, Apache-2.0 (same license above).
- `clipper-lib` 6.4.2, copyright Angus Johnson 2010–2017, JavaScript
  translation by Timo, Boost Software License 1.0 (`/licenses/Boost-1.0.txt`).
  JSBN copyright Tom Wu 2005–2009 (`/licenses/jsbn-LICENSE.txt`).
- `js-yaml` and Svelte, MIT. See `/ocr/js-yaml-LICENSE.txt` and
  `/ocr/svelte-LICENSE.md`. npm versions and package integrity in `package-lock.json`.

- DM Sans (Latin variable WOFF2), `@fontsource-variable/dm-sans` 5.3.1,
  SIL Open Font License 1.1: `/licenses/DM-Sans-OFL.txt`.

The sample `evaluation/mixed.png` included in the application is a
rasterized test print only. No system font files are included.
