import {
  createSystem,
  defaultConfig,
  defineRecipe,
  SystemConfig,
} from '@chakra-ui/react';
import {
  checkboxAnatomy,
  radioCardAnatomy,
  radioGroupAnatomy,
  sliderAnatomy,
  switchAnatomy,
  tabsAnatomy,
} from '@chakra-ui/react/anatomy';

// ---------------------------------------------------------------------------
// The accent
// ---------------------------------------------------------------------------

// The crew area's accent: blue in light mode, yellow in dark. Primary buttons,
// checkboxes, switches, radios and tabs take it (see the recipes below), and
// pages ask for it by name (`accent.solid`, `colorPalette="accent"`).
//
// One hue per appearance, aliased rather than re-specified, so retuning it is a
// single edit. Yellow was picked against /crew/noise's dark page; on white it
// is a highlighter, so light mode takes the blue the rest of /crew already used
// for links and focus rings. Chakra's `yellow.contrast` is already black in
// both modes, which is what a yellow solid needs.
//
// `brand` is deliberately not this: it means the organisation's colour (see
// theme.ts), and the accent is the crew area's, not a second brand.
const ACCENT_HUE = 'yellow';
const ACCENT_HUE_LIGHT = 'blue';

/**
 * One entry of the accent block: the light hue's token, and the dark hue's.
 *
 * Both halves are aliases rather than values, so neither palette is restated here — the
 * day Chakra retunes either one, this follows. `dark` is given separately only where the
 * yellow half is pinned to a step rather than to a semantic name, which is the two places
 * /crew/noise insists on exactly #facc15.
 */
const accentPair = (light: string, dark: string = light) => ({
  value: {
    _light: `{colors.${ACCENT_HUE_LIGHT}.${light}}`,
    _dark: `{colors.${ACCENT_HUE}.${dark}}`,
  },
});

const STEPS = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'] as const; // prettier-ignore

// `semanticTokens.colors.accent`. Defining this block is what registers
// `accent` as a colorPalette; the keys are Chakra's own contract for one. Two
// of them deliberately differ from the yellow palette they otherwise alias, so
// that /crew/noise has exactly one accent value: the focus ring, a lit chip,
// the timeline's crop grips and the middle of the series ramp are all
// literally #facc15. That equality is pinned by theme-crew.test.ts — and it
// does mean `colorPalette="accent"` and `colorPalette="yellow"` are not
// interchangeable.
const accentSemantic = {
  // The numeric scale too, not just the named surfaces: Chip reaches for
  // `colorPalette.600` directly, because the semantic surfaces stop at
  // `emphasized` and a filled chip's hover wants the step above it. Semantic
  // like the rest, so a step is blue in light and yellow in dark as well — a
  // plain token can't vary by appearance.
  ...Object.fromEntries(STEPS.map((step) => [step, accentPair(step)])),
  contrast: accentPair('contrast'),
  fg: accentPair('fg'),
  subtle: accentPair('subtle'),
  muted: accentPair('muted'),
  emphasized: accentPair('emphasized'),
  // The two pinned to a step rather than to a name, in dark: `solid` is the
  // middle of the noise series ramp and `focusRing` is that same value again.
  // Light has no ramp to agree with, so both take blue's own semantic answer.
  solid: accentPair('solid', '400'),
  focusRing: accentPair('focusRing', '400'),
  border: accentPair('border'),
};

// ---------------------------------------------------------------------------
// /crew/noise colours
// ---------------------------------------------------------------------------

// The colour vocabulary of /crew/noise: `chart.*` and `map.*`.
//
// The section's *page* renders dark — crew.noise.tsx wraps the layout in
// <Theme appearance="dark"> — so everything here is a dark-only decision and none
// of it carries a light half. That is also why the two *overrides* the section
// needs (the page ground and the focus ring) are `_dark` values in the
// semantic tokens below rather than entries here: the dark half of a crew token is, by construction, the
// noise area's value. If /crew ever goes dark somewhere else that stops being
// true, and the fix is a custom condition — `conditions: {noise: '.noise &'}` on
// the system, `_noise` on those two tokens, and the class on that wrapper.
//
// "Page", not "area", is the load-bearing word: the overlays Chakra portals to
// <body> land outside that scope and render light, so anything reaching for a name
// from here has to be inside the page. The two floating panels are the exception
// and wrap themselves in <Theme appearance="dark"> to earn it.
//
// Everything below is a *new* name rather than an override, so it needs no
// scoping at all: nothing outside this section refers to `chart.*` or `map.*`.

