# OCR Studio friendly polish and interactive loading

Make the app feel welcoming and alive for people who may not be technical,
without changing what it does. Recognition, privacy, offline behavior and
every control stay exactly as they are. Approved direction: polish the
current calm look, plus interactive loading.

## What people see

### Entrance and buttons

- On page load the header, headline and drop card fade up gently in
  sequence instead of appearing all at once.
- Buttons press down slightly when clicked and lift subtly on hover. Focus
  rings stay visible for keyboard users.
- The Try a sample arrow nudges forward on hover.

### Drop zone

- When images are dragged over the card, the card lifts slightly, the
  dashed border glows in the accent orange, a scan line sweeps down across
  the card, and the illustration tilts a few degrees.

### Batch screen

- Rows fade in when images are added. Hovering a row lifts it a touch. The
  selected row keeps its accent marker.
- When an image finishes, a small green check pops briefly beside its row
  status.
- The progress bar moves smoothly instead of jumping.

### Copy and download feedback

- Pressing Copy or Copy all turns the button into a green check reading
  Copied for about two seconds, confirming right where the person clicked.
  The existing polite announcement remains for screen readers.
- Download buttons get the same tactile press response.

### Interactive loading

- While the model downloads on first use, the progress area becomes an
  animated scanner: a beam sweeps across a rounded track, the percentage
  counts up, and a short rotating reassurance explains this happens once
  and works offline afterwards.
- While an image is being processed, a scan line visibly sweeps down over
  its preview in the review pane, so people can see which image the app is
  reading. The file row of the image in progress shimmers softly.
- The processing placeholder shows a gentle scanning animation instead of
  a static panel.

## Guardrails

- Everything respects prefers-reduced-motion: all decorative animation is
  disabled for people who ask for less motion.
- Animations use transform and opacity only, so recognition speed and
  scrolling are unaffected.
- Touch targets stay at least 40px on mobile. No layout restructuring, no
  new fonts or colors, no new dependencies.
- No em dashes or semicolons in any new wording. Existing copy rules apply.
- OCR, privacy, offline behavior, history, updates and exports are
  unchanged.

## Non-goals

No onboarding tutorial, no new visual theme, no guided coach marks, no
changes to recognition, models or deployment.
