# OCR Studio dark mode

Let people use the app comfortably in a dark environment. Manual toggle
only: first visit is always light, a header button switches themes, and
the choice is remembered in the browser's local storage. Nothing leaves
the device.

## Interaction

- A sun or moon icon button sits in the header next to Help. Its label is
  Switch to dark mode or Switch to light mode depending on the current
  theme. Pressing it switches the whole app instantly.
- The choice persists in localStorage under `ocrstudio-theme` as `light`
  or `dark`. Later visits apply the saved theme before first paint, so
  there is no flash of the wrong theme.
- If storage is unavailable the toggle still works for the session and
  never crashes.

## Look

Not a pure inversion and not pure black. Light theme values stay exactly
as they are. Dark values are pine-tinted charcoal: deep green-black page,
dark slate-green surfaces, soft off-white ink, the same orange scan
accent. Shadows deepen, the dotted pattern dims, alerts and warnings
shift to readable warm tones. The logo and paper illustration stay
unchanged because they depict physical paper.

All hard-coded colors move to custom properties defined once for light
on `:root` and overridden under `[data-theme="dark"]`.

## Boot

A tiny inline script in index.html applies the saved theme before first
paint. The content security policy blocks inline scripts, so the
script's SHA-256 hash joins the policy. A unit test recomputes the hash
from the file so it cannot silently break.

## Guardrails

- No em dashes or semicolons in any new copy.
- No new dependencies. No behavior change beyond theme.
- Light theme must remain pixel-identical in color values.
- Text contrast in both themes stays at least 4.5:1 for body text.
- OCR, privacy, offline, updates, motion polish and exports unchanged.

## Non-goals

No system-preference following, no auto scheduling, no per-component
theme mixing, no third theme.