// One literal table: a token path against the Chakra scale step it stands for —
// or, where the two appearances need different steps, against one for each.
// Every other export is derived from it, so recolouring anything is one edit
// here rather than an edit here and a matching one in the canvas layer.
//
// Almost every entry is a bare step, because almost every entry is only ever
// drawn on the section's dark page. The pairs are the tokens the calibration
// chart reaches for, which is the one thing here rendered on a light ground —
// its panel is portalled and no longer re-establishes the dark scope (see
// ReferenceMicPanel). A pair costs the CSS side nothing: `nest` below emits it
// as a condition, so a Chakra consumer follows whatever appearance it is under
// without being told. The canvas is what has to be told (see themeHex).
//
// Keys are spelled the way they will read as CSS variables. Chakra formats a
// var name by joining the path with `-` and then dash-casing it, which means
// camelCase gains a separator (`eqFast` → `eq-fast`) while an underscore is
// passed through untouched. `eqFast` and `eq-fast` therefore collide silently.
const NOISE_COLORS = {
  // The chart series ramp: a yellow → orange → red arc, lightest at the
  // shortest averaging window. Validated against the section's ground
  // (gray.900) for chroma and for ≥3:1 contrast. Adjacent pairs sit in the
  // ΔE 6–8 colour-vision-deficiency floor band, which is legal here because
  // colour is never the only cue: every number carries its series' name, and
  // the chart's tooltip names every line. A kind's two weightings share a shade.
  //
  // Keys are SeriesKind's own values verbatim (`eq_fast`, `eq_5m`, …) so the path
  // is mechanically `chart.series.${kind}` and no two keys can fold together.
  'chart.series.eq_fast': 'yellow.200',
  'chart.series.eq_5m': 'yellow.400',
  'chart.series.eq_30m': 'orange.400',
  'chart.series.fmax': 'red.400',
  'chart.series.peak': 'red.600',

  // Chart chrome. `rule` is the hairline the readout pills are outlined in and
  // the project timeline draws its ticks with — one step lighter than
  // `border.emphasized`, which is what it needs to be to stay visible both over
  // the toolbar and inside the 15% accent wash of a crop window.
  'chart.axis': {_light: 'gray.600', _dark: 'gray.400'},
  // The grid is the quietest chrome there is — `border`, not `border.emphasized`: it is for
  // placing a trace, and read against it the dashed limit rules and the traces come first.
  'chart.grid': {_light: 'gray.300', _dark: 'gray.800'},
  'chart.rule': {_light: 'gray.300', _dark: 'gray.600'},
  // Where a limit was breached, as a mark on the project timeline (see TimelineMarkers).
  // The chart's own rules are drawn in their series' shade instead (see drawLimits); this
  // one stands for every series at once, so it takes a colour of its own.
  'chart.limit': 'red.500',
  // A stretch crew tagged to be ignored, washed under the trace (see drawTags). Grey, so
  // it reads as "set aside" rather than as another mark competing with the red rules.
  'chart.ignored': 'gray.500',
  // A range's Leq — its badge on the card, and the rule of a limit
  // written against it (see rangeLeqs). A light neutral off the ramp: it is the mean of a
  // stretch rather than one more averaging window, and it has to stay clear of the limit's
  // red and the playhead's.
  'chart.range': 'gray.300',
  // The playhead — the line down every chart and the strip at the instant being read, and
  // its head. Red, the way an editing timeline draws it, so it reads as the one moving mark
  // over everything that is data; the same red as a limit (see chart.limit), which never
  // stands where the playhead does, being a rule across a stretch or a wash behind it.
  'chart.playhead': 'red.500',
  'chart.readout.bg': {_light: 'gray.50', _dark: 'gray.800'},
  // The ground a plot is drawn on, as a value the canvas can paint with — the same step the
  // section's `bg` resolves to in dark, which is the only mode this section has. What the
  // lines are cased in (see LINE_CASING_PX), and the playhead (see PLAYHEAD_CASING): an edge
  // of the ground around a line is what keeps two lines apart where they cross, without
  // adding a colour of its own.
  //
  // Not `map.ground`, though it is the same step today: that one is the basemap's ground and
  // answers to mapStyle.ts's lightness ladder. Two names because the two have no reason to
  // follow each other.
  'chart.ground': 'gray.900',

  // The band spectrum's bars are the fast-window shade — it is the same
  // measurement, drawn against frequency instead of time.
  //
  // Its light half is off the ramp entirely, because in light the section's colour is
  // blue rather than yellow (see the accent above) — and it is the *same* blue,
  // `blue.solid`, which is what a primary button is filled with. 5.17:1 on white, so it
  // clears the 3:1 a bar has to and the 4.5:1 the same token has to as 12 px type in the
  // readout beside it. No yellow step does both: yellow.600 is 2.94:1, and the ones that
  // pass are browns.
  'chart.band.bar': {_light: 'blue.600', _dark: 'yellow.200'},
  // The reference microphone's spectrum, over those bars. Off the ramp on
  // purpose: every other series colour here distinguishes one averaging window
  // from another of the same measurement, and this one distinguishes a second
  // instrument. Cyan reads at 3:1 or better against the section's ground and is
  // far enough from yellow.200 to stay legible where the two lines cross.
  //
  // The light half mirrors that arrangement rather than repeating its hue: the pair on
  // the page is warm against cool, and with the monitor's own bars turning blue in light
  // the second instrument has to go the other way to stay the other instrument. Orange
  // against blue is also the one pair no colour-vision deficiency collapses. Cyan would
  // have been neither — beside blue.600 it is a shade of the same thing.
  'chart.band.ref': {_light: 'orange.700', _dark: 'cyan.300'},

  // The map. Only the anchors that have to agree with the rest of the page are tokens —
  // the ground, the labels, the pin's two greys and the ramp its levels are coloured by;
  // the basemap's own lightness ladder stays local to mapStyle.ts, where it has one
  // consumer and means nothing to anything else.
  'map.ground': 'gray.900',
  'map.label': 'gray.400',
  'map.pin.fill': 'gray.50',
  'map.pin.label': 'gray.900',
  'map.pin.fillStale': 'gray.400',
  'map.pin.labelStale': 'gray.700',

  // The pin ramp: how loud, as a colour, so a site can be read at a glance without
  // reading six numbers. Green through yellow to orange in even 10 dB steps from 50 (see
  // pinScale): green for quiet is the convention every noise map uses, and the one thing
  // about this scale nobody has to be told.
  //
  // Hue, nearly only: the first four sit at the same perceptual lightness (OKLCH L 0.80),
  // stepping from green (h 150) through lime and yellow to amber (h 85), each at the most
  // chroma sRGB allows there. The hot end steps off it — band 5 to L 0.76 at h 62, band 6 to
  // L 0.69 at h 36 — because orange and red-orange at L 0.80 can only be peach and salmon,
  // and the top of the scale has to look hot. Still clear of the over-limit pin's red.600,
  // which is darker and redder again.
  //
  // The default scale has no lime, and its steps are not level across hues — green.500
  // beside yellow.200 read as a dark pin and a pale one before they read as two
  // colours — so these are written out as hex rather than picked off it.
  //
  // Two adjacent steps here are a step apart in hue — but the honest reason this is
  // legible at six steps is that colour is never the only cue: every pin prints its own
  // number, and the legend at the corner of the map spells the boundaries. Under a
  // red-green deficiency the green end and the orange end can come close, which is the
  // price of green for quiet; the numbers are what carry it there.
  //
  // Every step takes the dark `map.pin.label` over it (5.9:1 at the worst, band 6; 9:1 or
  // better on the first four). One label colour for the ramp is also what
  // keeps a pin from changing two things at once as a stage gets louder.
  //
  // Numbered rather than named — `quiet`/`loud` would be six adjectives for what is one
  // ordered scale, and the numbers are the order.
  'map.pin.band.1': '#49de78',
  'map.pin.band.2': '#94d53c',
  'map.pin.band.3': '#cfc20c',
  'map.pin.band.4': '#edb40e',
  'map.pin.band.5': '#fd9305',
  'map.pin.band.6': '#ff6034',

  // Over the limit written for that place: the pill turns red, and its number and the
  // triangle ahead of it (the same sign the cards print beside theirs, see
  // LocationReadings) turn white. Red is the one colour the ramp stops short of, so an
  // over-limit pin cannot be mistaken for a loud band — and the sign keeps it from resting on
  // colour alone. White on red.600 is 4.8:1. `gray.50` stands in for white, the table
  // resolving scale steps only; it is the same near-white the plain pill is filled with.
  'map.pin.fillOver': 'red.600',
  'map.pin.over': 'gray.50',
} as const;

