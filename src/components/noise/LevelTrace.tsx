import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent,
  type Ref,
  type SetStateAction,
} from 'react';
import {Box, HStack, Text} from '@chakra-ui/react';
import uPlot from 'uplot';
import {
  subscribeToClock,
  subscribeToFrames,
  useNoiseBuffers,
  useNoiseLive,
} from './context';
import {GAP_THRESHOLD_S, STORED_GAP_THRESHOLD_S, WINDOW_S} from './noise';
import {
  alignedBuffers,
  alignedSeries,
  bufferColumn,
  seriesByKey,
  traceColumn,
  traceData,
  type SeriesKey,
} from './series';
import {
  formatDb,
  isRangeKey,
  pickedWeightings,
  rangeKey as rangeKeyOf,
  seriesLabel,
  type PickedSeries,
} from './level';
import {type SeriesTraces} from './projectLogs';
import {themeHex} from '../../theme-noise';
import {
  exceedsLimit,
  limitAt,
  formatLimitDb,
  limitLabel,
  limitSegments,
  type LimitLine,
  type LimitSeries,
} from './limitLines';
import {clampTo, MINUTE_MS} from './timeframe';
import {
  axisBase,
  PLAYHEAD_CASING,
  playheadHead,
  CHART_PADDING,
  cursorAnchor,
  dbAxis,
  dbLevelAxis,
  DRAG_MIN_PX,
  fmtHourMinute,
  instantLabel,
  labelStride,
  makeSampleGapsRefiner,
  type GapsFn,
  MIN_PLOT_HEIGHT,
  plotHeight,
  timeGridStepS,
  useLatest,
  X_AXIS_H,
  zonedDate,
} from './chartUtils';
import {
  CHART_READOUT_STYLE,
  ChartTooltip,
  ChartTooltipReadings,
} from './ChartTooltip';
import {ChartPill} from './ChartPill';
import {ignoredAt, IGNORED_OPACITY} from './rangeTags';
import {SelectionMenu} from './SelectionMenu';
import {
  isPlayheadPinned,
  PINNED_PLAYHEAD_CSS,
  setPlayheadPinned,
} from './playheadPin';
import {
  attachTouchGestures,
  attachTrackpadGestures,
} from './uplotTouchGestures';
import {usePlayheadEffect, type DeviceWindows} from './projectView';

// A level trace: a line per monitor per picked window, a sparse label up each side, and a
// tooltip for what the lines are. The section's only time chart — a device page once had
// a bigger one of its own, with nine toggleable lines and a legend and a zoom, and the
// same monitor read differently depending on which page you opened it from. This one is
// sized by whatever box it is given (down to MIN_PLOT_HEIGHT), which is what let the two
// become one: a card's row and a page's panel are the same chart at two heights.
//
// A chart of the place and not of its monitors, which is the whole reason the lines are
// windowed: a monitor's history covers the event wherever it stood, so drawn whole under
// one location it would plot every other stage it visited. Clipped, consecutive monitors
// read as one continuous trace of the location — and the chart is drawn even where there
// is nothing to plot, because an empty pair of axes says "nothing was measured here" and
// a missing chart says nothing at all.
//
// Which quantities it plots is the header's choice: every picked series is a column — of
// the stored payload when not live, of the rolling buffer when live — and neither side
// computes anything the device did not report. Usually one, because usually one is the
// question; several when the question is a comparison, which is the reason the pick is a
// set at all.
//
// Colour attributes the quantity and the name attributes the monitor, which is the whole
// legend this chart has:
//
//   across kinds     — each is its own shade off the series table (yellow through red, see
//                      theme-noise), the same shade the number in it is printed in, so
//                      three lines are told apart without a key.
//   across weightings — nothing: a kind's dB(A) and dB(C) are one measurement under a
//                      different filter and share a colour by design, so LAeq,5m and
//                      LCeq,5m drawn together are two lines of one shade. They are nested
//                      the way the windows are (C ≥ A, the weighting being what is
//                      subtracted), so which is which is legible from the picture; what
//                      names them is the card's readouts and this one's tooltip, which
//                      prints the series in full for exactly this reason.
//   within one       — every monitor of a series draws in that one colour: two monitors at
//                      a location are two readings of the same place, and the useful thing
//                      to see is the envelope they make. Which of them is which is what the
//                      header's names and this one's tooltip are for.
//
// So there is still no legend of its own: at row height it would cost more of the trace
// than it explained, and on the device page the tile row above the chart already is one.
//
// Lines only, with no area under them: where a level is over its limit the chart's ground
// goes red behind it (see drawBreaches), which says the one thing an area was kept for.
//
// Two sources, one shape, chosen by `live`:
//   live off — the devices' whole stored history at one point per minute, already on a
//              shared x (see alignedSeries). uPlot clips it to the x-scale and reduces
//              it to min/max per pixel column itself, so cropping the timeline is a
//              redraw here and no work at all upstream.
//   live on  — the layout's rolling MQTT buffers, merged onto one x and re-projected
//              once a second over their last WINDOW_S, so a row moves while you watch.

// What each monitor read at the sample the cursor is on, in each series drawn — the body of
// the tooltip, and the only place this chart names either its monitors or its series in
// full. Colour says which *kind* a line is (see above) and nothing else: every monitor of a
// series shares it, and so do a kind's two weightings, so a hover is how both are asked.
//
// Monitor-outer, series-inner, so a monitor's readings arrive as a run: the tooltip is read
// as "what is this one saying", not as "what is the 5-minute Leq everywhere".
//
// uPlot snaps `idx` to the nearest sample however far away it is, so a hover over a gap
// would otherwise report the reading on the far side of it. Past the same threshold that
// breaks the line, there is nothing under the pointer and the tooltip says only when.
//
// A monitor with no value at that sample is left out rather than printed as a dash: it
// was either silent or standing somewhere else, and the masked line already shows which
// by not being there.
//
// Each reading also says whether crew set it aside at that sample (a tag over the whole chart
// or over that monitor) and whether it is above a limit in force for its series — the same
// two things the chart draws as a faded line and a red wash, so the tooltip agrees with what
// is under the pointer — the latter as the limit in force itself (see limitAt), which the
// tooltip prints and compares the reading against.
type TipReading = {
  deviceId: string;
  series: SeriesKey;
  db: number;
  ignored: boolean;
  limit: number | null;
};

function readingsAt(
  u: uPlot,
  lines: DeviceWindows[],
  picked: readonly SeriesKey[],
  envelope: boolean,
  gapThresholdX: number,
  limits: readonly LimitLine[],
  tags: readonly ChartTag[],
): TipReading[] {
  const idx = u.cursor.idx;
  if (idx == null) return [];
  const dataX = u.data[0]![idx] as number | undefined;
  const cursorX = u.posToVal(u.cursor.left ?? -1, 'x');
  if (dataX == null || Math.abs(cursorX - dataX) > gapThresholdX) return [];
  const atMs = dataX * 1000;
  const out: TipReading[] = [];
  for (const [d, {deviceId}] of lines.entries()) {
    const ignored = ignoredAt(tags, deviceId, atMs);
    for (const [s, series] of picked.entries()) {
      // Never counted out here: where a column sits is the projection's layout, and a
      // reader that worked it out for itself would go on printing plausible levels
      // attributed to the wrong monitor the day the layout moved.
      const db = u.data[traceColumn(s, d, lines.length, envelope)]?.[idx];
      if (db == null) continue;
      out.push({
        deviceId,
        series,
        db,
        ignored,
        limit: limitAt(limits, series, atMs),
      });
    }
  }
  return out;
}

// Whether a keystroke is somebody writing rather than reaching for a shortcut. The
// dialogs on this page are full of fields, and one of them may well be open over a
// row the pointer is still resting on.
const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

// A colour at 10 %, for the washes behind the trace — ignored stretches and breaches — so
// they read as ground rather than as marks competing with the lines. Drawn over the grid
// (see the drawAxes hook), which shows through. An 8-digit hex rather than `color-mix()`,
// which a canvas `fillStyle` on an older phone may not parse: the suffix is only legal
// because every token resolves to a 6-digit hex, which theme-noise.test.ts asserts for all
// of them.
const wash = (color: string) => `${color}1a`;

// The closest two time labels may sit, which decides how many grid lines go
// unlabelled between them. Sized for "22:15" at the axis font with room to breathe —
// the axis prints nothing wider, whatever the crop.
const X_LABEL_SPACE = 48;

// Minimum pixels between vertical lines, which is what picks the step off
// timeGridStepS' ladder. Generous, because a row is only a few hundred pixels wide
// and the grid is orientation, not a scale to measure against.
const X_GRID_SPACE = 56;

// A limit's dash, on and off. Short enough to read as a rule at row height rather than as
// a row of ticks, and the pattern is what carries "this is not a measurement" where the
// colour cannot — colour is never the only cue in this section.
const LIMIT_DASH = [4, 3];

// The rule's own width, in CSS pixels.
const LIMIT_WIDTH_PX = 1;
// The radius of the dot at each end of a limit's rule, in CSS pixels.
const LIMIT_DOT_PX = 2;

// The casing under a line, shared by the traces (while the chart draws more than one) and the
// limit rules: the same line again in the plot's ground, this much wider on each side, in CSS
// pixels. It is what keeps two lines apart where they cross — two traces, or a rule over the
// trace it bounds, which share a shade by design and would otherwise merge. A casing rather
// than a canvas shadow, which has an offset and a blur but nothing that spreads it evenly.
const LINE_CASING_PX = 1;

// uPlot keeps the paths it last drew on each series, which its types leave out.
type SeriesWithPaths = uPlot.Series & {_paths?: uPlot.Series.Paths | null};

// Saves the context and clips it to the plotting area — what every hand-drawn mark here
// starts with: they are drawn in the scale's own coordinates, and the axes' gutters are not
// part of it. The caller restores.
function clipToPlot(u: uPlot): CanvasRenderingContext2D {
  const ctx = u.ctx;
  ctx.save();
  ctx.beginPath();
  ctx.rect(u.bbox.left, u.bbox.top, u.bbox.width, u.bbox.height);
  ctx.clip();
  return ctx;
}

// The casing under a line `lineWidth` device pixels wide: `path` stroked in the plot's
// ground, LINE_CASING_PX wider on each side — the one outline the traces and the limit rules
// share. `dash` for a dashed line, whose casing is dashed along with it rather than solid
// under it, so it thickens each dash instead of filling the gaps between them. A closed shape
// that is filled rather than stroked — a limit's end dot — is cased by stroking its outline at
// a `lineWidth` of 0, which rings it by exactly the casing.
//
// Draws into whatever clip and state the caller has set up, and leaves the style changed:
// every caller is inside a save/restore of its own.
function strokeCasing(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  lineWidth: number,
  dash: readonly number[] = [],
): void {
  ctx.strokeStyle = themeHex('chart.ground');
  ctx.lineWidth = lineWidth + 2 * LINE_CASING_PX * uPlot.pxRatio;
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash);
  ctx.stroke(path);
}

// The casing of whichever line uPlot strokes after `sIdx`, off the path it has already built
// for it and inside the same gaps clip it strokes that path in — so a casing breaks where its
// line does. Laid from the drawSeries hook of the line before, which puts it over every line
// drawn earlier and under its own; the first line has nothing before it to be kept apart from,
// and gets none. Nothing for a series that draws no line — the envelope, which is width 0.
//
// From drawSeries and not earlier because that is the first moment the paths are sure to be
// fresh: uPlot drops them on every scale change and rebuilds them all just before it strokes
// the first line.
function drawNextCasing(u: uPlot, sIdx: number): void {
  const next = u.series.findIndex((s, i) => i > sIdx && s.show);
  const series = u.series[next] as SeriesWithPaths | undefined;
  const paths = series?._paths;
  if (!series?.width || !paths?.stroke) return;
  const ctx = clipToPlot(u);
  if (paths.clip) ctx.clip(paths.clip);
  strokeCasing(ctx, paths.stroke as Path2D, series.width * uPlot.pxRatio);
  ctx.restore();
}

