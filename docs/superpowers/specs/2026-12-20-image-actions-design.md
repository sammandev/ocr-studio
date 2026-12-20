# OCR Studio image imports and result actions

Make it easy to recognize a screenshot or a linked image and reuse the text
without saving intermediate files or copying unrelated results.

## Approaches

The approved choice is direct browser import. This keeps the existing static
site and local recognition. A server relay might accept more hosts but would
receive the link. For blocked downloads, explain how to copy and paste the
image instead. Do not fetch links just because they were pasted.

## Interaction

- Use one dark green rounded square, white T and orange scan line in the
  header and browser tab, including offline.
- Show a Ctrl + V hint and From URL next to Choose images. Support both
  actions in an existing batch. Let text fields handle normal paste.
- Only Add image contacts the selected HTTPS host. Explain this before
  sending. Do not send cookies, saved data or the referring page. Do not
  store the link in history, exports or the app cache. Show recoverable
  errors and support cancellation.
- Below each selected result, show Copy, Download TXT and Download JSON.
  Copy and TXT use exactly the editor text. JSON includes original
  geometry, scores and any edit. Keep individually cleared edits empty.
- For multiple images show Copy all, Download all TXT and Download all JSON.
  Copy all joins nonempty completed text with a blank line in import order.
  Batch downloads retain file labels, original order and partial records.
  Filters never change the scope of all. Provide copy feedback and a clear
  fallback if clipboard access fails.

## Constraints

Keep OCR local. No relay, new dependencies or automatic network imports.
Support PNG, JPEG and WebP. Preserve local privacy and offline use.
No em dashes or semicolons in app copy. Preserve user content verbatim.

Use existing queue, review, history and responsive styles. This change does
not change the OCR model, add cloud storage or implement desktop features.