/**
 * Which half of a two-valued token to take.
 *
 * Named rather than a boolean because it is what the caller *is* — a chart on the page,
 * a chart in a light panel — and the canvas has no way to find that out for itself. See
 * themeHex.
 */
export type Appearance = 'light' | 'dark';

export type NoiseColorToken = keyof typeof NOISE_COLORS;

// A step, or one step per appearance. The step alone is the common case and reads as
// "this colour does not depend on where it is drawn", which for everything on the
// section's own page is true. A step is a scale name (`gray.900`) or, where no step of the
// default scale is the colour wanted, a 6-digit hex written out (see the pin ramp).
type NoiseColorValue = string | {_light: string; _dark: string};

const isHex = (step: string) => /^#[0-9a-f]{6}$/i.test(step);

// How a step is written into Chakra's token tree: a reference to the scale, or the literal.
const tokenRef = (step: string) => (isHex(step) ? step : `{colors.${step}}`);

const stepFor = (value: NoiseColorValue, appearance: Appearance): string =>
  typeof value === 'string'
    ? value
    : appearance === 'light'
      ? value._light
      : value._dark;

// The runtime half of the type above, for the tests that walk every token.
export const NOISE_COLOR_TOKENS = Object.keys(
  NOISE_COLORS,
) as NoiseColorToken[];