/**
 * The permitted levels, over the traces they are permitted for.
 *
 * Each in the shade of the series it is written against and dashed where that series' own
 * line is solid, which between them are the two things a rule has to say: which of the lines
 * on this chart it bounds, and that it is not one of them. Only the limits whose series is
 * picked are drawn at all (see limitSegments) — so the header's menu brings a rule and the
 * line it belongs to into view together.
 *
 * Over a casing of the plot's ground, as wide as the traces' own (see LINE_CASING_PX),
 * because the shade that ties a rule to its trace is also what buries it in one: a yellow dash
 * over a yellow line is a rule you have to hunt for, and where the trace meets the rule is
 * exactly where a limit matters most. The edge of ground separates the two without giving the
 * rule a hue of its own to be mistaken for another measurement.
 *
 * The line alone, with no figure lettered on it. What a rule is for is seeing at a glance
 * whether the trace is under it, and for that the height *is* the reading — the dB grid
 * beside it already places the line on the axis, and a number repeated on every rule on
 * every card was type in the middle of the plot competing with the levels it was describing.
 * The figure is edited, and read back, in the dialog that sets it.
 *
 * A `draw` hook, where the playhead above is deliberately a DOM line — and the difference
 * is worth stating, because the two look like the same problem. That comment is about cost
 * per pointer frame: the playhead moves with the hand, and a full redraw of every card's
 * plot to move one line is what it buys its way out of. A limit moves only when the x scale
 * or the plot's size does, which is when uPlot redraws anyway, so the hook here is free —
 * and it draws the thing a `<div>` would make awkward: a rule bounded at both ends in x.
 *
 * Device pixels throughout, which is the whole of what makes canvas work here and the one
 * thing easy to get silently wrong. Positions come from valToPos' third argument, the `true`
 * makeSampleGapsRefiner also passes; the stroke and the dash are written in CSS pixels and
 * scaled by `uPlot.pxRatio`, exactly as uPlot scales its own stroke widths. Skip that and on
 * a retina screen the rule comes out a hairline, which looks like a styling choice rather
 * than a bug.
 */
function drawLimits(
  u: uPlot,
  limits: readonly LimitLine[],
  // What the chart is reading: the picked series and their weightings' `Leq,T` (see
  // drawnKeysRef).
  picked: readonly LimitSeries[],
): void {
  if (limits.length === 0) return;
  const {min, max} = u.scales.x;
  if (min == null || max == null) return;
  const segments = limitSegments(limits, picked, min, max);
  if (segments.length === 0) return;

  // Read per draw rather than closed over: uPlot itself re-reads it on a dppxchange, which
  // is what dragging a window between two displays fires.
  const ratio = uPlot.pxRatio;
  const ctx = clipToPlot(u);

  const [floor, ceiling] = dbAxis.range;

  // Positions once, since both passes below stroke the same geometry.
  const rules = segments.map(({series, decibels, from, to}) => ({
    // The shade of the line it bounds, which is what ties the two together where several
    // series are picked and each has a limit of its own: a rule and its trace are one
    // statement about one quantity. What keeps it from reading as another measurement is
    // the dash — the form, not the hue. Two weightings of a quantity share a shade by
    // design (see the series table), and so do their limits.
    // A `Leq,T` limit is drawn in the neutral its Leq is printed in (see chart.range).
    stroke: themeHex(
      isRangeKey(series) ? 'chart.range' : seriesByKey(series).color,
    ),
    // Clamped to the axis, which is fixed at 30–110 (see dbAxis): a peak limit written at
    // 120 has to be drawn somewhere, and hard against the top of the plot is the honest
    // place. Dropping the line instead would be the worse answer — a limit nobody can see
    // is one nobody knows is set — and a rule pinned to the top edge reads as "above
    // anything this chart can show", which is what it is.
    //
    // Half the stroke down from a whole pixel, so it lands on a row of them rather than
    // straddling two — the same reason the playhead carries a negative half-pixel margin.
    y: Math.round(u.valToPos(clampTo(decibels, floor, ceiling), 'y', true)) + ratio / 2, // prettier-ignore
    x0: Math.round(u.valToPos(from, 'x', true)),
    x1: Math.round(u.valToPos(to, 'x', true)),
  }));

  // Every rule ends in a dot at both ends, in its shade — what says "from here to here" where
  // a dash alone just stops, which matters most for a `Leq,T` limit, whose window is what
  // its figure is averaged over (see rangeLeqs). Only an end that is actually on screen: a
  // segment cut by the crop starts or stops at the plot's edge, and that edge is not the
  // limit's.
  const dots = segments.flatMap(({from, to}, i) => {
    const {stroke, y, x0, x1} = rules[i]!;
    const dot = (x: number) => ({stroke, x, y});
    return [...(from > min ? [dot(x0)] : []), ...(to < max ? [dot(x1)] : [])];
  });
  const dotRadius = LIMIT_DOT_PX * ratio;
  const rulePath = (
    {y, x0, x1}: (typeof rules)[number],
    path = new Path2D(),
  ) => {
    path.moveTo(x0, y);
    path.lineTo(x1, y);
    return path;
  };
  const dotPath = ({x, y}: (typeof dots)[number], path = new Path2D()) => {
    path.moveTo(x + dotRadius, y);
    path.arc(x, y, dotRadius, 0, 2 * Math.PI);
    return path;
  };

  // Every casing, then every rule and dot — two passes rather than a casing and its rule per
  // segment. Limits are allowed to overlap (see the schema), and two decibels can be a pixel
  // or two apart: interleaved, the second rule's casing would cut the first one's line. One
  // path for all the rules and one for all the dots, so the casings are two strokes.
  const lineWidth = LIMIT_WIDTH_PX * ratio;
  const dash = LIMIT_DASH.map((d) => d * ratio);
  const allRules = new Path2D();
  for (const rule of rules) rulePath(rule, allRules);
  strokeCasing(ctx, allRules, lineWidth, dash);
  if (dots.length > 0) {
    const allDots = new Path2D();
    for (const dot of dots) dotPath(dot, allDots);
    strokeCasing(ctx, allDots, 0);
  }

  // The rules, each in its own series' shade, and the dots over their ends.
  ctx.lineWidth = lineWidth;
  ctx.setLineDash(dash);
  for (const rule of rules) {
    ctx.strokeStyle = rule.stroke;
    ctx.stroke(rulePath(rule));
  }
  for (const dot of dots) {
    ctx.fillStyle = dot.stroke;
    ctx.fill(dotPath(dot));
  }

  ctx.restore();
}

// What crew tagged on this chart, as a wash under the trace: a band over each range and a
// hairline at each marker. Drawn on `drawAxes`, over the grid and before the series, so the
// level stays readable through it — a stretch set aside is still a stretch someone may want
// to read.
//
// Clipped to the plot area and positioned in canvas pixels, the same rules drawLimits
// follows; a range half off the crop is simply cut by the clip.
//
// Only for tags that cover the whole chart: one monitor's ignored stretch is its line
// fading out (see drawIgnoredLines), and a band behind every line would say the others
// were set aside too.
// A hairline down the whole plot at one x in canvas pixels, snapped to the pixel grid so
// it stays crisp. The context's stroke style and width are the caller's.
function strokeRule(u: uPlot, ctx: CanvasRenderingContext2D, x: number): void {
  const at = Math.round(x) + uPlot.pxRatio / 2;
  ctx.beginPath();
  ctx.moveTo(at, u.bbox.top);
  ctx.lineTo(at, u.bbox.top + u.bbox.height);
  ctx.stroke();
}

function drawTags(u: uPlot, tags: readonly ChartTag[]): void {
  if (tags.length === 0) return;
  const ratio = uPlot.pxRatio;
  const color = themeHex('chart.ignored');
  const ctx = clipToPlot(u);

  ctx.fillStyle = wash(color);
  ctx.strokeStyle = color;
  ctx.lineWidth = ratio;
  for (const {start, end} of tags) {
    const x0 = u.valToPos(start / 1000, 'x', true);
    if (end == null) {
      strokeRule(u, ctx, x0);
    } else {
      const x1 = u.valToPos(end / 1000, 'x', true);
      ctx.fillRect(x0, u.bbox.top, x1 - x0, u.bbox.height);
    }
  }

  ctx.restore();
}

// Where crew left a comment on this chart, as a hairline down the full plot at its start and,
// for a range, at its end — in its label's outline colour (`chart.rule`, see
// CHART_READOUT_STYLE), so the label reads as hung off the line. On the canvas, under the trace.
function drawCommentRules(u: uPlot, comments: readonly ChartComment[]): void {
  if (comments.length === 0) return;
  const ratio = uPlot.pxRatio;
  const ctx = clipToPlot(u);
  ctx.strokeStyle = themeHex('chart.rule');
  ctx.lineWidth = ratio;
  for (const {start, end} of comments) {
    for (const at of end == null ? [start] : [start, end]) {
      strokeRule(u, ctx, u.valToPos(at / 1000, 'x', true));
    }
  }
  ctx.restore();
}

// Where a line on this chart reads above a limit in force for its series, as a red wash
// behind the trace — the same kind of mark the ignored stretches get in grey (see drawTags),
// so a glance along a card finds the loud stretches the way it finds the set-aside ones.
// Drawn on `drawAxes` with them, over the grid and under the series.
//
// Read off what the plot is drawing rather than recomputed from the logs, so it follows the
// chart in both modes — the stored minutes and the live buffer alike. A sample is over when
// any limit for its column's series is in force at it and the value is strictly above it
// (sitting exactly on a limit is within it, as on the timeline — see limitBreaches). Each
// sample stands until the next one, so a breached minute washes the whole minute.
//
// Readings crew set aside don't count: they are left out of the envelope already, and a
// monitor's own columns skip the stretches tagged for it or for everyone. One path for
// every span, so overlapping breaches from several lines are one wash rather than stacking
// into a darker one.
//
// Returned as epoch-ms spans, sorted and merged, as well as painted: the hover reads them back
// to put the over-limit pill on the stretch under the pointer (see hoverPill), off exactly
// what was washed rather than a second opinion of it. Beside them, the breaches unmerged, each
// as the limit it broke over the stretch it broke it — which is what the pill names, and which
// the merge would lose. A `Leq,T` limit's breach is the limit itself: its bounds are its hours,
// which is what its name is spelled with (see limitLabel).
//
// A sample run is also closed where the limit in force changes under it, so a run is broken
// against one figure and the pill never names a limit that wasn't standing at the pointer.
function breachSpans(
  u: uPlot,
  limits: readonly LimitLine[],
  picked: readonly SeriesKey[],
  // Which series and monitor a column is — or null for one not to read, which is every
  // monitor's own line where the envelope already stands for them.
  columnOf: (
    sIdx: number,
  ) => {series: SeriesKey; deviceId: string | null} | null,
  tags: readonly ChartTag[],
  // The `Leq,T` limits whose whole stretch came to more than they allow (see overRanges),
  // washed end to end: such a limit judges the stretch, not any one sample.
  overRanges: readonly LimitLine[],
): {spans: [number, number][]; breaches: LimitLine[]} {
  const none = {spans: [], breaches: []};
  const seriesLimited = limits.some((l) =>
    (picked as readonly string[]).includes(l.series),
  );
  if (!seriesLimited && overRanges.length === 0) return none;
  const {min, max} = u.scales.x;
  if (min == null || max == null) return none;

  const xs = u.data[0];
  const breaches: LimitLine[] = [...overRanges];
  for (let sIdx = 1; seriesLimited && sIdx < u.data.length; sIdx++) {
    const column = columnOf(sIdx);
    if (!column) continue;
    const {series, deviceId} = column;
    const ys = u.data[sIdx]!;
    // The open run, in plot seconds, and the limit it is over.
    let run: {start: number; decibels: number} | null = null;
    const close = (end: number) => {
      if (run == null) return;
      breaches.push({
        start: run.start * 1000,
        end: end * 1000,
        series,
        decibels: run.decibels,
      });
      run = null;
    };
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i]!;
      const y = ys[i];
      const limit =
        y != null && x >= min && x < max
          ? limitAt(limits, series, x * 1000)
          : null;
      const over =
        y != null &&
        limit != null &&
        exceedsLimit(y, limit) &&
        !ignoredAt(tags, deviceId, x * 1000);
      if (run && (!over || run.decibels !== limit)) close(x);
      if (over) run ??= {start: x, decibels: limit};
    }
    // A run still open at the last sample stands for that sample only.
    close(xs[xs.length - 1] ?? min);
  }
  const kept = breaches.filter((b) => b.end > b.start);
  // Merged before painting, so overlapping breaches from several lines — and the samples'
  // runs where they meet the `Leq,T` hours — are one wash rather than a darker overlap.
  return {
    spans: mergeSpans(kept.map((b) => [b.start, b.end])),
    breaches: kept,
  };
}

