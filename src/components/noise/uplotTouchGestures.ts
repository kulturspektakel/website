import type uPlot from 'uplot';

// Touch on a uPlot chart, which uPlot itself does not do: it binds mousedown, mousemove
// and mouseup and nothing else, so a tap gets whatever compatibility mouse event the
// browser decides to synthesise and a drag gets nothing at all. Adapted from uPlot's
// zoom-touch demo, x-only, and with the fingers divided differently:
//
//   one finger  — the cursor. A tap or a horizontal drag reads the trace, exactly as a
//                 mouse hover does: tooltip, playhead, the page's numbers. The window
//                 does not move, because the thing you point at with one finger on a
//                 chart of an evening is a moment in it.
//   two fingers — the window. A pinch changes how much of the evening is on screen, a
//                 two-finger drag slides it. Both clamped to `bounds`.
//
// A plain function rather than a hook, called from inside the chart's own create effect
// and torn down alongside the plot, so the listener lifetime is exactly the plot's.

// Never zoom in past a one-minute window: the stored trace is one point per minute, so
// below this there is nothing further to resolve.
export const MIN_RANGE_S = 60;
// Pixels of finger spread below which the ratio isn't worth trusting — and, being the
// floor of a divisor, what keeps two fingers landing on one pixel from dividing by zero.
const MIN_FINGER_SPREAD = 1;

// How far one finger must travel before its direction is taken as meant. Roughly a
// chart's drag threshold: below this a gesture is a hand not quite still, and guessing
// its axis would either eat a scroll or refuse one.
export const LOCK_PX = 6;

// What a single finger turned out to be doing. Decided once per gesture, from the first
// movement past LOCK_PX, and then held — so a scrub that drifts downwards keeps
// scrubbing and a scroll that drifts sideways keeps scrolling, which is what makes
// either gesture usable on a list of cards.
export type TouchLock = 'scrub' | 'scroll' | null;

/**
 * Which axis a one-finger drag committed to, or null while it is still too small to say.
 *
 * Ties go to scrolling: the list is the page's own gesture, and a finger that has moved
 * exactly as far down as across is likelier reaching for the next card than for a
 * reading. Exported for its own test — the arithmetic is trivial, the rule is not.
 */
export function lockAxis(dx: number, dy: number): TouchLock {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < LOCK_PX) return null;
  return ax > ay ? 'scrub' : 'scroll';
}

/**
 * The window a two-finger gesture asks for, in the x-scale's units.
 *
 * The gesture is anchored once (see `anchor` below) and every frame is measured against
 * that anchor rather than against the frame before it, so a pinch that wanders is still
 * the ratio between where the fingers started and where they are — no drift, and letting
 * go and starting again is the only way to re-anchor.
 *
 *   `spreadRatio`   the fingers' starting spread over their current one: > 1 zooms in
 *                   (they moved apart), < 1 out, and exactly 1 for a two-finger drag,
 *                   which is what makes a pan a pinch that didn't pinch.
 *   `anchorVal`     the value under the fingers' midpoint when the gesture began, which
 *                   stays under it — the pinch's fixed point.
 *   `midPct`        where the midpoint now sits across the plot, so that fixed point
 *                   travels with the fingers rather than the window growing about a
 *                   corner.
 *
 * Clamped in width first and then in position, and the position clamp *slides* rather
 * than squashes: a window pushed off the end of the project keeps the width the fingers
 * asked for and stops against the edge. A pinch is a statement about how much you want
 * to see, and honouring it at the edge is what keeps the two ends of the strip usable.
 *
 * Pure, and exported for the test: everything here is off-by-one country.
 */
export function pinchWindow({
  anchorSpan,
  anchorVal,
  midPct,
  spreadRatio,
  bounds,
}: {
  anchorSpan: number;
  anchorVal: number;
  midPct: number;
  spreadRatio: number;
  bounds: [number, number];
}): {min: number; max: number} {
  const [boundsMin, boundsMax] = bounds;
  const boundsSpan = boundsMax - boundsMin;
  const span = Math.min(
    Math.max(anchorSpan * spreadRatio, MIN_RANGE_S),
    // A window wider than the project is not a view of anything more, and the clamp
    // below would only push it back to the same place.
    boundsSpan,
  );
  let min = anchorVal - midPct * span;
  let max = min + span;
  if (min < boundsMin) [min, max] = [boundsMin, boundsMin + span];
  if (max > boundsMax) [min, max] = [boundsMax - span, boundsMax];
  return {min, max};
}

