import {useMemo, useRef, useState} from 'react';
import {
  type AudioInputOption,
  type AudioOutputOption,
  type ReferenceMic,
} from './referenceMic';
import {useLatest} from './chartUtils';
import {type BandReading, type CalibrationResult} from './bandCalibration';
import {useAudioOutput} from './useAudioOutput';
import {useCalibrationRun} from './useCalibrationRun';
import {useCalStore} from './useCalStore';
import {useMicCapture} from './useMicCapture';

// Capturing one input off this computer and turning it into a band spectrum the device
// page can draw beside the monitor's own. The arithmetic all lives in referenceMic.ts —
// what is here is the browser: permission, the audio graph, and the several ways a
// microphone stops working while you are using it.
//
// Owned by the device route rather than by the /crew/noise layout, unlike the
// Bluetooth slice. The link to a monitor belongs to the layout because its records feed
// the shared ingest and leaving the section should not drop it; a microphone is the
// opposite on both counts — nothing else in the section reads it, and it *should* be
// released the moment you navigate away, because the browser's recording indicator stays
// lit until it is. Closing the panel that picked it releases it for the same reason.
//
// Composed of four parts, each in its own file: useCalStore (calibration files and the level
// they imply), useAudioOutput (the pink noise and where it plays), useCalibrationRun (the
// thirty-second measurement) and useMicCapture (the input, its graph and the panel). What
// they share is created here and passed down: the page's one AudioContext, the selected
// input, and the meter's level.

export type ReferenceMicSlice = {
  // Whether this browser can capture at all. False until the first effect runs, so that
  // the server and the first client paint agree (see useBleDevice, same reason).
  supported: boolean;
  // The picked input, or null for none — which is the default, and the teardown path.
  selected: AudioInputOption | null;
  // Every input worth offering. Refreshed on demand rather than on a timer, because only an
  // open panel cares — and the names are only there at all once grant() has run, which is
  // why the panel is never opened before it has.
  options: AudioInputOption[];
  starting: boolean;
  // The entry in REFERENCE_MICS the selected input matched, if any.
  mic: ReferenceMic | null;
  // The serial of the calibration file in use, and every serial there is a file for. Null
  // when the selected input has no file to go with it — either none has been dropped, or
  // several have and this input has not been paired with one yet.
  calSerial: string | null;
  serials: string[];
  /** Take a dropped file into storage and use it for the current input. */
  importCal: (text: string) => void;
  /** Use a stored file for the current input, remembering the pairing. */
  useCal: (serial: string | null) => void;
  // dB SPL at full scale, worked out from the calibration file. Nothing sets this by hand:
  // there is no number here a person knows better than the file does.
  sensitivityDb: number;
  // Whether that is a real figure rather than the nominal stand-in — which is to say whether
  // both halves are present, a microphone whose convention we know and its own file. False
  // means the curve's shape is worth something and its dB values are not.
  calibrated: boolean;
  warning: string | null;
  select: (option: AudioInputOption | null) => Promise<void>;
  refresh: () => Promise<void>;
  /**
   * Whether the panel that picks all this is showing — and the whole of the feature's
   * lifetime, which is why it lives here and not as a `useState` in whichever component
   * happens to render the panel.
   *
   * `open()` asks for the microphone before showing anything, so the prompt belongs to the
   * press that wanted it and the panel never appears unable to list a single input. `close()`
   * hands the input back. Together they are the invariant — closed implies nothing held open,
   * and so no recording indicator lit behind a page nobody is looking at — and having them
   * here means a second way to close the panel cannot forget half of it.
   */
  panelOpen: boolean;
  open: () => Promise<void>;
  close: () => void;
  /**
   * The band levels since the last call, in dB SPL, or null if no frame arrived. Called
   * once a second by the chart, whose tick is therefore what bounds the average — the same
   * clock the monitor's own bars are drawn on, so the two are always the same second.
   */
  drain: () => (number | null)[] | null;
  /**
   * One second of both instruments, handed over by whatever is drawing them — which is
   * BandSpectrumChart, and can only be it: `drain()` above *empties* the microphone's
   * accumulator, so anything sampling on a second clock would take frames the chart never sees
   * and pair them with a monitor's record from another moment.
   *
   * Null on either side means that instrument reported nothing this second. `deviceLastSeen` is
   * the monitor's own timestamp, which is how a run tells a monitor that has gone quiet from one
   * whose next record simply has not arrived yet — its clock and ours are independent.
   *
   * Called every second whether or not anything is being measured: it is also what maintains
   * `calibration.ready`, i.e. whether there is anything to measure with.
   */
  /**
   * The input's own A-weighted level as of the last second — what the meter in the Input
   * section shows (see InputLevelMeter).
   *
   * A function and not a value, because it is written several times a second by the frame loop
   * and nothing needs to render when it is: the meter reads it on its own clock, which is how
   * the charts on the page behind this one take their data. As state it would re-render the
   * whole panel at the frame rate to move one bar.
   *
   * Null where the microphone reported nothing — none picked, or none delivering.
   */
  inputLaeq: () => number | null;
  observeSecond: (
    device: BandReading | null,
    reference: BandReading | null,
    deviceLastSeen: number | null,
    // The monitor's published LAeq for this second. Passed alongside the spectrum rather than
    // derived from it: it is the figure the monitor's firmware computes and reports, which is
    // what makes comparing it to the microphone worth doing (see CalibrationResult.laeq).
    deviceLaeq: number | null,
  ) => void;
  /**
   * Measuring this monitor against the reference microphone: thirty seconds of both, and the
   * per-band difference between the two averages (see bandCalibration.ts).
   *
   * The run lives here because it needs the two things this hook owns — the microphone, and the
   * pink noise that gives both instruments something to agree about. Starting it plays the
   * noise; finishing or cancelling stops it.
   */
  calibration: CalibrationSlice;
  /**
   * The pink noise on its own, which is how you find out whether it is coming out of the right
   * speakers before spending thirty seconds on the assumption that it is (see pinkNoise.ts —
   * generated, full scale, looped).
   *
   * Refuses while a run is going rather than being hidden then: a run *is* the noise playing,
   * and switching it off halfway through would leave the average measuring a quiet room. The
   * panel disables the button for the same reason; this is the guard behind it.
   */
  noisePlaying: boolean;
  toggleNoise: () => Promise<void>;
  // Where the noise comes out, and everything it could come out of. Null is the system's own
  // choice, which is both the default and the way back from having named a device.
  outputs: AudioOutputOption[];
  output: string | null;
  // False in a browser with no way to route Web Audio (see isOutputSelectable), where the
  // above is fixed at null and the picker is not worth showing.
  outputSelectable: boolean;
  selectOutput: (deviceId: string | null) => Promise<void>;
  /**
   * Which channel of that output the noise is put on, and how many there are to choose from.
   *
   * `outputChannels` is the device's own `maxChannelCount` and not an assumption: a laptop's
   * speakers say two, HDMI says six or eight, and the sort of interface somebody doing this
   * has plugged in says rather more. Zero until a context exists to ask, and the panel shows
   * no picker below two — one channel is not a choice.
   *
   * `channel` is null for all of them, which is the default and what a measurement wants: the
   * pink noise is one mono buffer, so all of them means both speakers of a pair and the mic
   * hears their sum in the room. Naming one halves the acoustic power and moves the source,
   * so a result taken on one channel is not comparable with one taken on the pair — which is
   * why this is for checking what is wired where rather than for measuring through.
   */
  outputChannels: number;
  channel: number | null;
  selectChannel: (channel: number | null) => void;
};