// What the over-limit pill says at one instant (epoch ms): each limit broken then, as
// "Limit: 55 dB (LAeq,9h)" — the figure first, since that is what the pill is read for, and the
// series it is written against after it, named the way the limits dialog names it. Every breach
// standing at the instant rather than the strictest, since two series over two limits are two
// findings — but each limit once, however many monitors broke it.
function overLimitText(breaches: readonly LimitLine[], at: number): string {
  const limits = new Set(
    breaches
      .filter((b) => b.start <= at && at < b.end)
      .map(
        (b) =>
          `Limit: ${formatLimitDb(b.decibels)} dB (${limitLabel(b.series, b)})`,
      ),
  );
  return [...limits].join(' · ');
}

// The over-limit spans (see breachSpans) as the red wash, full height.
function drawBreaches(u: uPlot, spans: readonly [number, number][]): void {
  if (spans.length === 0) return;
  const area = new Path2D();
  for (const [start, end] of spans) {
    const x0 = u.valToPos(start / 1000, 'x', true);
    area.rect(
      x0,
      u.bbox.top,
      u.valToPos(end / 1000, 'x', true) - x0,
      u.bbox.height,
    );
  }
  const ctx = clipToPlot(u);
  ctx.fillStyle = wash(themeHex('chart.limit'));
  ctx.fill(area);
  ctx.restore();
}

// The ignored ranges of a tag list as the pixel spans a series' gaps are written in (see
// makeSampleGapsRefiner). Markers have no extent, so they cut nothing.
function ignoredSpans(u: uPlot, tags: readonly ChartTag[]): [number, number][] {
  return tags.flatMap(({start, end}) =>
    end == null
      ? []
      : [
          [
            Math.round(u.valToPos(start / 1000, 'x', true)),
            Math.round(u.valToPos(end / 1000, 'x', true)),
          ] as [number, number],
        ],
  );
}