// What series.ts stores instead of a hex. Derived from the table rather than
// written out, so a series token that isn't in the theme is a type error at the
// point it is used.
export type ChartSeriesToken = Extract<
  NoiseColorToken,
  `chart.series.${string}`
>;

const SCALE = defaultConfig.theme!.tokens!.colors! as Record<
  string,
  Record<string, {value: string}>
>;

// Canvas 2D rejects `var(...)`, and Google Maps wants a style object of plain
// strings, so both need the concrete value rather than the token. Resolving it
// from the table at module load — rather than reading a CSS variable off the
// document once the plot mounts — is what makes those two layers testable in
// node, safe under SSR, and free of a fallback colour that can drift away from
// the token it stands in for. It also keeps a var-of-var chain off a canvas
// `strokeStyle`, where an unresolved `var()` string fails silently to black.
const resolve = (appearance: Appearance) =>
  Object.fromEntries(
    NOISE_COLOR_TOKENS.map((token) => {
      const step = stepFor(NOISE_COLORS[token], appearance);
      if (isHex(step)) return [token, step];
      const [family, level] = step.split('.');
      const value = SCALE[family!]?.[level!]?.value;
      if (!value) {
        throw new Error(`theme-crew: unknown scale step ${step} for ${token}`);
      }
      return [token, value];
    }),
  ) as Record<NoiseColorToken, string>;

// Both halves resolved up front rather than on demand: the table is a few dozen
// entries, the work is a string split and two lookups, and doing it once means a
// canvas asking for a colour mid-draw is a property read.
export const NOISE_HEX = Object.freeze({
  light: Object.freeze(resolve('light')),
  dark: Object.freeze(resolve('dark')),
});

