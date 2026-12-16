import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import {toaster} from '../chakra-snippets/toaster';
import {errorMessage, errorToast} from '../toast';
import {
  audioInputOptions,
  bandBins,
  bandDb,
  createBandAccumulator,
  DEVICE_FFT_SIZE,
  DEVICE_SAMPLE_RATE,
  isMicCaptureSupported,
  sameOptions,
  settingsWarnings,
  type AudioInputOption,
  type BandAccumulator,
} from './referenceMic';
import {aWeightedDb} from './bandCalibration';
import {openContext} from './useAudioOutput';
import type {ReferenceMicSlice} from './useReferenceMic';

// The microphone half of useReferenceMic: permission, the capture graph, the frame loop, and
// the panel whose lifetime is the input's. The AudioContext (`ctxRef`), the selection and the
// meter's level (`laeqRef`) are shared with the other parts and passed in.

// How often a frame is taken, which comes out at ~22 a second. The device runs its FFT
// every 2048 samples — 42.7 ms, a 50 % overlap of its 4096-point window — so this is the
// same cadence over the same window length.
//
// An interval rather than requestAnimationFrame, for two reasons that both cut the same
// way: rAF ties the number of frames per second to the display's refresh rate, and it
// stops entirely in a background tab, where this degrades to one throttled frame instead
// of none. Neither biases the average — it is a mean over linear power, so a frame skipped
// costs variance and not accuracy — but "no frames at all" has to travel up as null, and
// a tab nobody is looking at is exactly when that is hardest to notice.
const FRAME_MS = 45;

// How often the input meter is recomputed, as a number of frames. The monitor's own fast
// window is 125 ms, so three frames (~135 ms) is the same integration this section's other
// instrument uses — fast enough to follow a hand over the capsule, slow enough that the
// figure beside the bar is readable rather than flickering through three digits.
//
// Frames and not milliseconds: the accumulator's mean is unbiased in the frame count (see
// createBandAccumulator), so counting frames stays correct across an interval the browser
// let drift, where a wall-clock deadline would average a varying number of them.
//
// Strictly this makes the meter a fast-weighted A level rather than an Leq over any useful
// window — which is what a meter should be. The run's LAeq, the one that ends up in a
// result, is still averaged over its thirty seconds (see bandCalibration).
const METER_FRAMES = 3;

export type MicCaptureSlice = Pick<
  ReferenceMicSlice,
  | 'supported'
  | 'options'
  | 'starting'
  | 'warning'
  | 'select'
  | 'refresh'
  | 'panelOpen'
  | 'open'
  | 'close'
  | 'drain'
  | 'inputLaeq'
>;