// Two lists of spans as one, sorted and with overlaps folded together — the shape uPlot
// builds a series' clip from.
function mergeSpans(spans: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

// The other half of cutting ignored stretches out of every line (see the gaps refiner in
// the plot): the same lines again, faded, inside those stretches only. Each line's
// own path, in its own colour and width, so the faded run is visibly the same trace carrying
// on — and still broken wherever the monitor itself went quiet, since the sample gaps the
// solid line was cut by are cut out of this too.
function drawIgnoredLines(
  u: uPlot,
  // Per series, the ignored spans its own line was cut at — so a monitor's tag fades its
  // line and no other.
  ignoredBySeries: ReadonlyMap<number, [number, number][]>,
  sampleGaps: ReadonlyMap<number, [number, number][]>,
): void {
  const ratio = uPlot.pxRatio;
  const {left, top, width, height} = u.bbox;
  const ctx = u.ctx;

  u.series.forEach((series, i) => {
    const {_paths: paths} = series as SeriesWithPaths;
    const spans = ignoredBySeries.get(i) ?? [];
    if (i === 0 || spans.length === 0 || !paths?.stroke || !series.width)
      return;
    const stroke =
      typeof series.stroke === 'function' ? series.stroke(u, i) : series.stroke;
    if (typeof stroke !== 'string' || stroke === 'transparent') return;

    ctx.save();
    const inside = new Path2D();
    for (const [a, b] of spans) inside.rect(a, top, b - a, height);
    ctx.clip(inside);
    // Everything but the sample gaps: the plot's own rectangle with each gap cut out of it
    // by the even-odd rule.
    const gaps = sampleGaps.get(i) ?? [];
    if (gaps.length > 0) {
      const outside = new Path2D();
      outside.rect(left, top, width, height);
      for (const [a, b] of gaps) outside.rect(a, top, b - a, height);
      ctx.clip(outside, 'evenodd');
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = series.width * ratio;
    // Faded rather than dashed, so it can't be mistaken for a limit's rule — the reading is
    // still there, it just isn't being counted.
    ctx.globalAlpha = IGNORED_OPACITY;
    ctx.stroke(paths.stroke as Path2D);
    ctx.restore();
  });
}

// The playhead, drawn as a DOM line over the canvas rather than in it. A `draw` hook
// would mean a full redraw of every row's plot per pointer frame for a line that
// moves independently of the data; this is one style write. Inside u.over, so it is
// positioned in the plotting area's own coordinates (what valToPos returns) and
// clipped by it — no arithmetic against the container, and no line hanging off the
// end of a chart whose scale has moved past the playhead.
const PLAYHEAD_CLASS = 'noise-row-playhead';

// Hoisted, and not an inline object on the Box: Emotion re-serializes a fresh style
// object every time it sees one, and there is one of these per card on the list. A module
// constant is hashed once for the whole session.
const CHART_CSS = {
  // uPlot's own rubber band, which its stylesheet paints in 7 % black — invisible on
  // this chart. A translucent blue instead, the colour a selection is everywhere else on a
  // screen — so a sweep reads as "this is selected" rather than as one more of the chart's
  // own marks, and stays apart from the yellow of the crop it may become.
  //
  // It matters more than it did when the sweep committed a crop on mouse up and the band
  // was gone the same frame: it now stays up for as long as the selection menu is open,
  // as the only thing saying which range that menu is about.
  '& .u-select': {
    background: 'blue.400/25',
  },
  [`& .${PLAYHEAD_CLASS}`]: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    // A hairline: at row height the trace is only ~160 px of chart, and anything
    // thicker reads as a band over the samples it is meant to point at.
    width: '1px',
    // Centred on its instant rather than starting at it, so it marks the sample the
    // pointer is on rather than the pixel after it. In the margin rather than the
    // transform, which positionPlayhead writes and should hold nothing else.
    marginLeft: '-0.5px',
    background: 'chart.playhead',
    boxShadow: PLAYHEAD_CASING,
    // The cursor underneath it has to keep receiving the pointer, or the line would
    // stall the moment it caught up with what's moving it.
    pointerEvents: 'none',
    // Its head, a size up from the timeline's (see playheadHead): this is the taller mark.
    ...playheadHead(11, 12),
    // How it looks once a click has set it (see setPlayheadPinned).
    ...PINNED_PLAYHEAD_CSS,
  },
} as const;

// The props, as one shape per mode rather than a flag and five optionals: a cropped chart
// has a timeframe, a strip to move it in, a playhead to move and a stored trace to draw,
// and a live one has none of those. Split like this the compiler is what enforces the
// pairing — before, a caller could ask for a crop and pass no range, and the chart would
// scale itself to 1970 rather than fail to build.
// A tag as the chart draws it. `deviceId` null means every line on the chart (the event's
// or the place's own); otherwise only that monitor's lines.
export type ChartTag = {
  id: string;
  start: number;
  end: number | null;
  deviceId: string | null;
};

// How far a comment's label stands above the plot's top edge, in CSS pixels — into the gutter
// over it, so it covers less of the trace.
const COMMENT_LABEL_RAISE_PX = 8;
// How much room the overlay keeps above the plot for a label to be lifted into — clear of
// the trace while the pointer is under it (see liftComments). At least a label's height.
const COMMENT_LIFT_ROOM_PX = 24;

// A comment's label, as positioned by positionComments. Everything that follows the scale —
// where it stands, how wide it is, which way it hangs, whether a side is cut by the crop,
// whether it is lifted — is written straight onto the node as a style or a data attribute,
// in the same uPlot hook that redraws the canvas, so the two move in the same frame. Through
// React state it was a render behind, and visibly trailed the chart on every scroll.
//
// So this is the whole of its styling that reacts to those attributes, in one object
// Emotion hashes once. Hidden until positioned.
const COMMENT_LABEL = '[data-comment-label]';
const COMMENT_ITEM_CSS = {
  display: 'none',
  position: 'absolute',
  // At rest COMMENT_LABEL_RAISE_PX over the plot's top edge, so a label stands partly in the
  // gutter above it and covers that much less of the trace.
  top: `${COMMENT_LIFT_ROOM_PX - COMMENT_LABEL_RAISE_PX}px`,
  // A range's span, written by positionComments; a marker's label is as wide as its text.
  width: 'var(--range-w, auto)',
  '--flip-x': '0px',
  '--lift-y': '0px',
  transform: 'translate(var(--flip-x), var(--lift-y))',
  transition: 'transform 0.08s ease-out',
  // Over its neighbours while the pointer is under it (lifted, below), and over those too
  // while the pointer is on the label itself: labels that crowd each other overlap, and the
  // one being pointed at is the one being read.
  '&:hover': {zIndex: 3},
  // A marker's label near the right edge hangs left of its line.
  '&[data-flip]': {'--flip-x': 'calc(-100% + 1px)'},
  // Lifted, its bottom on the plot's top edge: off the trace it was over — and as wide as its
  // whole text, so one cut short at rest is read in full while the pointer is under it.
  // Never narrower than its range, which it still spans.
  '&[data-lifted]': {
    zIndex: 2,
    '--lift-y': `calc(-100% + ${COMMENT_LABEL_RAISE_PX}px)`,
    width: 'max-content',
    minWidth: 'var(--range-w, 0)',
  },
  // A range's label spans it, however long the text — and a lifted one, its whole text.
  [`&[data-range] > ${COMMENT_LABEL}, &[data-lifted] > ${COMMENT_LABEL}`]: {
    maxWidth: 'none',
  },
  // Filling its range even where the text is shorter, so the label shows the stretch it is
  // about. Stated, since the label is a button and a button is only as wide as its content.
  [`&[data-range] > ${COMMENT_LABEL}`]: {width: '100%'},
  // A soft shadow under a lifted label, so it reads as raised off the chart rather than as
  // one more mark on it — eased in with the lift.
  [`& > ${COMMENT_LABEL}`]: {
    maxWidth: '12rem',
    transition: 'box-shadow 0.08s ease-out',
    // Its text from the left, where the stretch starts — a button centres its own otherwise.
    textAlign: 'left',
  },
  [`&[data-lifted] > ${COMMENT_LABEL}`]: {
    boxShadow: '0 2px 6px rgba(0, 0, 0, 0.35)',
  },
  // Square where its line leaves it.
  [`&:not([data-flip]):not([data-cut-left]) > ${COMMENT_LABEL}`]: {
    borderBottomLeftRadius: '0',
  },
  [`&[data-flip] > ${COMMENT_LABEL}, &[data-range]:not([data-cut-right]) > ${COMMENT_LABEL}`]:
    {borderBottomRightRadius: '0'},
  // A side the range runs on past the plot has no corner or outline: the label is cut
  // there by the crop, it doesn't end.
  [`&[data-cut-left] > ${COMMENT_LABEL}`]: {
    borderLeftWidth: '0',
    borderTopLeftRadius: '0',
    borderBottomLeftRadius: '0',
  },
  [`&[data-cut-right] > ${COMMENT_LABEL}`]: {
    borderRightWidth: '0',
    borderTopRightRadius: '0',
    borderBottomRightRadius: '0',
  },
} as const;

// A comment as the chart draws it: a label along the plot's top edge with its text on it (see
// positionComments). Every one that reaches the place, whatever it is scoped to — a note sets
// nothing aside, so there is no line to fade instead.
export type ChartComment = {
  id: string;
  start: number;
  end: number | null;
  text: string | null;
};

type LevelTraceProps = {
  // Every monitor this location has ever had, with the windows it had them for. One
  // line each, clipped to those windows; one line is the ordinary case, and none — a
  // location nothing has stood at yet — draws an empty chart rather than nothing.
  lines: DeviceWindows[];
  // Which series the page is showing. `traces` below was already resolved for them; this is what
  // picks the matching columns out of the live buffer, and what colours each line — the
  // same shade the number for that series is printed in.
  //
  // Every entry names a row of the table by construction (see SeriesKey), so nothing is
  // filtered here: a chart that dropped a column its series list still had would draw a
  // monitor's readings under another monitor's name.
  picked: PickedSeries;
  // What this place is permitted, as rules over the trace. In the common part of the shape
  // below rather than in either arm: a limit is a fact about the location and is drawn the
  // same way whether the chart is showing a crop or the last few minutes.
  //
  // Optional because one caller genuinely has none to give — a monitor standing nowhere has
  // no limits, which is a place with no permit rather than a permit of none.
  limits?: readonly LimitLine[];
  // Ranges crew tagged to be ignored, in epoch ms, washed under the trace. A null end is a
  // marker at `start`. Optional for the same reason as the limits: only a location's
  // chart has any.
  tags?: readonly ChartTag[];
  // Takes one of `tags` back — what the ✕ on the "Ignored" pill over a hovered range does.
  // Optional: without it an ignored range gets no pill.
  onUntag?: (tag: ChartTag) => void;
  // Opens where this chart's limits are edited — what pressing the over-limit pill does.
  // Without it the pill only says which limit was broken.
  onOpenLimits?: () => void;
  // Notes crew left on the chart, in epoch ms. A null end is a marker at `start`.
  comments?: readonly ChartComment[];
  // Opens one of `comments` to reword or delete — what pressing its label does. Optional:
  // without it the labels can't be pointed at at all.
  onOpenComment?: (comment: ChartComment) => void;
  // How much height to give the time axis, for the one caller that cannot take the
  // default. A chart's bottom gutter comes out of its plot area, so two charts side by
  // side draw their grids at different heights unless they reserve the same — and on the
  // device page this stands beside the band spectrum, whose 31 frequency labels have to
  // be turned −45° to fit and so want twice the room. LiveView hands both the same
  // number. Everywhere else the flat HH:MM labels here want no more than X_AXIS_H, and a
  // location card's row has none to spare.
  xAxisSize?: number;
  // Whether hovering opens the readout of what is under the pointer. Off on a location's
  // card, whose header already prints the playhead's readings; on the device page the
  // tooltip is the one place a sample is read out in full.
  tooltip?: boolean;
} & (
  | {
      // The rolling window, on the clock: no crop to show, and so nothing to move.
      // What a device page always is, and a location card is while the project page is
      // live.
      live: true;
      range?: never;
      bounds?: never;
      // Where this chart's own pointer is, in epoch ms, and null when it is off the plot
      // — the same signal and the same instants as the cropped arm's, but a statement
      // about this chart rather than about the page: a rolling window has no playhead for
      // the page to share, so nobody else follows it (see the setCursor hook).
      //
      // Optional because it is one caller's: the device page prints what the pointer is
      // over in the numbers above the trace, and a location card in a live project has no
      // numbers to move.
      onScrub?: (at: number | null) => void;
      onCrop?: never;
      onTag?: never;
      measureSelection?: never;
      traces?: never;
      onSweepChange?: never;
      overRanges?: never;
    }
  | {
      live: false;
      // The crop in epoch ms: this chart's x-range, and the only thing a timeline drag
      // changes here.
      range: {start: number; end: number};
      // How far a touch gesture may reach, in epoch ms: the whole of the project that can
      // be looked at, of which `range` is the part currently on screen. Wider than the
      // crop on purpose — that is what a pinch widens into and what a two-finger drag
      // travels along, and clamping either to the chart's own extent would leave them
      // nothing to do.
      bounds: {start: number; end: number};
      // Where the pointer is, in epoch ms, once per animation frame while it's over the
      // plot (uPlot batches its own cursor updates to a frame).
      //
      // Only ever an instant: the pointer *leaving* is not reported here, because the
      // playhead is not where a hand is pointing but the instant the page is reading — it
      // stays on the last one it was given, which is what lets you point at a peak, take
      // your hand off the glass and read the cards for it. Only the live arm reports a
      // pointer leaving, its caller reading this chart's own pointer rather than a page mark.
      onScrub: (at: number) => void;
      // Crops the page's timeframe to what this trace was pointed at, in epoch ms. Two
      // gestures, one answer, because they differ only in how much of the crop they name:
      //
      //   `i` / `o` — one end, while the pointer is over this plot. The in/out keys of
      //               every editing timeline, and the fastest way to bound the crop on the
      //               peak you are looking at rather than dragging two thumbs towards it.
      //               Bound to the hover, so the keys belong to the trace and not the page.
      //   a drag    — both ends, swept across the trace (uPlot's own rubber band). The one
      //               gesture that does not arrive here on its own: a sweep names a range
      //               and opens a menu over it, and this is what the menu's zoom calls.
      //               See SelectionMenu.
      //   two fingers — both ends, pinched and slid. Direct manipulation, so it crops as
      //               it moves: there is no cursor left standing for a menu to open at,
      //               and a chart that stopped following the fingers to ask would be a
      //               gesture with a dialog in the middle of it.
      //
      // An omitted end keeps the crop's own.
      onCrop: (crop: {start?: number; end?: number}) => void;
      // Tags a swept range, in epoch ms — what the selection menu's "Comment…" and
      // "Ignore…" hand back. Optional: without it the menu has only its zoom.
      onTag?: (
        range: {start: number; end: number},
        type: 'IGNORE' | 'COMMENT',
      ) => void;
      // What a swept range came to, in epoch ms — the readings the selection menu shows above
      // its actions (see SelectionMenu). Optional: without it the menu has only actions.
      measureSelection?: (range: {
        start: number;
        end: number;
      }) => readonly {label: string; value: string}[];
      // Every device's whole stored trace, at one point per minute, per picked series — the
      // page's own record, passed through rather than picked apart here. Absent while it
      // loads, and missing an entry for a device that measured nothing in the project.
      //
      // Named for what it holds and not `series`, which since the pick carries its own
      // weighting means a row of the table: `picked` above names the series, this is the
      // data for them.
      traces?: SeriesTraces;
      // The range being swept, in epoch ms — from the first frame of the drag, through the
      // menu it opens, until that closes — and null otherwise. For a readout elsewhere on
      // the card that shows the sweep's Leq as it is drawn.
      onSweepChange?: (range: {start: number; end: number} | null) => void;
      // The hours of the `Leq,T` limits this place broke — what those hours came to was over
      // the limit (see rangeLeqs) — washed red like a breached sample, so the chart says what
      // the card's tile does. A `Leq,T` has no line to wash under, so the whole stretch is.
      // The limits themselves, so the hover can name the one that was broken.
      overRanges?: readonly LimitLine[];
    }
);

export function LevelTrace({
  lines,
  live,
  picked,
  limits,
  tags,
  onUntag,
  onOpenLimits,
  comments,
  onOpenComment,
  range,
  bounds,
  onScrub,
  onCrop,
  onTag,
  measureSelection,
  traces,
  onSweepChange,
  overRanges,
  xAxisSize = X_AXIS_H,
  tooltip = true,
}: LevelTraceProps) {
  // The buffers alone: a chart has nothing to say about a record arriving — the
  // canvas is redrawn by its own tick below — so it must not subscribe to them.
  const deviceData = useNoiseBuffers();
  // Who to ask to be woken by when one of this chart's monitors reports (see the data push).
  const noiseLive = useNoiseLive();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const plotRef = useRef<uPlot | null>(null);

  // Read through refs by the plot's long-lived closures, so a mutating live buffer or a
  // new range never leaves them stale and never rebuilds the plot. `live` is deliberately
  // not one of them: the gap threshold below is derived from it and is baked into the
  // series at construction, so switching source rebuilds the plot either way.
  const tracesRef = useLatest(traces);
  const tooltipRef = useLatest(tooltip);
  const rangeRef = useLatest(range);
  // Through a ref for the same reason as the range, and read only from inside a gesture:
  // the window's right edge follows the clock on a running festival, so the object is new
  // every minute and a dependency on it would rebuild the plot for a number no gesture
  // was using at the time.
  const boundsRef = useLatest(bounds);
  // And the limits, which is what keeps them out of the plot-build dependencies below: a
  // limit saved in the dialog must repaint the rule, not tear the chart down and build a
  // new one under the pointer. The effect further down asks for that repaint.
  const limitsRef = useLatest(limits);
  const tagsRef = useLatest(tags);
  const overRangesRef = useLatest(overRanges);
  // What the last draw washed red, in epoch ms, and the limits broken in it — written by the
  // draw hook, read by the hover for its over-limit pill (see hoverPill).
  const breachesRef = useRef<ReturnType<typeof breachSpans>>({
    spans: [],
    breaches: [],
  });
  const commentsRef = useLatest(comments);
  // The pick, through a ref for the same reason — the breach wash reads which series a
  // column is off it, so the draw hook needs the current pick and not the one the plot was
  // built on. (What limits are drawn against is drawnKeysRef below.)
  const pickedRef = useLatest(picked);
  // Whether this chart has a crop to move, which is everything uPlot has to be built
  // differently for: its own drag-select, and the touch gestures. Both were their own
  // derived flag (`selectable`, `touchable`) back when a caller could withhold either
  // callback on its own; the shape above no longer allows it.
  const cropped = !live;
  // The lines go the same way, and a digest of them into a key: the array is new on
  // every render of the card above, so an effect that depended on it directly would
  // tear the plot down for a card that had merely re-rendered. The windows are in the
  // key as well as the names — retiming an assignment changes what is plotted without
  // changing who is plotted.
  const linesRef = useLatest(lines);
  const linesKey = lines
    .map((l) => `${l.deviceId}:${l.windows.map((w) => `${w.start}-${w.end}`)}`)
    .join(' ');
  // The pick the same way, and for the same reason: the array is new on every render of
  // the card above, and what is derived from the set that feeds the plot — the colours,
  // the projection — would otherwise tear the plot down for a set that had not changed.
  const pickedKey = picked.join(' ');
  // Everything a limit may be drawn against on this chart: the picked series, and the
  // `Leq,T` of their weightings — a limit appears when what it bounds is being read
  // (see limitSegments). A `Leq,T` limit is a rule over its hours without a line of its
  // own; its Leq is the card's tile's while the playhead is in them.
  //
  // Live too: a live chart has no Leq of the stretch to print, but the rule is still
  // the permit the monitor's place is under right now, and a device page that drew none
  // for a place permitted only as `LAeq,T` would read as one with no limit at all. Only
  // the rule — the breach wash and the tooltip judge samples against the picked series
  // alone, so a `Leq,T` limit never turns a single second red.
  const drawnKeysRef = useLatest<readonly LimitSeries[]>([
    ...picked,
    ...pickedWeightings(picked).map(rangeKeyOf),
  ]);
  // How many monitors the plot has a line for, per series. At least one, so a location with
  // no monitor yet still has a series to be empty in rather than an axis pair uPlot would
  // reject.
  const lineCount = Math.max(1, lines.length);
  // Whether the filled area is a series of its own — which it is for exactly one shape:
  // one series, several monitors, where the area belongs under the loudest of them rather
  // than under each (see the series list). One flag rather than a monitor count and a
  // series count consulted separately, because the projection, that list and the tooltip
  // all have to agree about whether the column is there at all.
  const envelope = lines.length > 1 && picked.length === 1;
  // Through a ref like the rest: it must not tear the plot down to swap which buffer
  // columns are plotted. The live projection reruns every second anyway, and a new
  // `series` lands with it when not live. (Ticking a box does rebuild the plot — see the
  // strokes below — but this still has to be right on the frame it is rebuilt on.)
  const colsRef = useLatest(picked.map(bufferColumn));
  // Each line's colour from the shared table, so the row and the device page draw the same
  // line in the same shade. uPlot bakes a series' stroke in at construction, so unlike the
  // columns these do rebuild the plot; they change only when someone ticks a box, and at
  // this size a rebuild is cheap. (A kind's two weightings resolve to the same shade — one
  // measurement under a different filter, and one colour; the tooltip below is what tells
  // them apart.)
  //
  // Two forms of the same colours: the tokens for the tooltip, which is Chakra and wants
  // the name, and the hexes for the canvas, which cannot take one. Memoized so the array
  // identity is stable, the plot-building effect depending on it directly.
  const tokens = useMemo(
    () => picked.map((key) => seriesByKey(key).color),
    [pickedKey],
  );
  // Wrapped rather than passed point-free: themeHex takes an appearance second, and
  // `map` would hand it the index.
  //
  // One stroke per plotted column, in the projection's order: metric-major, a monitor per
  // column inside each metric (see traceColumn). Every monitor of a series shares its shade.
  const strokes = useMemo(
    () =>
      tokens.flatMap((token) =>
        Array.from({length: lineCount}, () => themeHex(token)),
      ),
    [tokens, lineCount],
  );
  const onScrubRef = useLatest(onScrub);
  // The live arm's alone, which is the one that also reports a pointer leaving (see the
  // props) — so it is the one typed to take a null.
  const liveScrubRef = useLatest(live ? onScrub : undefined);
  // Where the line stands: the instant the page is looking at, written by the
  // subscription below rather than taken as a prop. The playhead is page state that moves
  // on every frame of a hover over any row on the page, so a prop would mean re-rendering
  // every chart at once to hand each of them a number it only writes into a ref — see
  // usePlayheadEffect.
  //
  // While live it is this chart's own hover instead, because there is no page playhead
  // then (see the setCursor hook). Same ref either way: it is the line's position, and the
  // line is one line.
  const currentRef = useRef<number | null>(null);

  // Whether the pointer is over the plot — what the in/out keys are bound to (see below),
  // and not the tooltip, which a chart may not have. Set only when it changes, so a hover
  // renders nothing for it.
  const [hovering, setHovering] = useState(false);
  // The tooltip's setter (see TraceTooltip). The tooltip's state is its own, so a frame of
  // a hover re-renders the tooltip and not the chart.
  const setTipRef = useRef<Dispatch<SetStateAction<Tip | null>> | null>(null);
  const setTip = (tip: Tip | null) => setTipRef.current?.(tip);

  // The range a sweep has named and not yet done anything with: the crop it would make,
  // in epoch ms, and the pixel the pointer came up on for the menu to open at. Null
  // whenever there is no menu — the two are the same fact, and the menu is mounted from
  // this rather than from an `open` flag beside it.
  const [pending, setPending] = useState<{
    start: number;
    end: number;
    left: number;
    top: number;
  } | null>(null);

  // The instant the pointer is on, for the keys below to read. A ref and not state: it is
  // rewritten on every frame of a hover, and nothing renders from it.
  const hoverAtRef = useRef<number | null>(null);
  const onCropRef = useLatest(onCrop);
  // Read by the cursor hook, which is a closure the plot keeps for its lifetime and which
  // must not be rebuilt for a menu opening. All it wants to know is whether one is.
  const pendingRef = useLatest(pending);

  // How the pointed-at instant reads — weekday, date and clock, whatever the crop, plus
  // seconds while live. Shared with the timeline's readout, which labels the same instant
  // a hover here puts under the playhead, and which is why the rule lives in instantLabel
  // rather than here.
  const formatRef = useLatest(instantLabel(live));

  // The pill's setter and its node (see TracePill), held here for the hover below to drive.
  // Its state is its own, like the tooltip's, so moving the pill re-renders only the pill.
  const setPillRef = useRef<Dispatch<SetStateAction<Pill | null>> | null>(null);
  const setPill = (next: SetStateAction<Pill | null>) =>
    setPillRef.current?.(next);
  const pillRef = useRef<HTMLDivElement | null>(null);

  // Off the wrapper's own pointer events rather than uPlot's cursor hook: the pill is a
  // sibling of the plot, so moving onto it is the plot's pointer *leaving*, and a pill
  // cleared by that would vanish under the hand reaching for it.
  const hoverPill = (e: PointerEvent) => {
    // Nothing a pill could stand on: no work per move, as before there was an over-limit one.
    if (!onUntag && breachesRef.current.spans.length === 0) return;
    // Over the pill itself: it stays where it stands.
    if (pillRef.current?.contains(e.target as Node)) return;
    const plot = plotRef.current;
    const container = containerRef.current;
    // Not mid-sweep or with a menu open, and not for a finger, which has no hover — a tap
    // on the trace is a scrub.
    if (
      !plot ||
      !container ||
      e.pointerType === 'touch' ||
      e.buttons !== 0 ||
      pendingRef.current
    ) {
      setPill(null);
      return;
    }
    const over = plot.over.getBoundingClientRect();
    const x = e.clientX - over.left;
    const y = e.clientY - over.top;
    if (x < 0 || x > over.width || y < 0 || y > over.height) {
      setPill(null);
      return;
    }
    const at = plot.posToVal(x, 'x') * 1000;
    // The innermost range where several overlap, so each of them can be reached. Only
    // where it can be taken back: the pill is that action's handle.
    const tag = onUntag
      ? (tagsRef.current ?? [])
          .filter((t) => t.end != null && t.start <= at && at < t.end)
          .sort((a, b) => a.end! - a.start - (b.end! - b.start))[0]
      : undefined;
    const span = tag
      ? ([tag.start, tag.end!] as const)
      : breachesRef.current.spans.find(([a, b]) => a <= at && at < b);
    if (!span) {
      setPill(null);
      return;
    }
    const x0 = Math.max(0, plot.valToPos(span[0] / 1000, 'x'));
    const x1 = Math.min(over.width, plot.valToPos(span[1] / 1000, 'x'));
    const origin = container.getBoundingClientRect();
    const left = over.left - origin.left + (x0 + x1) / 2;
    const top = over.bottom - origin.top - 6;
    const what = tag
      ? {tag}
      : {text: overLimitText(breachesRef.current.breaches, at)};
    setPill((prev) =>
      prev?.left === left &&
      prev.top === top &&
      ('tag' in prev ? prev.tag : prev.text) === (tag ?? what.text)
        ? prev
        : {...what, left, top},
    );
  };

  const playheadRef = useRef<HTMLDivElement | null>(null);

  // Where the playhead stands on this chart, or out of sight when it stands outside
  // the crop this one is showing (or when there is no playhead at all).
  //
  // A function of exactly two things, and called whenever either changes, so the line can
  // never be left standing for an instant or a scale it no longer has:
  //
  //   the instant — with one, by the page's playhead subscription below (or this chart's
  //                 own hover while live, when there is no such subscription to follow);
  //   the scale   — with none, from uPlot's own setScale and setSize hooks, which fire once
  //                 the plot has actually settled. Not after calling setScale or setSize:
  //                 uPlot commits both in a microtask, so the scale read straight after is
  //                 still the old one — or, on a plot just built, none at all, which is how
  //                 a line came to stay hidden until something unrelated moved it.
  //
  // Imperative and ref-driven, so it can be called from the plot's own callbacks.
  const positionPlayhead = useCallback(
    (next: number | null = currentRef.current) => {
      currentRef.current = next;
      const line = playheadRef.current;
      const plot = plotRef.current;
      if (!line) return;
      if (!plot || next == null) {
        line.style.display = 'none';
        return;
      }
      const x = next / 1000;
      const {min, max} = plot.scales.x;
      if (min == null || max == null || x < min || x > max) {
        line.style.display = 'none';
        return;
      }
      line.style.display = '';
      // transform rather than `left`: this runs on every frame of a hover, on every
      // chart at once, and a transform stays off the layout path.
      line.style.transform = `translateX(${plot.valToPos(x, 'x')}px)`;
    },
    [],
  );

  // Where each comment's label stands, written onto the overlay and its labels directly
  // (see COMMENT_ITEM_CSS) — off the same hooks as the playhead, since a comment moves
  // exactly when it does: a new scale or a new size. Cut to what is on screen, a range that
  // began before the crop labelled where it enters it.
  //
  // DOM rather than drawn on the canvas, unlike the limits and the washes: a label is text
  // in the page's type, cut with an ellipsis and coloured off the theme, all of which the
  // DOM does for nothing and a canvas has to be taught.
  //
  // The overlay's own box only on `relayout` — a new size, a new plot, new labels — since
  // that is the one part read off the page. A scroll only moves labels along it, so it
  // writes and never reads, and a frame that moves every card's labels lays the page out
  // once rather than once per card.
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const positionComments = useCallback(
    (plot: uPlot, relayout = false) => {
      const container = containerRef.current;
      const overlay = overlayRef.current;
      if (!container || !overlay) return;
      if (relayout) {
        const over = plot.over.getBoundingClientRect();
        const origin = container.getBoundingClientRect();
        // Reaching COMMENT_LIFT_ROOM_PX above the plot, which is the room a lifted label
        // rises into; clipped at the sides, to the plot.
        overlay.style.left = `${over.left - origin.left}px`;
        overlay.style.top = `${over.top - origin.top - COMMENT_LIFT_ROOM_PX}px`;
        overlay.style.width = `${over.width}px`;
        overlay.style.height = `${over.height + COMMENT_LIFT_ROOM_PX}px`;
      }
      // The plot area's width in CSS pixels, off uPlot's own geometry rather than the page.
      const width = plot.bbox.width / uPlot.pxRatio;
      const byId = new Map((commentsRef.current ?? []).map((c) => [c.id, c]));
      for (const node of overlay.querySelectorAll<HTMLElement>(
        '[data-comment-id]',
      )) {
        const comment = byId.get(node.dataset.commentId!);
        const x0 = comment && plot.valToPos(comment.start / 1000, 'x');
        const x1 =
          comment?.end == null ? null : plot.valToPos(comment.end / 1000, 'x');
        if (x0 == null || (x1 ?? x0) < 0 || x0 > width) {
          node.style.display = 'none';
          continue;
        }
        const x = Math.max(x0, 0);
        const range = x1 != null;
        node.style.display = 'block';
        node.style.left = `${x}px`;
        // One past the span, so the label's right outline lands on the end's rule rather
        // than a pixel short of it. A variable rather than the width itself, so a lifted
        // label can grow past it to show its whole text (see COMMENT_ITEM_CSS).
        node.style.setProperty(
          '--range-w',
          range ? `${Math.min(x1, width) - x + 1}px` : 'auto',
        );
        node.toggleAttribute('data-range', range);
        node.toggleAttribute('data-flip', !range && x > width * 0.75);
        node.toggleAttribute('data-cut-left', range && x0 < 0);
        node.toggleAttribute('data-cut-right', range && x1 > width);
      }
    },
    [commentsRef],
  );

  // The labels the pointer is under — anywhere below one, across its width — which rise
  // clear of the plot so that what is under them can be read (see COMMENT_LIFT_ROOM_PX).
  // Off each label's own box rather than the comment's instant, since a marker's label is
  // as wide as its text. Its own box keeps it lifted once it has risen, the pointer still
  // being under it, and the label itself counts too, so it can be reached once up there.
  // Written onto the nodes like their positions, so a hover renders nothing.
  const liftComments = (e: PointerEvent | null) => {
    const nodes = [
      ...(overlayRef.current?.querySelectorAll<HTMLElement>(
        '[data-comment-id]',
      ) ?? []),
    ];
    // Every box read before any is written, so toggling one doesn't make the next read
    // lay the page out again. A finger has no hover to lift for.
    const hover = e == null || e.pointerType === 'touch' ? null : e;
    const rects = nodes.map((node) => node.getBoundingClientRect());
    const under = rects.map(
      (r) =>
        hover != null &&
        hover.clientX >= r.left &&
        hover.clientX <= r.right &&
        hover.clientY >= r.top,
    );
    // On a lifted label itself, nothing else rises: a label grown to its full text reaches
    // over its neighbours' ranges, and the pointer reading it would otherwise lift another
    // up under itself. Only the lifted ones it is still under stay up.
    const onLifted = nodes.some(
      (node, i) =>
        node.hasAttribute('data-lifted') &&
        under[i] &&
        hover!.clientY <= rects[i]!.bottom,
    );
    nodes.forEach((node, i) =>
      node.toggleAttribute(
        'data-lifted',
        under[i]! && (!onLifted || node.hasAttribute('data-lifted')),
      ),
    );
  };

  // Stable by construction — positionPlayhead closes over nothing but refs — which is
  // what keeps the subscription from being torn down and re-established as the page
  // scrubs, and this component from rendering for it at all.
  usePlayheadEffect(positionPlayhead);

  // How far apart two of a monitor's readings may be before the line between them is
  // a lie rather than a line — a few seconds of a 1 Hz stream, and a minute and a half
  // of a per-minute one, where a single missing minute is already a 120 s step. Also
  // how long one counts as still standing at its last reading, for the envelope.
  // Derived from `live` alone, so it is in no dependency list beside it.
  const gapThresholdX = live ? GAP_THRESHOLD_S : STORED_GAP_THRESHOLD_S;

  const project = useCallback((): uPlot.AlignedData => {
    const current = linesRef.current;
    // A device with no records yet has no buffer at all (only ingest creates one),
    // and one that measured nothing in the project has no stored trace; either way
    // the aligners pad it to the shared x rather than dropping a column uPlot is
    // expecting. Both take every window in one call, so the x column is one array by
    // construction rather than several that happen to agree.
    const aligned = live
      ? alignedBuffers(
          current.map((l) => deviceData.current[l.deviceId]),
          colsRef.current,
        )
      : alignedSeries(
          picked.map((key) =>
            current.map((l) => tracesRef.current?.[key]?.[l.deviceId]),
          ),
        );
    // The clipping — each monitor drawing only where it stood here, which is what makes
    // this a chart of the location — and the envelope where there is one, both in
    // traceData: the column layout is the series table's business, and a chart that laid it
    // out itself would be the second place that decided it. A location nothing has ever
    // stood at lands here too, and comes back as empty columns over drawn axes rather than
    // as a card with a gap where a chart should be.
    const data = traceData(
      aligned,
      current.map((l) => l.windows),
      {
        metricCount: picked.length,
        envelope,
        holdX: gapThresholdX,
        // A monitor's own ignored stretches, kept out of the loudest-of line so the
        // red wash read off it is never one nobody is counting.
        excluded: current.map((l) =>
          (tagsRef.current ?? []).flatMap((t) =>
            t.deviceId === l.deviceId && t.end != null
              ? [{start: t.start, end: t.end}]
              : [],
          ),
        ),
      },
    );
    return data as uPlot.AlignedData;
    // Keyed on digests rather than on the arrays: the same monitors over the same windows
    // in the same set of quantities are the same projection, and new arrays of them every
    // render are not a new plot.
  }, [
    linesKey,
    pickedKey,
    linesRef,
    deviceData,
    live,
    envelope,
    tracesRef,
    colsRef,
  ]);

  // Epoch seconds, uPlot's x unit. Live is a window on the clock rather than on
  // the data, so it slides even while nothing arrives — which is what makes a
  // silent device visibly trail off instead of holding its last value.
  const xRange = useCallback((): [number, number] => {
    if (live) {
      const now = Date.now() / 1000;
      return [now - WINDOW_S, now];
    }
    // Only reached when not live, where the caller always has a crop — the whole point
    // of the live branch above is that there is none.
    const {start = 0, end = 0} = rangeRef.current ?? {};
    return [start / 1000, end / 1000];
  }, [live, rangeRef]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // One refiner for every line. The monitor's own silences, plus every ignored stretch:
    // cut out here so the solid line (and any area under it) stops at them, and drawn
    // back faded by drawIgnoredLines. The silences alone are kept per series, because
    // the faded run must still break where the monitor went quiet.
    const sampleGaps = makeSampleGapsRefiner(gapThresholdX);
    // Whether there is more than one line to keep apart — every monitor's line of every
    // picked series. The count rebuilds the plot when it changes.
    const cased = strokes.length > 1;
    const sampleGapsBySeries = new Map<number, [number, number][]>();
    const ignoredBySeries = new Map<number, [number, number][]>();
    // Which monitor a series column is, off the same layout traceColumn reads — or null
    // for the envelope, which is every monitor's and is cut only by the tags that cover
    // all of them (a monitor's own are taken out of its data instead; see project).
    const deviceOf = (sIdx: number): string | null => {
      if (envelope && sIdx === 1) return null;
      const d = (sIdx - (envelope ? 2 : 1)) % lineCount;
      return linesRef.current[d]?.deviceId ?? null;
    };
    // And which series it is, for the breach wash: metric-major, a monitor per column
    // inside each metric. With an envelope only it is read — it is already the loudest of
    // the monitors, with their own ignored stretches taken out.
    const columnOf = (sIdx: number) => {
      if (envelope && sIdx > 1) return null;
      const offset = sIdx - (envelope ? 2 : 1);
      const m = offset < 0 ? 0 : Math.floor(offset / lineCount);
      return {
        series: pickedRef.current[m] ?? pickedRef.current[0],
        deviceId: deviceOf(sIdx),
      };
    };
    const gaps: GapsFn = (u, sIdx, i0, i1, nullGaps) => {
      const own = sampleGaps(u, sIdx, i0, i1, nullGaps);
      sampleGapsBySeries.set(sIdx, own);
      const device = deviceOf(sIdx);
      const ignored = ignoredSpans(
        u,
        (tagsRef.current ?? []).filter(
          (t) => t.deviceId == null || t.deviceId === device,
        ),
      );
      ignoredBySeries.set(sIdx, ignored);
      return ignored.length === 0 ? own : mergeSpans([...own, ...ignored]);
    };

    // Both axes carry a grid and a thin row of labels — enough to read a level and a
    // time off the trace without going to the timeline for one and the row's numbers
    // for the other. Off chartUtils' axisBase, which is also what the band spectrum
    // beside this one on the device page letters its axes with.
    const plot = new uPlot(
      {
        width: container.clientWidth || 300,
        height: plotHeight(container, MIN_PLOT_HEIGHT),
        legend: {show: false},
        // The line you see under the pointer is the playhead — drawn by every row at
        // once when there is a page instant to share, and by this row alone while live —
        // so uPlot's own guides stay off and this cursor exists only to report where the
        // pointer is. Same end as uPlot's sync-cursor demo, reached through the page's
        // selection rather than a sync key: the timeline, the dB readouts and the map
        // pins have to follow the pointer too, and none of them is a plot.
        cursor: {
          x: false,
          y: false,
          points: {show: false},
          // uPlot's own drag-select, with its zoom switched off: it draws the band and
          // reports it, and the page's crop is what the band becomes (see setSelect).
          // Letting it setScale would zoom this one row's x-axis away from the crop
          // every other row, the timeline and every number on the page still shows.
          //
          // The distance threshold is what keeps a click a click: at 0 (the default)
          // every press would end a zero-width selection, and the hover-to-scrub this
          // chart is mostly used for starts with a press often enough.
          drag: {
            x: cropped,
            y: false,
            setScale: false,
            dist: DRAG_MIN_PX,
          },
        },
        hooks: {
          // Over the grid and under the series: a band reads as one stretch of the chart
          // rather than as a tint the grid runs through, and the trace stays on top of it.
          drawAxes: [
            (u) => {
              breachesRef.current = breachSpans(
                u,
                limitsRef.current ?? [],
                pickedRef.current,
                columnOf,
                tagsRef.current ?? [],
                overRangesRef.current ?? [],
              );
              drawBreaches(u, breachesRef.current.spans);
            },
            (u) =>
              drawTags(
                u,
                (tagsRef.current ?? []).filter(
                  (t) =>
                    t.deviceId == null ||
                    (linesRef.current.length === 1 &&
                      t.deviceId === linesRef.current[0]!.deviceId),
                ),
              ),
            (u) => drawCommentRules(u, commentsRef.current ?? []),
          ],
          // Each line's casing, laid right before it is drawn (see drawNextCasing). Only
          // registered where there is more than one line to keep apart.
          drawSeries: cased ? [drawNextCasing] : [],
          // After the series, so a rule sits over the trace it bounds rather than under
          // the area — a limit the level has already crossed is exactly the one that has
          // to stay visible.
          draw: [
            (u) => drawIgnoredLines(u, ignoredBySeries, sampleGapsBySeries),
            (u) => drawLimits(u, limitsRef.current ?? [], drawnKeysRef.current),
          ],
          // The line's other half (see positionPlayhead): wherever the x scale or the plot's
          // size settles — first draw, a crop, a gesture, a resize, the live window sliding —
          // the same instant now falls on another pixel.
          setScale: [
            (u, key) => {
              if (key !== 'x') return;
              positionPlayhead();
              positionComments(u);
            },
          ],
          // A new size moves the plot area itself, which the labels' overlay is laid over.
          setSize: [
            (u) => {
              positionPlayhead();
              positionComments(u, true);
            },
          ],
          setSelect: [
            (u) => {
              const {left, width} = u.select;
              if (width <= 0) return;
              // The band stays up, and no crop is committed here: the sweep has named a
              // range, and what happens to it is the menu's to say (see SelectionMenu).
              // Out of uPlot's seconds at this boundary, the same as everywhere else.
              //
              // Anchored on the pointer rather than on the band, so the menu opens where
              // the hand already is however far the sweep travelled — u.cursor is still
              // on the pixel the mouse came up on when this runs.
              setPending({
                start: u.posToVal(left, 'x') * 1000,
                end: u.posToVal(left + width, 'x') * 1000,
                ...cursorAnchor(
                  u,
                  container,
                  u.cursor.left ?? left + width,
                  u.cursor.top ?? 0,
                ),
              });
              // The tooltip would otherwise stand on the pixel the menu is about to
              // cover, naming an instant nothing is asking about any more.
              setTip(null);
            },
          ],
          setCursor: [
            (u) => {
              // Frozen while a swept range is waiting on its menu: the pointer is on its
              // way to that menu, and every pixel of the journey would otherwise move the
              // page's playhead and print a tooltip under the thing being read.
              if (pendingRef.current) return;
              // A drag in progress is a sweep being drawn: uPlot has already moved the band
              // for this frame, so it is read off that.
              const band = u.select;
              reportSweep(
                band.width > 0
                  ? {
                      start: u.posToVal(band.left, 'x') * 1000,
                      end: u.posToVal(band.left + band.width, 'x') * 1000,
                    }
                  : null,
              );
              const left = u.cursor.left;
              // Negative once the pointer leaves — a lifted finger included, which the
              // touch gestures report by parking the cursor off the plot. The tooltip goes
              // with it, being anchored to a pixel there is no longer a pointer on, and so
              // does the in/out keys' instant: those crop to what is *under the pointer*,
              // and there is nothing under it.
              //
              // The page's playhead is deliberately not in that list. It marks the instant
              // the page is reading rather than the pixel a hand is on, so it stays where
              // it was last put — which is the whole of how a mark is parked here, and the
              // same on a lifted finger as on a mouse leaving (see attachTouchGestures).
              // The cards' readings and the pins' numbers stay with it, so what you pointed
              // at is still readable with your hand out of the way.
              if (left == null || left < 0) {
                hoverAtRef.current = null;
                setHovering(false);
                setTip(null);
                // Live is the one arm that does go quiet, and both of these are that arm's:
                // its instant is this chart's own pointer rather than a page mark anyone
                // else follows (see the props), and there is nothing to park a mark against
                // in a window that scrolls out from under it within the minute. So the
                // caller's numbers empty, and this chart takes its own line down.
                if (live) {
                  liveScrubRef.current?.(null);
                  positionPlayhead(null);
                }
                return;
              }
              // Out of uPlot's seconds once, here at its edge: everything downstream
              // of this — the ref, the page's playhead, the label — is milliseconds.
              const atMs = u.posToVal(left, 'x') * 1000;
              hoverAtRef.current = atMs;
              setHovering(true);
              // Held where a click pinned it (see isPlayheadPinned). Not while live, whose
              // readout is this chart's own pointer rather than a page mark.
              if (live || !isPlayheadPinned()) onScrubRef.current?.(atMs);
              // Live has no page playhead — nothing is scrubbing a rolling window, so
              // the project page withholds `scrubTo` and the signal every other chart
              // follows stays empty. Draw the line here instead, so pointing at a live
              // trace marks the sample you are reading in the tooltip rather than leaving
              // the tooltip to say where it came from. This chart's own line and no other
              // card's: what it marks is where *this* pointer is, and there is no page
              // instant for them to share.
              if (live) positionPlayhead(atMs);
              if (!tooltipRef.current) return;
              setTip({
                ...cursorAnchor(u, container, left, u.cursor.top ?? 0),
                label: formatRef.current(atMs),
                readings: readingsAt(
                  u,
                  linesRef.current,
                  pickedRef.current,
                  envelope,
                  gapThresholdX,
                  limitsRef.current ?? [],
                  tagsRef.current ?? [],
                ),
              });
            },
          ],
        },
        axes: [
          // Time lines fall on the full hour, the quarter hour and so on, because
          // uPlot generates time splits off the (zoned) calendar. The step is handed
          // over as the only candidate, so uPlot's own search can't reject it;
          // `space` is nominal for the same reason (timeGridStepS has already
          // enforced X_GRID_SPACE), and non-zero because the split generator
          // divides by it.
          {
            ...axisBase(),
            size: xAxisSize,
            incrs: (_self, _axisIdx, scaleMin, scaleMax, fullDim) => [
              timeGridStepS(scaleMax - scaleMin, fullDim, X_GRID_SPACE),
            ],
            space: 1,
            // Clock time and nothing else, whatever the crop or the mode: the axis is
            // there to place the trace in the evening, and at this width a date on
            // every label buys nothing the timeline above doesn't already say. The
            // tooltip is the precise readout and keeps its seconds and its date.
            //
            // Not every grid line gets a label — the lines are set for orientation,
            // and X_LABEL_SPACE is what keeps the ones that remain apart. Nor does a
            // line whose minute the last label already named: a live window is five
            // minutes wide, so without that the same 22:15 would be printed twice.
            //
            // And only on the minute: the label names a minute, so a line half a minute
            // past one — a live window's grid steps by thirty seconds — would carry a time
            // that is off by thirty seconds from where it stands. The stride is counted over
            // the minute lines alone, then, so dropping the others keeps the labels spaced.
            values: (u, splits) => {
              const step = labelStride(u, splits, 'x', X_LABEL_SPACE);
              const gridS = splits.length > 1 ? splits[1]! - splits[0]! : 60;
              // How many lines a minute spans, so the stride can be restated in minute lines.
              const perMinute = gridS < 60 ? 60 / gridS : 1;
              const minuteStep = Math.max(1, Math.ceil(step / perMinute));
              let minutes = 0;
              let last: string | null = null;
              return splits.map((v) => {
                // Epoch seconds, and every zone's offset is a whole number of minutes, so a
                // minute boundary here is one on the festival's clock too.
                if (v % 60 !== 0) return null;
                if (minutes++ % minuteStep) return null;
                const label = fmtHourMinute(v);
                if (label === last) return null;
                last = label;
                return label;
              });
            },
          },
          // The dB grid — the same arrangement as the axis above, along the other
          // dimension, and the same one the band spectrum draws: see chartUtils.
          dbLevelAxis(),
        ],
        padding: CHART_PADDING,
        // Grid lines land on festival-local boundaries whatever zone the viewer is
        // in, the same as every other chart in the section.
        tzDate: (ts) => zonedDate(ts),
        scales: {
          x: {time: true, range: () => xRange()},
          y: {range: () => [...dbAxis.range]},
        },
        series: [
          {},
          // The loudest of several monitors of one series, which the red wash and the
          // tooltip read the place's level off (see drawBreaches). Never drawn — the lines
          // are the monitors themselves.
          ...(envelope
            ? [
                {
                  stroke: 'transparent',
                  width: 0,
                  spanGaps: false,
                  gaps,
                  points: {show: false},
                },
              ]
            : []),
          // A block per window, a line per monitor inside it, in the order the projection
          // laid them out — so a window's lines are consecutive and its stroke is fixed for
          // the whole run. Where there is no monitor it is one empty line per window, which
          // is what keeps the axes drawn at a location nothing has stood at yet.
          ...strokes.map((stroke) => ({
            stroke,
            width: 1.25,
            spanGaps: false,
            gaps,
            points: {show: false},
          })),
        ],
      },
      project(),
      container,
    );
    plotRef.current = plot;
    positionComments(plot, true);

    const line = document.createElement('div');
    line.className = PLAYHEAD_CLASS;
    plot.over.appendChild(line);
    playheadRef.current = line;
    // A plot nobody is hovering yet. While live that is the whole story — the line is the
    // hover — so it starts empty rather than standing at whatever instant the page was
    // showing before live was switched on. Otherwise it keeps the page's instant, and the
    // first settled scale puts it there (see the setScale hook).
    if (live) positionPlayhead(null);

    // What a finger can do here, which uPlot does nothing about on its own: one finger is
    // the cursor (the tooltip and the page's playhead, the same as a hover), two are the
    // window (a pinch crops, a drag slides it). Installed only where there is a window to
    // move — see `bounds` — so a live chart is left with no touch listeners at all.
    //
    // Shared with the trackpad's sideways scroll below, which is the same window moved
    // the same way.
    const windowGesture = {
      // Seconds, uPlot's unit, out of the milliseconds everything else here speaks.
      // The gesture only exists where `bounds` does, so the fallback is unreachable —
      // and it is the crop rather than something invented, so were it ever reached a
      // finger would find the window immovable instead of somewhere unasked for.
      bounds: (): [number, number] => {
        const {start = 0, end = 0} =
          boundsRef.current ?? rangeRef.current ?? {};
        return [start / 1000, end / 1000];
      },
      // The page's crop, once per frame — a pinch on one card moves the timeline, the
      // other cards and every number on the page with the fingers, which is what a
      // drag on the timeline itself does. That commit comes straight back as `range`
      // and lands on this plot through applyCrop, so the setScale here is only about
      // the frame in between: it keeps the chart under the fingers attached to them
      // even while React is catching up. (applyCrop then finds the scale already
      // where it wants it and does nothing.)
      //
      // No special case for a pinch that reaches the whole project: the pair
      // committed *is* the project's window then, which is a crop of everything.
      onRange: (min: number, max: number) => {
        onCropRef.current?.({start: min * 1000, end: max * 1000});
        plot.setScale('x', {min, max});
      },
    };
    const removeTouch = cropped
      ? attachTouchGestures(plot, {
          ...windowGesture,
          // Straight into uPlot's cursor, which fires the setCursor hook above — so a
          // finger reaches the tooltip, the readings and the page's playhead through the
          // one path a mouse does, and there is no second definition of what a hover
          // means. The negative pixel is uPlot's own "pointer has left".
          onScrub: (pos) => plot.setCursor(pos ?? {left: -10, top: -10}, true),
        })
      : undefined;
    // A trackpad's two-finger swipe slides the window and its pinch zooms it, the desktop
    // counterparts of the two-finger gestures above (see attachTrackpadGestures). Same
    // condition, for the same reason.
    const removeTrackpad = cropped
      ? attachTrackpadGestures(plot, windowGesture)
      : undefined;

    // A click pins the page's playhead where it lands, or — when it is pinned already — lets
    // it go to follow the pointer again from there (see isPlayheadPinned). A click, not the
    // end of a sweep: one that opened the selection menu leaves its band up,
    // which is how the two are told apart — the release fires this either way. Only with a
    // page playhead to set: a live chart's line is its own pointer's.
    // Not for a finger, which has no hover to hold the playhead against: a tap already
    // leaves it where it landed (see attachTouchGestures).
    const onClick = (e: MouseEvent) => {
      const left = plot.cursor.left;
      if ((e as globalThis.PointerEvent).pointerType === 'touch') return;
      if (live || plot.select.width > 0 || left == null || left < 0) return;
      onScrubRef.current?.(plot.posToVal(left, 'x') * 1000);
      setPlayheadPinned(!isPlayheadPinned());
    };
    plot.over.addEventListener('click', onClick);

    // Only the width can change: the row gives the trace a fixed height. The playhead
    // follows from the setSize hook, once the new size has been committed.
    const ro = new ResizeObserver(() => {
      plot.setSize({
        width: container.clientWidth,
        height: plotHeight(container, MIN_PLOT_HEIGHT),
      });
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      // Before the plot goes: the listeners are on a node uPlot is about to take away.
      removeTouch?.();
      removeTrackpad?.();
      plot.over.removeEventListener('click', onClick);
      plot.destroy();
      plotRef.current = null;
      // Destroying the plot took the line with it; drop the handle so a stale node
      // can't be styled by a placement that lands between teardown and remount.
      playheadRef.current = null;
    };
    // The gap refiner and the strokes are baked into the series at construction, so
    // switching between the live and stored sources — or ticking a window, which changes
    // both the colours and how many series there are — rebuilds the plot. Cheap at this
    // size, and it keeps the two from sharing one stale threshold. Ticking three boxes in
    // the open menu pays for it three times, which is human-paced and not worth batching.
    //
    // `live` is listed directly — the cursor hook reads it to decide whether the line is the
    // page's or its own, and a closure holding the wrong one would draw a line nothing
    // moves — which also covers `cropped` and the gap threshold, both derived from it.
  }, [
    project,
    xRange,
    live,
    lineCount,
    envelope,
    strokes,
    boundsRef,
    rangeRef,
    pendingRef,
    positionPlayhead,
    positionComments,
    limitsRef,
    tagsRef,
    xAxisSize,
  ]);

  // A limit added, retimed or binned in the dialog, made visible. The draw hook reads the
  // ref, so nothing else about the plot has to change — and `false` because the data has
  // not: the scales here are fixed functions, so there is no range to re-accumulate.
  //
  // Its own effect rather than a line in the one that pushes data: that one runs on every
  // arriving record while live, and a limit is edited by hand a few times an evening.
  useEffect(() => {
    plotRef.current?.redraw(false);
  }, [limits, overRanges]);

  // A comment added or taken back, put where it goes on the plot as it stands — its label,
  // and its rules on the canvas.
  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    positionComments(plot, true);
    plot.redraw(false);
  }, [comments, positionComments]);

  // In and out points, bound to the hover rather than to the page: `i` crops the
  // timeframe to start at the instant under the pointer, `o` to end there.
  //
  // On the window, because there is nothing here to focus — the plot is a canvas, and
  // making a row's trace tabbable to carry two shortcuts would put a stop on every
  // row of the list for a keyboard user. Registered and removed with the hover
  // instead, which is also exactly the scope the feature is specified in: at most one
  // chart is hovered, so at most one listener is ever installed.
  useEffect(() => {
    if (!hovering) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // Modified presses belong to the browser, and a chart that happens to sit under
      // the pointer must not swallow an `i` meant for a field somewhere else.
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const which =
        e.key === 'i' || e.key === 'I'
          ? 'start'
          : e.key === 'o' || e.key === 'O'
            ? 'end'
            : null;
      const at = hoverAtRef.current;
      if (!which || at == null) return;
      e.preventDefault();
      onCropRef.current?.({[which]: at});
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hovering, onCropRef]);

  // Putting a swept range away, which both of the menu's outcomes start with: the band
  // is the selection made visible, so it goes when the selection does — whether that is
  // a zoom (the crop it becomes is what the chart then shows, and a leftover overlay
  // would sit over a scale it no longer describes) or a dismissal. Without the hook, or
  // this would re-enter setSelect.
  //
  // Guarded, because the crop effect below calls this on every timeframe there is: a
  // timeline drag commits one per animation frame to every card on the list, and there
  // is no reason for a dozen charts to write a style each for a band none of them has.
  const clearSelection = useCallback(() => {
    if (!pendingRef.current) return;
    plotRef.current?.setSelect({left: 0, top: 0, width: 0, height: 0}, false);
    setPending(null);
  }, [pendingRef]);

  // The sweep, as the card around this chart reads it (see onSweepChange): reported while
  // the drag is drawn (from the cursor hook) and while its menu is open (below), and only
  // when it changes.
  const onSweepRef = useLatest(onSweepChange);
  const sweepKeyRef = useRef<string | null>(null);
  const reportSweep = useCallback(
    (sweep: {start: number; end: number} | null) => {
      // By the minute: a range's Leq is read off a minute grid (see rangeLeqs), so a drag
      // within one is the same reading, and reporting it would re-render for nothing.
      const minute = (ms: number) => Math.floor(ms / MINUTE_MS);
      const key = sweep && `${minute(sweep.start)}|${minute(sweep.end)}`;
      if (key === sweepKeyRef.current) return;
      sweepKeyRef.current = key;
      onSweepRef.current?.(sweep);
    },
    [onSweepRef],
  );
  useEffect(() => {
    reportSweep(pending ? {start: pending.start, end: pending.end} : null);
  }, [pending, reportSweep]);

  // Whether this row is anywhere near the viewport, and whether a crop arrived while
  // it wasn't. Refs, because nothing renders from either: scrolling a list must not
  // re-render the cards it moves past.
  const nearViewRef = useRef(true);
  const missedCropRef = useRef(false);

  // Push data in: once per new trace or mode, and while live as each record arrives — on
  // the frame after it does, so the newest reading is on the chart as soon as it can be.
  // Deliberately not keyed on `range`: the stored trace covers the whole project, so
  // cropping doesn't change a single value.
  //
  // Live, the window slides once per animation frame on the page's shared frame clock: a
  // scale change and a redraw of the plot as it stands, which is all that moving along the
  // clock takes. An arrival only marks the plot dirty, and the next frame projects it — so
  // a card with several monitors, or a page of cards, takes every record landing in one
  // frame in one redraw rather than one each. Its right edge is `now`, so the trace's end
  // trails off a little between records and catches up as each lands: a short gap at the
  // tip is the honest price of drawing nothing later than it arrived.
  //
  // Skipped for a row scrolled out of view, where the projection (a merge and a sort across
  // every monitor's window) and the redraw would both be for nobody — the flag stays set,
  // so it catches up on the first frame it is back. Anyone who asked for less motion gets
  // steps instead: the data as it arrives, and the window moved once a second so a monitor
  // that has gone quiet still visibly trails off.
  useEffect(() => {
    const apply = () => plotRef.current?.setData(project());
    apply();
    if (!live) return;
    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    let dirty = false;
    const onRecord = () => {
      if (reducedMotion) {
        if (nearViewRef.current) apply();
      } else {
        dirty = true;
      }
    };
    const unsubscribes = linesRef.current.map((l) =>
      noiseLive.subscribe(l.deviceId, onRecord),
    );
    const unsubscribeTicks = reducedMotion
      ? subscribeToClock(1000, () => {
          if (nearViewRef.current) apply();
        })
      : subscribeToFrames(() => {
          const plot = plotRef.current;
          if (!plot || !nearViewRef.current) return;
          if (dirty) {
            dirty = false;
            // setData resets the scales, and the x one through xRange — so this is the
            // slide for this frame as well, without a second redraw for it.
            apply();
            return;
          }
          const [min, max] = xRange();
          plot.setScale('x', {min, max});
        });
    return () => {
      for (const unsubscribe of unsubscribes) unsubscribe();
      unsubscribeTicks();
    };
    // `tags` too: a monitor's ignored stretch comes out of the envelope's data, and every
    // tag moves where the lines are cut, both of which only a fresh projection redraws.
    // The monitors subscribed to are `project`'s, which is keyed on them.
  }, [project, live, traces, tags, xRange, noiseLive, linesRef]);

  const applyCrop = useCallback(() => {
    const range = rangeRef.current;
    const plot = plotRef.current;
    if (!plot || !range) return;
    const {start, end} = range;
    const min = start / 1000;
    const max = end / 1000;
    // Already there, so there is nothing to redraw and nowhere new for the playhead to
    // be. Which is the ordinary case for exactly one chart: the one a pinch is happening
    // on, which set this scale itself a frame ago and would otherwise pay for uPlot
    // dropping its cached paths and clearing the canvas twice per frame of the gesture.
    // Every other caller arrives with numbers that did move.
    if (plot.scales.x.min === min && plot.scales.x.max === max) return;
    // The playhead keeps its instant while the axis under it moves; the setScale hook puts
    // the line back on the pixel that instant now falls on.
    plot.setScale('x', {min, max});
  }, [rangeRef]);

  // Cropping is a scale change and nothing more, which is the whole point of handing
  // the reduction to uPlot: it re-clips by binary search and redraws, with no data
  // rebuilt on either side. Live's window comes from the tick above instead.
  //
  // Deferred while the row is off-screen. A crop is what a timeline drag commits, once
  // per animation frame, to every card on the list at once — and setScale is not free even
  // when nothing moved: uPlot drops its cached paths and clears the canvas either way.
  // A list of locations is taller than the screen, so most of that redrawing is of rows
  // nobody is looking at.
  useEffect(() => {
    if (live) return;
    // A band is a region of *this* scale, and the scale is about to move under it —
    // whether the new crop came from this chart's own menu or from the timeline while
    // that menu stood open. The pixels it covers would name other instants afterwards,
    // so the selection goes with the timeframe it was drawn in.
    clearSelection();
    if (!nearViewRef.current) {
      missedCropRef.current = true;
      return;
    }
    applyCrop();
  }, [live, range?.start, range?.end, applyCrop, clearSelection]);

  // The other half of that: scrolling a deferred row back into view is what finally
  // pays for it. Generous margin, so the crop lands before the row is actually visible
  // rather than as it arrives.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        nearViewRef.current = entry?.isIntersecting ?? true;
        if (!nearViewRef.current || !missedCropRef.current) return;
        missedCropRef.current = false;
        applyCrop();
      },
      {rootMargin: '200px'},
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [applyCrop]);

  return (
    // The plot gets a wrapper of its own so the tooltip has something to be absolute
    // in: uPlot owns every child of its container, and React must not be inserting
    // siblings into a node another library is appending to.
    // Fills its card, down to the floor above. The plot inside is sized to this box by
    // the observer rather than the other way round, so the height comes from the layout
    // and nothing here has to know how many locations are sharing the page.
    <Box
      position="relative"
      h="full"
      minH={`${MIN_PLOT_HEIGHT}px`}
      w="full"
      onPointerMove={(e) => {
        hoverPill(e);
        liftComments(e);
      }}
      onPointerLeave={() => {
        setPill(null);
        liftComments(null);
      }}
    >
      <Box
        ref={containerRef}
        position="absolute"
        inset="0"
        overflow="hidden"
        // Over the trace the pointer picks an instant, so say so — the card around it may
        // be a link, and inheriting its pointer would promise a navigation instead. Both
        // modes: live has no playhead for the *page* to move, but the pointer still marks
        // a sample on this chart and still reads it out.
        cursor="crosshair"
        css={CHART_CSS}
      />
      {/* What crew noted on this chart, as labels along the plot's top edge: a marker's
          hung off its line at its instant, a range's spanning it from start to end.
          On the plot rather than in the tooltip, so a note is read where it is rather
          than found by hovering. Clipped to the plot area; a marker's label hangs left of
          its line near the right edge so it stays on it. Never in the pointer's way. */}
      {comments?.some((c) => c.text) && (
        <Box
          ref={overlayRef}
          position="absolute"
          overflow="hidden"
          pointerEvents="none"
        >
          {comments.map((comment) => {
            const {id, text} = comment;
            if (!text) return null;
            return (
              <Box key={id} data-comment-id={id} css={COMMENT_ITEM_CSS}>
                <HStack
                  {...CHART_READOUT_STYLE}
                  data-comment-label
                  gap="1"
                  py="0.5"
                  px="1.5"
                  // The one part of the overlay the pointer can reach, and only where
                  // there is something for it to do there: pressing the label opens the
                  // comment, to reword or delete (see onOpenComment).
                  pointerEvents={onOpenComment ? 'auto' : undefined}
                  {...(onOpenComment && {
                    as: 'button' as const,
                    type: 'button' as const,
                    'aria-label': `Edit comment: ${text}`,
                    cursor: 'pointer',
                    onClick: () => onOpenComment(comment),
                  })}
                  // A mark on the chart rather than copy, and a drag that strays onto it
                  // would otherwise select its text instead of sweeping the trace.
                  userSelect="none"
                >
                  <Text flex="1" minW="0" truncate>
                    {text}
                  </Text>
                </HStack>
              </Box>
            );
          })}
        </Box>
      )}
      {/* What a sweep across the trace opened, standing where it ended. A sibling of the
          plot and not a child of it, for the same reason the tooltip is: uPlot owns
          every node inside its container. Never both at once — a pending selection
          clears the tip and holds the cursor hook off. */}
      {pending && (
        <SelectionMenu
          at={pending}
          readings={measureSelection?.(pending)}
          onZoom={() => {
            const {start, end} = pending;
            clearSelection();
            onCrop?.({start, end});
          }}
          onTag={
            onTag &&
            ((type) => {
              const {start, end} = pending;
              clearSelection();
              onTag({start, end}, type);
            })
          }
          onClose={clearSelection}
        />
      )}
      <TracePill
        ref={setPillRef}
        nodeRef={pillRef}
        onUntag={onUntag}
        onOpenLimits={onOpenLimits}
      />
      <TraceTooltip
        ref={setTipRef}
        lines={lines}
        live={live}
        picked={picked}
        tokens={tokens}
      />
    </Box>
  );
}