/**
 * A noise token's concrete hex, for the canvas and map layers.
 *
 * `dark` by default, which is every caller but one: the section's page renders dark, and
 * so does everything drawn on it. The exception says so at the call site (see
 * CalibrationResultChart) rather than sniffing the DOM for it — which is not a shortcut
 * but the only workable answer. A canvas cannot inherit a CSS colour, and reading the
 * variable back is worse than it looks: Chakra compiles these to `var()` chains and
 * `getPropertyValue` returns a custom property *unresolved*, so what would reach
 * `fillStyle` is the literal string `var(--colors-…)`, which fails silently to black.
 * Appearance is a fact about where a chart is mounted, and the thing that mounts it is
 * the thing that knows.
 */
export const themeHex = (
  token: NoiseColorToken,
  appearance: Appearance = 'dark',
): string => NOISE_HEX[appearance][token];

// The flat table above, folded into the nested shape Chakra wants. Written as a
// fold rather than by hand so the two can't disagree about what exists.
const nest = (paths: readonly NoiseColorToken[]) => {
  const out: Record<string, unknown> = {};
  for (const path of paths) {
    const keys = path.split('.');
    let node = out;
    for (const key of keys.slice(0, -1)) {
      node = (node[key] ??= {}) as Record<string, unknown>;
    }
    const step = NOISE_COLORS[path] as NoiseColorValue;
    // A pair becomes a condition, which is the whole of what a Chakra consumer needs:
    // `color="chart.band.bar"` inside a light panel resolves to the light half with
    // nothing passed to it, unlike the canvas above.
    node[keys[keys.length - 1]!] = {
      value:
        typeof step === 'string'
          ? tokenRef(step)
          : {_light: tokenRef(step._light), _dark: tokenRef(step._dark)},
    };
  }
  return out;
};

// ---------------------------------------------------------------------------
// The system
// ---------------------------------------------------------------------------