export function attachTouchGestures(
  plot: uPlot,
  {
    bounds,
    onRange,
    onScrub,
  }: {
    // How far a pan or a pinch may reach, in the x-scale's units. Read fresh every
    // frame, and deliberately not the chart's own extent: the chart is already showing a
    // crop, so clamping to what it shows would leave a pinch nothing to widen into and a
    // pan nowhere to go.
    bounds: () => [number, number];
    // The window the fingers are asking for, at most once per animation frame — the last
    // frame of a gesture included, because a pending frame still fires after the fingers
    // are off. So there is no separate commit: every frame is one.
    onRange: (min: number, max: number) => void;
    // Where one finger is, in the plot area's own pixels, or null to put the cursor away
    // — which is what a lifted finger and a second finger landing amount to.
    //
    // Putting it away takes the tooltip and nothing else: the playhead stays on the last
    // instant it was given, which is what makes a tap on a chart a thing you can then read
    // the cards for with your hand off the glass. So the null here is "nothing is pointing
    // at this any more", not "the page has stopped reading" — and a gesture that turns out
    // to be a scroll never names an instant in the first place (see onMove).
    onScrub: (pos: {left: number; top: number} | null) => void;
  },
): () => void {
  const over = plot.over;
  // Vertical scrolling stays the browser's, so a list of cards is still a list you can
  // scroll with a finger on a chart. Everything else is ours: `pan-y` also rules out the
  // browser's own pinch-zoom, which is what leaves the two-finger gesture free to be the
  // chart's. Not `none`, which would take the scroll with it.
  over.style.touchAction = 'pan-y';

  // Finger midpoint x (px, relative to the plot area) and the spread `d` between two
  // fingers — 1 for a single finger, so the ratio stays 1 and a one-finger gesture could
  // never zoom even if it reached this arithmetic.
  const fr = {x: 0, d: 1};
  const to = {x: 0, d: 1};
  let rect = over.getBoundingClientRect();
  let anchorSpan = 0;
  let anchorVal = 0;

  // Where a single finger is, clamped into the plot area: uPlot reads a cursor position
  // as a pixel inside the plot, and a finger a little over the edge of a row-height chart
  // means the first or the last sample rather than no sample at all.
  //
  // Client coordinates rather than the Touch that reported them, because a tap is committed
  // on the lift from the point it went down at — which outlives its Touch (see `tap`).
  const scrubPos = (clientX: number, clientY: number) => ({
    left: Math.min(Math.max(clientX - rect.left, 0), rect.width),
    top: Math.min(Math.max(clientY - rect.top, 0), rect.height),
  });

  const storePos = (t: {x: number; d: number}, e: TouchEvent) => {
    const t0 = e.touches[0];
    if (!t0) return;
    const t0x = t0.clientX - rect.left;
    const t1 = e.touches[1];
    if (!t1) {
      t.x = t0x;
      t.d = 1;
    } else {
      const t1x = t1.clientX - rect.left;
      t.x = (t0x + t1x) / 2;
      t.d = Math.max(Math.abs(t1x - t0x), MIN_FINGER_SPREAD);
    }
  };

  // Re-anchor the gesture to the current scale and finger positions. Called on
  // touchstart and whenever the finger count changes mid-gesture, so `fr.d` and `to.d`
  // are always measured with the same number of fingers — otherwise lifting one finger
  // collapses `to.d` to 1 and zooms way out.
  let anchoredCount = 0;
  const anchor = (e: TouchEvent) => {
    rect = over.getBoundingClientRect();
    storePos(fr, e);
    anchoredCount = e.touches.length;
    const {min, max} = plot.scales.x;
    anchorSpan = (max ?? 0) - (min ?? 0);
    anchorVal = plot.posToVal(fr.x, 'x');
  };

  let rafPending = false;
  const applyRange = () => {
    rafPending = false;
    const {min, max} = pinchWindow({
      anchorSpan,
      anchorVal,
      midPct: rect.width > 0 ? to.x / rect.width : 0,
      spreadRatio: fr.d / to.d,
      bounds: bounds(),
    });
    onRange(min, max);
  };

  // The one-finger gesture: where the lock is measured from, and what it locked to. `start`
  // can be re-seated mid-gesture by a pinch that loses a finger, which is why it is not the
  // same thing as `tap` below.
  let start: {x: number; y: number} | null = null;
  let lock: TouchLock = null;

  // Where a tap would land, while this gesture can still be one: the point a single finger
  // went down at, held until something rules a tap out — a second finger, or the finger
  // travelling far enough to lock an axis either way.
  //
  // It exists because the playhead now stays where it is put, which is what makes scrubbing
  // on touchstart wrong. A finger that turns out to be scrolling the cards would park the
  // mark wherever it happened to land, and there is no longer a "put the cursor away" that
  // could take it back off — that null only takes the tooltip now. So a one-finger gesture
  // says nothing until it is known to be a scrub, and a tap — a gesture that never locks at
  // all — commits here on the lift instead. Six pixels of travel is the whole delay for a
  // drag (see LOCK_PX), and a tap has no travel to wait for.
  let tap: {x: number; y: number} | null = null;

  const onStart = (e: TouchEvent) => {
    rect = over.getBoundingClientRect();
    if (e.touches.length === 1) {
      const t0 = e.touches[0]!;
      // No preventDefault: until this finger has picked a direction the scroller may
      // still want it, and a cancelled touchstart is a card list that cannot be
      // scrolled from the chart that covers it.
      start = {x: t0.clientX, y: t0.clientY};
      tap = start;
      lock = null;
      return;
    }
    // A second finger means the window, not the trace. Take the gesture — the browser
    // has no use for it under `pan-y` anyway — and put the cursor away, so the tooltip
    // isn't left standing on an instant nobody is pointing at any more. The playhead is not
    // what goes with it: a pinch crops, and cropping does not decide what the page is
    // reading.
    e.preventDefault();
    start = null;
    tap = null;
    lock = null;
    onScrub(null);
    anchor(e);
  };

  const onMove = (e: TouchEvent) => {
    if (e.touches.length === 1) {
      const t0 = e.touches[0]!;
      if (lock === 'scroll') return;
      // A pinch that lost a finger: what is left is one finger, so it is a cursor, and
      // its direction is decided from where it stands now rather than from where two
      // fingers began. Without this it would scrub for ever without ever locking, and so
      // could never hand a vertical drag back to the list.
      if (!start) start = {x: t0.clientX, y: t0.clientY};
      if (lock == null) {
        lock = lockAxis(t0.clientX - start.x, t0.clientY - start.y);
        // Still too small to say which gesture this is, and so nothing said: the mark stays
        // where it was until the finger is known to be reading the trace rather than
        // reaching for the next card. Under LOCK_PX it may also still be a tap, which lands
        // on the lift.
        if (lock == null) return;
        // It has travelled, either way, so it is not a tap.
        tap = null;
        // Handed to the scroller: the page is about to move under the chart, and a playhead
        // placed where the finger happened to pass is not something anyone asked for.
        // Nothing was placed on the way here, so there is nothing to take back — which is
        // the whole reason this waits for the lock before it scrubs at all.
        if (lock === 'scroll') return;
      }
      // Once the finger is ours it stays ours, and the default goes — which also stops
      // the browser synthesising the mouse events that would otherwise arm uPlot's own
      // drag-select and crop to wherever the finger left off.
      if (lock === 'scrub') e.preventDefault();
      onScrub(scrubPos(t0.clientX, t0.clientY));
      return;
    }
    e.preventDefault();
    // A finger arrived or left: everything below is measured against the anchor, so
    // re-anchor rather than reading this frame against a spread that no longer means
    // what it did.
    if (e.touches.length !== anchoredCount) {
      anchor(e);
      return;
    }
    storePos(to, e);
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(applyRange);
    }
  };

  const onEnd = (e: TouchEvent) => {
    if (e.touches.length > 0) return;
    // A gesture that never locked an axis and never took a second finger is a tap, and this
    // is where it lands: the instant under the finger, named once, on the lift.
    if (tap) onScrub(scrubPos(tap.x, tap.y));
    // The cursor goes when the last finger does — the same thing a mouse leaving the plot
    // does, and for the same reason: there is nothing under the pointer any more. The
    // playhead stays where it was put, which is the point of having placed it, so this is
    // only the tooltip going. Which is also why it follows the tap above rather than
    // replacing it: the tap names the instant, and this takes the label off it.
    if (lock !== 'scroll') onScrub(null);
    start = null;
    tap = null;
    lock = null;
  };

  // A gesture the system took away rather than one a hand finished. No tap to commit: the
  // browser's scroller claiming a finger is precisely the case a parked playhead must not
  // come out of. Everything else about it is the end of a gesture.
  const onCancel = (e: TouchEvent) => {
    tap = null;
    onEnd(e);
  };

  // Safari's own two-finger gesture, which it fires alongside the touch events and which
  // `touch-action` alone has not always been enough to talk it out of. Refused here, on
  // the plot area only, so a pinch on a chart crops the chart instead of zooming the page
  // — everywhere else on the page the browser's zoom is untouched. Not a standard event,
  // hence the bare string; other browsers simply never fire it.
  const blockPageZoom = (e: Event) => e.preventDefault();

  over.addEventListener('touchstart', onStart, {passive: false});
  over.addEventListener('touchmove', onMove, {passive: false});
  over.addEventListener('touchend', onEnd);
  over.addEventListener('touchcancel', onCancel);
  over.addEventListener('gesturestart', blockPageZoom);

  return () => {
    over.removeEventListener('touchstart', onStart);
    over.removeEventListener('touchmove', onMove);
    over.removeEventListener('touchend', onEnd);
    over.removeEventListener('touchcancel', onCancel);
    over.removeEventListener('gesturestart', blockPageZoom);
  };
}