// The hovered instant and what every monitor read at it, anchored in container pixels.
// The only readout there is: the numbers above a chart are what is arriving now, and
// this is what a particular moment of the trace was.
//
// The readings are here rather than only in the card's header because the header prints
// one number per series for the whole location (the loudest monitor's), while this chart
// may be drawing a line per monitor per series: what the tooltip answers is which line is
// which, which is also what the chart has no legend for.
type Tip = {
  left: number;
  top: number;
  // How far along the card that pixel sits, which is what keeps the readout inside it
  // (see ChartTooltip). Straight off cursorAnchor with the two coordinates.
  fraction: number;
  label: string;
  readings: TipReading[];
};

// Its own component with its own state, handing its setter up through `ref` for the
// plot's cursor hook to call: the tip changes on every frame of a hover, and only this
// subtree has anything to render for it.
function TraceTooltip({
  ref,
  lines,
  live,
  picked,
  tokens,
}: {
  ref: Ref<Dispatch<SetStateAction<Tip | null>>>;
  lines: readonly DeviceWindows[];
  live: boolean;
  picked: readonly SeriesKey[];
  tokens: readonly string[];
}) {
  const [tip, setTip] = useState<Tip | null>(null);
  useImperativeHandle(ref, () => setTip, []);
  if (!tip) return null;
  return (
    <ChartTooltip left={tip.left} top={tip.top} fraction={tip.fraction}>
      <Text fontSize="xs" lineHeight="1.2" fontWeight="semibold">
        {tip.label}
      </Text>
      {/* A row per series with something to say at that instant, named in full —
          `LCeq,5m`, not `5m`, because that is the only thing here that distinguishes a
          series from its twin in the other weighting: the two share a colour. Grouped
          under each monitor's name where the place has had several (see
          ChartTooltipReadings); the readings already arrive monitor by monitor. */}
      <ChartTooltipReadings
        headed={lines.length > 1}
        groups={[
          ...lines.flatMap(({deviceId}) => {
            const rows = tip.readings
              .filter((r) => r.deviceId === deviceId)
              .map(({series, db, ignored, limit}) => ({
                key: series,
                label: seriesLabel(series, live),
                value: formatDb(db, 'dB'),
                limit,
                color: tokens[picked.indexOf(series)],
                struck: ignored,
                over: exceedsLimit(db, limit),
              }));
            return rows.length === 0
              ? []
              : [{key: deviceId, heading: deviceId, rows}];
          }),
        ]}
      />
    </ChartTooltip>
  );
}