// Nothing, running, or holding a finished reading. No 'settling' among them: settling is the
// first seconds of a run and not a state of its own — see SETTLE_SAMPLES, and the progress
// bar, which says so out of `seconds`.
export type CalibrationPhase = 'idle' | 'running' | 'done';

export type CalibrationSlice = {
  phase: CalibrationPhase;
  // Usable seconds counted so far, settle seconds included: what the progress bar is a fraction
  // of, out of CALIBRATION_SECONDS.
  seconds: number;
  // Whether a run could be started at all — a microphone picked, and *both* instruments
  // delivering as of the last second. Not merely "a microphone is open": a run that cannot be
  // fed cancels itself two seconds in, which is a worse way to find out.
  ready: boolean;
  // The last completed run's finding, kept until another is started or the input changes. Null
  // in every other case.
  result: CalibrationResult | null;
  start: () => Promise<void>;
  cancel: () => void;
  /**
   * Throw the last finding away, as something that has been acted on rather than stopped.
   *
   * For the panel to call once it has written a result to the monitor: the trims it was
   * measured against are gone, so the numbers no longer describe anything that exists, and
   * writing them a second time would take the same correction off twice (see trimsForResult,
   * which is relative to what it reads). `cancel` is not this — that one is for a run in
   * progress and does nothing to a finished one.
   */
  clear: () => void;
};

export function useReferenceMic(): ReferenceMicSlice {
  // One context for the page, shared by the capture and the noise. Chrome caps how many a
  // document may have open at once, so a new one per pick would run the page out of them
  // after a handful of tries; only the nodes hung off it are rebuilt on a change.
  const ctxRef = useRef<AudioContext | null>(null);
  const [selected, setSelected] = useState<AudioInputOption | null>(null);
  // Read by refresh, the devicechange handler, the calibration files and the run, all of
  // which outlive any one render.
  const selectedRef = useLatest(selected);
  // The input's level, for the meter in the panel. A ref and not state, for the reason given
  // on `inputLaeq`: it changes several times a second and only one small thing reads it.
  // Written by the capture's frame loop, cleared by a calibration reset.
  const laeqRef = useRef<number | null>(null);

  const output = useAudioOutput(ctxRef);
  const run = useCalibrationRun({
    startNoise: output.startNoise,
    stopNoise: output.stopNoise,
    isNoisePlaying: output.isNoisePlaying,
    selectedRef,
    laeqRef,
  });
  const store = useCalStore({
    selected,
    selectedRef,
    resetCalibration: run.resetCalibration,
  });
  const capture = useMicCapture({
    ctxRef,
    selected,
    setSelected,
    selectedRef,
    laeqRef,
    scaleRef: store.scaleRef,
    pairInput: store.pairInput,
    resetCalibration: run.resetCalibration,
    noisePlaying: output.slice.noisePlaying,
    stopNoise: output.stopNoise,
    syncChannels: output.syncChannels,
    updateOutputs: output.updateOutputs,
  });

  const {calibration, observeSecond, toggleNoise} = run;
  return useMemo(
    () => ({
      ...capture,
      ...store.slice,
      ...output.slice,
      selected,
      observeSecond,
      calibration,
      toggleNoise,
    }),
    [
      capture,
      store.slice,
      output.slice,
      selected,
      observeSecond,
      calibration,
      toggleNoise,
    ],
  );
}