// Pixels per line, for the wheel events that count in lines rather than pixels (Firefox
// with a mouse wheel, mostly). Roughly a line of text, which is what the OS meant by one.
const WHEEL_LINE_PX = 16;

// How much one pixel of a pinch's ctrl-wheel delta scales the window: e^(deltaY × this).
// Chrome reports a trackpad pinch in small deltas (a few per event, ~100 over a deliberate
// pinch), so this makes one such pinch roughly halve or double the window — about what the
// same hand does to a photo.
const PINCH_PER_PX = 0.01;

/**
 * How far a wheel event scrolls sideways, in pixels — or null when it is not a sideways
 * scroll at all, and so not ours.
 *
 * Mostly sideways only: a trackpad never scrolls perfectly straight, so it is the larger of
 * the two axes that decides, per event. And never a ctrl-wheel, which is how a trackpad
 * pinch arrives — a chart's zoom (see attachTrackpadGestures), the map's own on the map.
 *
 * Shared by the two things a sideways swipe moves: a chart's window (attachTrackpadGestures) and,
 * on the map, the playhead (useWheelScrub).
 */
export function sidewaysWheelPx(e: WheelEvent): number | null {
  if (e.ctrlKey) return null;
  if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return null;
  return wheelPx(e, e.deltaX);
}