// The stretch the pointer is in, and where its pill stands: along the plot's bottom edge,
// centred on the stretch's visible part, so the pill stays put while the pointer moves
// through it rather than following it — and overhangs a stretch narrower than itself
// rather than moving off it.
//
// Two kinds: an ignored range (`tag` — "Ignored", with the way to take it back on its end),
// and a red one (`text` — the limit broken at the pointer, see overLimitText). Ignored wins
// where both are, since that is the one with something to do — and a set-aside stretch
// counts as over no limit anyway.
type Pill =
  | {tag: ChartTag; left: number; top: number}
  | {text: string; left: number; top: number};

// Owns its state for the same reason as TraceTooltip, driven by the chart's hoverPill.
function TracePill({
  ref,
  nodeRef,
  onUntag,
  onOpenLimits,
}: {
  ref: Ref<Dispatch<SetStateAction<Pill | null>>>;
  nodeRef: Ref<HTMLDivElement>;
  onUntag?: (tag: ChartTag) => void;
  onOpenLimits?: () => void;
}) {
  const [pill, setPill] = useState<Pill | null>(null);
  useImperativeHandle(ref, () => setPill, []);
  if (!pill) return null;
  return (
    <ChartPill
      ref={nodeRef}
      left={pill.left}
      top={pill.top}
      {...('tag' in pill
        ? {
            action: {
              label: 'Un-ignore range',
              onClick: () => {
                onUntag?.(pill.tag);
                setPill(null);
              },
            },
          }
        : {
            tone: 'limit' as const,
            onClick:
              onOpenLimits &&
              (() => {
                setPill(null);
                onOpenLimits();
              }),
          })}
    >
      {'tag' in pill ? 'Ignored' : pill.text}
    </ChartPill>
  );
}