const overrides: SystemConfig = {
  theme: {
    keyframes: {
      // The limit's beat on a noise reading (see LIMIT_BEAT_MS): the glow, the chevron and the
      // over-limit badge's name row all run one cycle of the same length, in phase, and all
      // come to their height together at its middle — the glow at full, the chevron passing
      // through where it sits, the name row saying LIMIT — so a badge says one thing on one
      // beat rather than three things at three rates.
      //
      // The glow breathing on a reading heading towards or away from its limit (see
      // limitGlow): up from a fifth to full at the middle of the beat, and back. Deeper than
      // Chakra's own `pulse`, which only dips to half — fine for a skeleton, too faint for
      // something meant to be noticed from across a field.
      limitPulse: {
        '0%, 100%': {opacity: '0.2'},
        '50%': {opacity: '1'},
      },
      // The chevron beside a reading heading towards or away from its limit (see
      // limitGlow), travelling the way the level is: it fades in below (or above) where it
      // sits, passes through it at the middle of the beat, and fades out past it — one step
      // of a direction, over and over, rather than a bounce that comes back. In `em`, so the
      // step scales with the badge.
      limitDriftUp: {
        '0%': {transform: 'translateY(0.2em)', opacity: '0'},
        '40%, 60%': {opacity: '1'},
        '100%': {transform: 'translateY(-0.2em)', opacity: '0'},
      },
      limitDriftDown: {
        '0%': {transform: 'translateY(-0.2em)', opacity: '0'},
        '40%, 60%': {opacity: '1'},
        '100%': {transform: 'translateY(0.2em)', opacity: '0'},
      },
      // The two halves of an over-limit badge's name row (see OverLimitLabel): the limit for
      // the middle half of the beat, round the glow's and the chevron's height, and the
      // reading's own name for the rest. Run with `step-end`, so each holds and then swaps
      // outright rather than cross-fading through a blur of both.
      limitLabelName: {
        '0%': {opacity: '1'},
        '25%': {opacity: '0'},
        '75%, 100%': {opacity: '1'},
      },
      limitLabelLimit: {
        '0%': {opacity: '0'},
        '25%': {opacity: '1'},
        '75%, 100%': {opacity: '0'},
      },
    },
    tokens: {
      fonts: {
        // The crew area uses the system-default UI font (rather than the
        // marketing site's Space Grotesk) for a more native, legible feel.
        heading: {value: 'system-ui, sans-serif'},
        body: {value: 'system-ui, sans-serif'},
      },
    },
    semanticTokens: {
      colors: {
        accent: accentSemantic,
        // /crew/noise's `chart.*` and `map.*`. New names rather than overrides,
        // so they need no scoping — see the top of the noise section above for
        // why its two actual overrides (the page ground just below, and the
        // focus ring) are `_dark` values instead.
        ...nest(NOISE_COLOR_TOKENS),
        // Nudges the light scale one step off pure white — but every entry has
        // to keep its `_dark` half. A flat value replaces Chakra's light/dark
        // pair outright, so a light grey would still be a light grey under
        // `.dark`; /crew/noise's page renders in a dark scope, and that is what
        // put near-white surfaces (`bg.muted`) under near-white text (`fg`).
        // Everything below the first entry differs only in its `_light` half.
        bg: {
          // The dark half is /crew/noise's ground, declared here rather than
          // asserted by the section's root. Pure black was only ever the default:
          // the wrapper painted itself gray.900 while html/body stayed black
          // behind it, which iOS shows you every time the page overscrolls. (The
          // page's scroll chain is contained now, so the two no longer have to
          // agree — see crew.noise.)
          DEFAULT: {
            value: {_light: '{colors.white}', _dark: '{colors.gray.900}'},
          },
          subtle: {
            value: {_light: '{colors.gray.100}', _dark: '{colors.gray.950}'},
          },
          muted: {
            value: {_light: '{colors.gray.100}', _dark: '{colors.gray.900}'},
          },
          emphasized: {
            value: {_light: '{colors.gray.200}', _dark: '{colors.gray.800}'},
          },
          inverted: {
            value: {_light: '{colors.gray.900}', _dark: '{colors.white}'},
          },
        },
        // Focus rings/outlines are blue across the crew area. Components use the
        // (default) gray colorPalette, whose `focusRing` token drives
        // `--focus-ring-color`, so overriding it here recolors every focus ring.
        //
        // Dark is /crew/noise's page, where the ring is the section's accent
        // instead — blue against gray.900 is the ring you have to look for. Done
        // at the token rather than by hanging a `colorPalette` on that page's
        // root so that the pair travels with the colour mode rather than with the
        // DOM: the page's own controls get the accent ring, and the menus,
        // dialogs and toaster it opens — portalled to <body> and light — get the
        // blue one that belongs on a light surface.
        gray: {
          focusRing: {
            value: {
              _light: '{colors.blue.focusRing}',
              _dark: '{colors.accent.focusRing}',
            },
          },
        },
      },
    },
    recipes: {
      // A primary button is the accent (blue in light mode, yellow in dark), across the
      // whole crew area, matching the accent the booking page's controls use.
      //
      // On the variant rather than on `base`, because "primary" is what `solid` means —
      // an outline or a ghost button is the same action offered quietly, and tinting
      // those would make every secondary control in the area read as one more thing to
      // press.
      //
      // `colorPalette` and not `bg`/`color` outright, so that the whole of Chakra's solid
      // recipe — the hover, the expanded state, the contrast pair — keeps deciding how the
      // palette is used, and so that a button that names its own palette still wins:
      // style props are merged after recipe styles (see useResolvedProps), which is what
      // keeps the one `colorPalette="orange"` save button orange.
      button: defineRecipe({
        variants: {variant: {solid: {colorPalette: 'accent'}}},
      }),
      // Links are blue by default across the crew area, and the accent in
      // /crew/noise — blue.solid only just clears 5:1 against that section's
      // ground, and reads as a foreign colour next to everything else on the page.
      // `_dark` compiles to `.dark &, .dark .chakra-theme:not(.light) &`, so only
      // links inside that page turn; the ones in its dialogs and menus, which sit
      // outside the scope, stay blue.
      link: defineRecipe({
        base: {color: {base: 'blue.solid', _dark: 'accent.fg'}},
        variants: {
          variant: {
            plain: {color: {base: 'blue.solid', _dark: 'accent.fg'}},
            underline: {color: {base: 'blue.solid', _dark: 'accent.fg'}},
          },
        },
      }),
    },
    slotRecipes: {
      // Selection controls are the accent (blue light, yellow dark), like a
      // primary button: a checked checkbox, switch or radio, a slider's range,
      // and the selected tab. On the root so the palette cascades to the parts, and as a
      // `colorPalette` so a control that names its own still wins.
      ...Object.fromEntries(
        Object.entries({
          switch: switchAnatomy,
          radioGroup: radioGroupAnatomy,
          radioCard: radioCardAnatomy,
          slider: sliderAnatomy,
          tabs: tabsAnatomy,
        }).map(([name, anatomy]) => [
          name,
          {slots: anatomy.keys(), base: {root: {colorPalette: 'accent'}}},
        ]),
      ),
      checkbox: {
        slots: checkboxAnatomy.keys(),
        base: {
          root: {colorPalette: 'accent'},
          // Rounder than Chakra's 2px. Where `corner-shape` is supported
          // (Chromium only so far) the corners are a squircle instead, with a
          // larger radius since a squircle's curve looks tighter at the same
          // value; elsewhere the plain radius is the fallback.
          control: {
            borderRadius: 'sm',
            '@supports (corner-shape: squircle)': {
              borderRadius: '6px',
              cornerShape: 'squircle',
            },
          },
        },
      },
      // Make the selected segment dark with light text so it's easy to spot.
      //
      // The dark background sits on the selected item itself, not on the
      // floating `indicator`. Chakra's default puts the two on different
      // elements: the text colour flips the moment `data-state` changes, while
      // the background is a separate box that *slides* into place. For the
      // length of that slide the selected label is light text on the light
      // track — invisible — and if the transition is interrupted (a route
      // change that mounts a map, say) it stays that way. Painting both in one
      // rule means they can never disagree. The indicator is then redundant, so
      // it's hidden rather than left to animate behind an opaque item.
      // A table's rows are the surface they sit on, not the page behind them.
      //
      // Chakra's `line` variant paints each row `bg`, which reads as "the default
      // background" — and for stock Chakra it is white, so the rule is invisible. Here
      // `bg` is the page ground (white light, gray.900 dark, just above), which made
      // every row a grey band across whatever panel it was in — a dialog, a card.
      //
      // `bg.panel` instead: the token the surfaces themselves use, so a row matches the
      // thing it is drawn on and follows it into a forced light or dark appearance. It has
      // to go on the variant rather than `base`, because a variant's styles win over base.
      table: {
        slots: [
          'root',
          'header',
          'body',
          'row',
          'columnHeader',
          'cell',
          'footer',
          'caption',
        ],
        variants: {
          variant: {
            line: {row: {bg: 'bg.panel'}},
          },
        },
      },
      segmentGroup: {
        slots: [
          'root',
          'item',
          'indicator',
          'label',
          'itemText',
          'itemControl',
        ],
        base: {
          // One step further than Chakra's `bg.muted`, which against this
          // theme's page `bg` is only a 2% step — the unselected half reads as
          // page background rather than as the other half of a control.
          root: {bg: 'bg.emphasized'},
          indicator: {display: 'none'},
          item: {
            _checked: {bg: 'fg', color: 'fg.inverted', shadow: 'sm'},
            // The pre-hydration rule is more specific than `_checked`, so it has
            // to repeat the same pair rather than inherit it.
            '&[data-state=checked][data-ssr]': {bg: 'fg', color: 'fg.inverted'},
          },
        },
      },
    },
  },
  globalCss: {
    'html, body': {
      bg: 'bg',
      color: 'fg',
    },
  },
};

export default createSystem(defaultConfig, overrides);