// One of a wheel event's deltas in pixels, whatever unit the event counted it in.
const wheelPx = (e: WheelEvent, delta: number): number =>
  e.deltaMode === WheelEvent.DOM_DELTA_LINE ? delta * WHEEL_LINE_PX : delta;

/**
 * The trackpad's two gestures on the plot, the desktop half of the two-finger ones above:
 * same window, same clamp (see pinchWindow), same `onRange`.
 *
 *   a sideways swipe — slides the window. Also shift and a mouse wheel, which the browser
 *                      reports the same way. Only a scroll that is mostly sideways (see
 *                      sidewaysWheelPx): a vertical one is the page's, so the list of cards
 *                      still scrolls with the pointer over a chart. Taken even at the end of
 *                      the project, where the window can't move any further: handed back, a
 *                      sideways swipe there is the browser's back gesture, and the page would
 *                      navigate away from under a hand that was reading the evening.
 *   a pinch          — zooms the window about the pointer, which stays over the instant it
 *                      was over. Arrives two ways: as a ctrl-wheel in Chrome, Firefox and
 *                      Edge (also ctrl and a mouse wheel, deliberately the same thing), and
 *                      as Safari's own `gesturechange`. Either way the page's zoom is
 *                      refused on the plot — everywhere else it is untouched.
 *
 * Kept apart from attachTouchGestures, since a wheel event is no touch and a live chart
 * — which has no window to move — gets neither.
 */