export function useMicCapture({
  ctxRef,
  selected,
  setSelected,
  selectedRef,
  laeqRef,
  scaleRef,
  pairInput,
  resetCalibration,
  noisePlaying,
  stopNoise,
  syncChannels,
  updateOutputs,
}: {
  ctxRef: RefObject<AudioContext | null>;
  selected: AudioInputOption | null;
  setSelected: Dispatch<SetStateAction<AudioInputOption | null>>;
  selectedRef: RefObject<AudioInputOption | null>;
  laeqRef: RefObject<number | null>;
  // The calibration's level and per-band correction, read on the frame loop's clock.
  scaleRef: RefObject<Parameters<typeof bandDb>[1]>;
  pairInput: (option: AudioInputOption) => void;
  resetCalibration: () => void;
  noisePlaying: boolean;
  stopNoise: () => void;
  syncChannels: (ctx: AudioContext) => void;
  updateOutputs: (devices: MediaDeviceInfo[]) => void;
}) {
  const [supported, setSupported] = useState(false);
  const [options, setOptions] = useState<AudioInputOption[]>([]);
  const [starting, setStarting] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => setSupported(isMicCaptureSupported()), []);

  const streamRef = useRef<MediaStream | null>(null);
  // Held for the whole session, not because anything reads them again, but because a
  // source node with no reference left to it has been collected — and then goes silent —
  // in more than one browser.
  const nodesRef = useRef<AudioNode[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const framesRef = useRef<BandAccumulator | null>(null);
  // A second accumulator, for the meter alone. Not a faster drain of the one above: that one
  // is emptied once a second by whatever is drawing the spectrum (see drain), and a second
  // consumer taking frames out of it would leave that chart averaging whatever was left.
  const meterFramesRef = useRef<BandAccumulator | null>(null);
  // One buffer for the life of the input, refilled in place ~22 times a second. Allocating
  // it per frame would be 8 KB of immediate garbage every 45 ms — 178 KB/s on a page that is
  // also decoding records and redrawing two charts.
  const spectrumRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  // Bumped by every teardown, so a getUserMedia that resolves after one — StrictMode
  // mounts every effect twice in development, and the second mount's cleanup runs while
  // the first mount's request is still in flight — knows to stop its own tracks rather
  // than install a microphone nobody asked for and nothing will switch off.
  const generationRef = useRef(0);

  // Everything that stops being true when there is no input, in one place: three paths used
  // to spell this out and had already diverged — the unplug handler left `warning` behind, so
  // a sample-rate complaint outlived the microphone it was about.
  const clearSelection = useCallback(() => {
    setSelected(null);
    setWarning(null);
  }, [setSelected]);

  const releaseInput = useCallback(() => {
    generationRef.current++;
    for (const node of nodesRef.current) {
      try {
        node.disconnect();
      } catch {}
    }
    nodesRef.current = [];
    analyserRef.current = null;
    framesRef.current = null;
    meterFramesRef.current = null;
    spectrumRef.current = null;
    // The tracks, not just the graph: the tab's recording indicator follows the track and
    // not the AudioContext, so a page that only disconnected would look like it is still
    // listening — on a crew tool, indistinguishable from a bug.
    for (const track of streamRef.current?.getTracks() ?? []) {
      try {
        track.stop();
      } catch {}
    }
    streamRef.current = null;
  }, []);

  const refresh = useCallback(async () => {
    if (navigator.mediaDevices?.enumerateDevices == null) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const next = audioInputOptions(devices, selectedRef.current);
      // Keeping the previous array when the list has not actually changed is what makes
      // this callable from an effect: a new array every time would be a new slice, a new
      // context, and a re-render that asks again — which is a loop, not a refresh.
      setOptions((prev) => (sameOptions(prev, next) ? prev : next));

      updateOutputs(devices);
    } catch (e) {
      errorToast('Audio devices could not be read')(e);
    }
  }, [selectedRef, updateOutputs]);

  const select = useCallback(
    async (option: AudioInputOption | null) => {
      releaseInput();
      // Before anything else: a run in progress is measuring through the input being replaced,
      // and a finished one was measured through it. Neither survives the change.
      resetCalibration();
      if (option == null) {
        clearSelection();
        return;
      }
      setWarning(null);
      const generation = generationRef.current;
      setStarting(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: {exact: option.deviceId},
            // The three that would make the comparison meaningless rather than merely
            // offset. Asking is not the same as getting, which is why the settings come
            // back out below.
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            // Deliberately no channelCount: it would ask the browser for the very
            // downmix the splitter below exists to avoid.
          },
        });
        // Another pick, or an unmount, happened while the prompt was up. Give the
        // microphone back rather than leaving it running behind a stale selection.
        if (generation !== generationRef.current) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        streamRef.current = stream;

        const ctx = ctxRef.current ?? openContext();
        ctxRef.current = ctx;
        // A context created outside a gesture — or reused after the browser suspended it —
        // reports every bin as −Infinity and says nothing about why.
        if (ctx.state !== 'running') await ctx.resume();
        syncChannels(ctx);

        const source = ctx.createMediaStreamSource(stream);
        // An AnalyserNode downmixes its input to mono as though it were a pair of
        // speakers, whatever its own channel settings say — so a two-in interface with
        // the microphone on the first channel alone would read 6 dB low. Splitting and
        // taking output 0 is the only way past that. A mono input is up-mixed discretely,
        // so output 0 is the signal either way, and channels beyond the second are out of
        // scope: a reference microphone is plugged into the first one.
        const splitter = ctx.createChannelSplitter(2);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = DEVICE_FFT_SIZE;
        // Our own average is taken over power, one second at a time. Web Audio's smoothing
        // is an exponential one over magnitudes, which is neither.
        analyser.smoothingTimeConstant = 0;
        source.connect(splitter);
        splitter.connect(analyser, 0);
        nodesRef.current = [source, splitter, analyser];

        const bins = bandBins(ctx.sampleRate, analyser.fftSize);
        framesRef.current = createBandAccumulator(bins);
        meterFramesRef.current = createBandAccumulator(bins);
        spectrumRef.current = new Float32Array(
          new ArrayBuffer(
            analyser.frequencyBinCount * Float32Array.BYTES_PER_ELEMENT,
          ),
        );
        analyserRef.current = analyser;

        pairInput(option);

        setSelected(option);
        setWarning(
          describeWarnings(
            ctx.sampleRate,
            stream.getAudioTracks()[0]?.getSettings() ?? {},
          ),
        );

        // The stream can end without anything failing: the microphone was unplugged, or
        // the operating system took it away.
        const track = stream.getAudioTracks()[0];
        track?.addEventListener('ended', () => {
          if (generation !== generationRef.current) return;
          releaseInput();
          clearSelection();
          toaster.create({
            type: 'info',
            title: 'Referenzmikrofon getrennt',
            description: option.label,
          });
        });
      } catch (e) {
        releaseInput();
        clearSelection();
        reportCaptureError(e);
      } finally {
        setStarting(false);
      }
    },
    [
      releaseInput,
      clearSelection,
      pairInput,
      resetCalibration,
      syncChannels,
      setSelected,
    ],
  );

  /**
   * Ask for the names, and only when the answer is that we already have them.
   *
   * enumerateDevices() needs no permission, but until this document has captured once it
   * reports every input with a blank name — so the list cannot be built without a capture,
   * and a capture is what raises the prompt. Where the grant is already stored, priming it
   * costs a moment with the microphone open and raises nothing; where it is not, this is
   * the click the reader pressed to allow it. Either way it happens here and nowhere else,
   * so opening the page prompts for nothing.
   */
  const grant = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      for (const track of stream.getTracks()) track.stop();
      await refresh();
      return true;
    } catch (e) {
      reportCaptureError(e);
      return false;
    }
  }, [refresh]);

  /**
   * Show the panel, once there is something to show in it.
   *
   * enumerateDevices() reports every input with a blank name until this document has captured
   * once, so the names have to be earned before the list is worth rendering — and earning
   * them is what may raise the prompt. Nothing else in the feature calls getUserMedia
   * speculatively, so opening the page prompts for nothing.
   */
  const open = useCallback(async () => {
    if (!(await grant())) return;
    // A context now, rather than at the first thing that needs one. Not because anything is
    // about to play, but because the destination is the only thing that knows how many
    // channels the output has, and a channel picker that appeared only after the first press
    // of play would be offering the choice after the moment it was for. This is a click, so
    // the context is allowed to start; the page keeps one and every path below reuses it.
    try {
      const ctx = ctxRef.current ?? openContext();
      ctxRef.current = ctx;
      syncChannels(ctx);
    } catch {
      // A context this document is not allowed to have yet. The picker stays hidden until
      // something else opens one, which is the state this panel had before it asked at all.
    }
    setPanelOpen(true);
  }, [grant, syncChannels]);

  const close = useCallback(() => {
    setPanelOpen(false);
    // Which drops the run and the noise with it (see select): this panel is the only place any
    // of the three can be switched off, so leaving the room being blasted behind a closed panel
    // is a state with no control attached to it.
    void select(null);
    stopNoise();
  }, [select, stopNoise]);

  // Frames, for as long as something is selected. Reading the analyser through a ref
  // rather than a dependency keeps a re-render from restarting the interval mid-second.
  useEffect(() => {
    if (selected == null) return;
    // Local to the effect, so switching inputs starts the meter's window fresh rather than
    // finishing one that is part this microphone and part the last.
    let sinceMeter = 0;
    const id = setInterval(() => {
      const analyser = analyserRef.current;
      const frames = framesRef.current;
      // Nothing to read from a context the browser has parked — and it would answer with
      // −Infinity across the board rather than an error.
      if (!analyser || !frames || ctxRef.current?.state !== 'running') {
        // The meter says so, rather than holding the last level it saw: a bar frozen at 84 dB
        // on a parked context is the one reading it must never give.
        laeqRef.current = null;
        return;
      }
      const spectrum = spectrumRef.current;
      if (!spectrum) return;
      analyser.getFloatFrequencyData(spectrum);
      frames.accumulate(spectrum);
      const meter = meterFramesRef.current;
      meter?.accumulate(spectrum);
      if (++sinceMeter >= METER_FRAMES) {
        sinceMeter = 0;
        const mean = meter?.drain();
        // Through the same bandDb the spectrum goes through, so the meter cannot disagree
        // with the chart or the run about what a level is: same sensitivity, same file.
        laeqRef.current =
          mean == null ? null : aWeightedDb(bandDb(mean, scaleRef.current));
      }
    }, FRAME_MS);
    return () => clearInterval(id);
  }, [selected]);

  // Safari parks the context on a phone call or a screen lock, in a state that is not in
  // the specification's list, and says nothing further. Without this the line simply
  // stops moving — and the noise simply stops, which is why playing counts here as much as
  // capturing does.
  useEffect(() => {
    const ctx = ctxRef.current;
    if (ctx == null || (selected == null && !noisePlaying)) return;
    const onChange = () => {
      if (ctx.state !== 'running') {
        void ctx.resume().catch(() => {});
      }
    };
    ctx.addEventListener('statechange', onChange);
    return () => ctx.removeEventListener('statechange', onChange);
  }, [selected, noisePlaying]);

  // A microphone appearing or going away changes the list, and may take the selected one
  // with it — the ended listener above catches the stream dying, this catches the entry
  // disappearing.
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (media?.addEventListener == null) return;
    const onChange = () => void refresh();
    media.addEventListener('devicechange', onChange);
    return () => media.removeEventListener('devicechange', onChange);
  }, [refresh]);

  // Navigating away. Closing the context is also what stops any noise still playing — a
  // stopNoise() here would only be setting state on a hook that is going away.
  useEffect(
    () => () => {
      releaseInput();
      const ctx = ctxRef.current;
      ctxRef.current = null;
      if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
    },
    [releaseInput],
  );

  const drain = useCallback((): (number | null)[] | null => {
    const mean = framesRef.current?.drain();
    return mean == null ? null : bandDb(mean, scaleRef.current);
  }, []);

  const inputLaeq = useCallback(() => laeqRef.current, [laeqRef]);

  const slice: MicCaptureSlice = useMemo(
    () => ({
      supported,
      options,
      starting,
      warning,
      select,
      refresh,
      panelOpen,
      open,
      close,
      drain,
      inputLaeq,
    }),
    [
      supported,
      options,
      starting,
      warning,
      select,
      refresh,
      panelOpen,
      open,
      close,
      drain,
      inputLaeq,
    ],
  );

  return slice;
}

const describeWarnings = (
  sampleRate: number,
  settings: MediaTrackSettings,
): string | null => {
  const notes = settingsWarnings(settings);
  if (sampleRate !== DEVICE_SAMPLE_RATE) {
    notes.push(
      `Recording at ${(sampleRate / 1000).toLocaleString('de-DE')} kHz instead of ${
        DEVICE_SAMPLE_RATE / 1000
      } kHz — the low bands do not sit on the same frequencies as on the device`,
    );
  }
  return notes.length === 0 ? null : notes.join(' · ');
};

// Every way a capture can fail that the reader can do something about, named. Anything
// else keeps the section's ordinary error toast.
function reportCaptureError(e: unknown): void {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    toaster.create({
      type: 'error',
      title: 'Microphone access denied',
      description: 'Allow it in the browser settings for this page and reload.',
    });
    return;
  }
  if (name === 'NotFoundError') {
    toaster.create({type: 'error', title: 'No microphone found'});
    return;
  }
  if (name === 'OverconstrainedError' || name === 'NotReadableError') {
    toaster.create({
      type: 'error',
      title: 'Microphone unavailable',
      description: errorMessage(e),
    });
    return;
  }
  errorToast('Microphone could not be opened')(e);
}