export function attachTrackpadGestures(
  plot: uPlot,
  {
    bounds,
    onRange,
  }: {
    // As for attachTouchGestures.
    bounds: () => [number, number];
    onRange: (min: number, max: number) => void;
  },
): () => void {
  const over = plot.over;
  // What the events since the last frame asked for: a trackpad reports far more often than
  // a display draws, so they add up here and each frame commits once. Pixels of sideways
  // scroll, and a factor on the window's width with the pointer it is anchored at (client
  // pixels, measured against the plot once per frame rather than once per event).
  let pendingPx = 0;
  let pendingScale = 1;
  let pointerClientX = 0;
  let rafPending = false;

  const apply = () => {
    rafPending = false;
    const rect = over.getBoundingClientRect();
    const width = rect.width;
    const {min, max} = plot.scales.x;
    const px = pendingPx;
    const scale = pendingScale;
    pendingPx = 0;
    pendingScale = 1;
    if (width <= 0 || min == null || max == null) return;
    const span = max - min;
    const midPct = Math.min(
      Math.max((pointerClientX - rect.left) / width, 0),
      1,
    );
    // A pan is a pinch that didn't pinch. Content follows the fingers the way a scrolled
    // page does: a swipe to the left (positive deltaX) moves on to later in the evening.
    // The zoom's fixed point is the instant under the pointer, carried along by the pan.
    const next = pinchWindow({
      anchorSpan: span,
      anchorVal: min + (px / width + midPct) * span,
      midPct,
      spreadRatio: scale,
      bounds: bounds(),
    });
    if (next.min !== min || next.max !== max) onRange(next.min, next.max);
  };

  const schedule = (clientX: number) => {
    pointerClientX = clientX;
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(apply);
    }
  };

  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) {
      // A pinch: fingers apart is a negative deltaY, which narrows the window.
      e.preventDefault();
      pendingScale *= Math.exp(wheelPx(e, e.deltaY) * PINCH_PER_PX);
      schedule(e.clientX);
      return;
    }
    const px = sidewaysWheelPx(e);
    if (px == null) return;
    e.preventDefault();
    pendingPx += px;
    schedule(e.clientX);
  };

  // Safari's pinch, which never becomes a ctrl-wheel: a `scale` relative to where the
  // gesture began, so each event is read against the one before it. Not a standard event
  // (hence the casts); other browsers never fire it.
  //
  // Not for a finger: iOS fires these alongside the touches attachTouchGestures already
  // reads as a pinch, and taking both would zoom twice. The page zoom on `gesturestart` is
  // refused there too (see blockPageZoom), so all the start does here is re-anchor.
  let touching = false;
  let lastScale = 1;
  type GestureEvent = Event & {scale: number; clientX: number};
  const onGestureStart = () => {
    lastScale = 1;
  };
  const onGestureChange = (e: Event) => {
    if (touching) return;
    e.preventDefault();
    const {scale, clientX} = e as GestureEvent;
    if (scale <= 0) return;
    pendingScale *= lastScale / scale;
    lastScale = scale;
    schedule(clientX);
  };
  const onTouchStart = () => {
    touching = true;
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (e.touches.length === 0) touching = false;
  };

  // One signal for every listener, so the teardown can't miss one. The wheel is not passive:
  // cancelling it is the whole point — to keep the page from scrolling sideways, the back
  // gesture from firing, and the page from zooming under a pinch.
  const listeners = new AbortController();
  const {signal} = listeners;
  over.addEventListener('wheel', onWheel, {passive: false, signal});
  over.addEventListener('gesturestart', onGestureStart, {signal});
  over.addEventListener('gesturechange', onGestureChange, {signal});
  over.addEventListener('touchstart', onTouchStart, {passive: true, signal});
  over.addEventListener('touchend', onTouchEnd, {signal});
  over.addEventListener('touchcancel', onTouchEnd, {signal});
  return () => listeners.abort();
}
