import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {errorToast} from '../toast';
import {
  audioOutputOptions,
  DEVICE_SAMPLE_RATE,
  isOutputSelectable,
  sameOptions,
  type AudioOutputOption,
} from './referenceMic';
import {useLatest} from './chartUtils';
import {PINK_NOISE_SECONDS, pinkNoiseLoop} from './pinkNoise';
import type {ReferenceMicSlice} from './useReferenceMic';

// The pink noise and where it comes out: the output device, its channels, and the buffer
// source playing the loop. Part of useReferenceMic, which shares the page's one AudioContext
// (`ctxRef`) between this and the microphone capture.

/**
 * `AudioContext.setSinkId`, which TypeScript's DOM library does not have yet — 6.0's
 * lib.dom.d.ts carries the HTMLMediaElement one only. Narrowed to the one call this file
 * makes rather than declared globally, so nothing else can start assuming it is there.
 */
type RoutableContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

export type AudioOutputSlice = Pick<
  ReferenceMicSlice,
  | 'noisePlaying'
  | 'outputs'
  | 'output'
  | 'outputSelectable'
  | 'selectOutput'
  | 'outputChannels'
  | 'channel'
  | 'selectChannel'
>;

export function useAudioOutput(ctxRef: RefObject<AudioContext | null>) {
  // Where the noise goes. Both filled by the same refresh() as the inputs, off the same
  // enumerateDevices call — a device list is a device list (see updateOutputs).
  const [outputs, setOutputs] = useState<AudioOutputOption[]>([]);
  const [output, setOutput] = useState<string | null>(null);
  const [outputSelectable, setOutputSelectable] = useState(false);
  // How many channels that output has, and which one is being driven. Read off the
  // destination rather than assumed (see syncChannels); null is all of them.
  const [outputChannels, setOutputChannels] = useState(0);
  const [channel, setChannel] = useState<number | null>(null);

  // In an effect and not in render: it reads a prototype the server has never heard of, and
  // the first client paint has to match what the server sent.
  useEffect(() => setOutputSelectable(isOutputSelectable()), []);

  // Read when a context is opened or noise is started, both of which happen well after the
  // render that chose the output.
  const outputRef = useLatest(output);
  const channelRef = useLatest(channel);

  // The loop, and the node playing it. The buffer is kept once made — eight seconds of
  // Float32 is a megabyte and a half and a few milliseconds of filtering, and pressing play
  // twice should not pay for either twice — while the node cannot be: a source node that has
  // been stopped is spent, and start() may only be called on it once.
  const noiseBufferRef = useRef<AudioBuffer | null>(null);
  const noiseNodeRef = useRef<AudioBufferSourceNode | null>(null);
  // The merger standing between the source and the destination when one channel has been
  // named, and nothing when all of them are being driven (see routeNoise). Held for the same
  // reason the source node is: a node with no reference left to it has been collected, and
  // then gone silent, in more than one browser.
  const noiseRouteRef = useRef<ChannelMergerNode | null>(null);
  const [noisePlaying, setNoisePlaying] = useState(false);

  const stopNoise = useCallback(() => {
    const node = noiseNodeRef.current;
    noiseNodeRef.current = null;
    const merger = noiseRouteRef.current;
    noiseRouteRef.current = null;
    if (merger != null) {
      try {
        merger.disconnect();
      } catch {}
    }
    if (node != null) {
      try {
        node.stop();
      } catch {}
      // Disconnected as well as stopped, because the node is the graph's reference to a
      // megabyte-and-a-half buffer, and a stopped node still attached to the destination
      // keeps the whole of it reachable.
      try {
        node.disconnect();
      } catch {}
    }
    setNoisePlaying(false);
  }, []);

  /**
   * Point a context's output at the chosen device, or back at the system's.
   *
   * The empty string is the specification's "whatever the system is using", and the only way
   * back to it once a device has been named — so `null` becomes `''` rather than becoming a
   * call that is skipped.
   *
   * Applied to the context and not to a node, because that is where the routing lives: one
   * sink for everything the page plays, which is the whole of what this feature plays.
   */
  const applySink = useCallback(
    async (ctx: AudioContext, deviceId: string | null) => {
      const setSinkId = (ctx as RoutableContext).setSinkId;
      if (setSinkId == null) return;
      await setSinkId.call(ctx, deviceId ?? '');
    },
    [],
  );

  /**
   * How many channels the sink currently in force has, asked rather than assumed.
   *
   * Called wherever a context is opened or its sink is changed, because both change the
   * answer: `maxChannelCount` is a property of the device the context is pointed at, and
   * setSinkId re-points it. Two is the common answer and never the guaranteed one — HDMI
   * says six or eight, and an interface says whatever it has.
   *
   * A pick past the end of the new device is dropped rather than clamped. Clamping would
   * silently move the signal to a socket nobody chose, which on the one control whose whole
   * job is "which socket" is the one thing it must not do; all of them is the honest answer
   * and the one the panel started from.
   */
  const syncChannels = useCallback((ctx: AudioContext) => {
    const max = ctx.destination.maxChannelCount;
    setOutputChannels(max);
    setChannel((prev) => (prev != null && prev >= max ? null : prev));
  }, []);

  /**
   * Put the playing noise on the chosen channel, or on all of them.
   *
   * All of them is a straight connection to the destination and a channel count of two, which
   * is the graph this had before there was anything to choose: one mono buffer up-mixed the
   * way `speakers` up-mixes mono, i.e. the same signal out of the pair.
   *
   * One of them cannot be done by up-mixing at all — the destination has to be widened to the
   * device's full width, and the source hung off the matching input of a merger whose other
   * inputs are unconnected and therefore silent. `discrete` because at that point the counts
   * match either way and the name should say that nothing is being folded.
   *
   * Rebuilt rather than adjusted, and cheap enough to be: everything here is graph wiring
   * around a buffer that is not touched, so switching channels mid-play does not restart the
   * loop or re-run the filter.
   */
  const routeNoise = useCallback(
    (ctx: AudioContext, node: AudioNode, pick: number | null) => {
      const dest = ctx.destination;
      const max = dest.maxChannelCount;
      node.disconnect();
      const previous = noiseRouteRef.current;
      noiseRouteRef.current = null;
      if (previous != null) {
        try {
          previous.disconnect();
        } catch {}
      }
      // Past the end is treated as all of them rather than as an error: a device can shrink
      // under a pick between the render that made it and the play that acts on it.
      if (pick == null || pick >= max) {
        dest.channelCount = Math.min(2, max);
        dest.channelInterpretation = 'speakers';
        node.connect(dest);
        return;
      }
      dest.channelCount = max;
      dest.channelInterpretation = 'discrete';
      const merger = ctx.createChannelMerger(max);
      merger.connect(dest);
      node.connect(merger, 0, pick);
      noiseRouteRef.current = merger;
    },
    [],
  );

  const selectOutput = useCallback(
    async (deviceId: string | null) => {
      setOutput(deviceId);
      const ctx = ctxRef.current;
      // No context yet means nothing is playing and nothing has to move; the choice is read
      // back out of outputRef when one is opened.
      if (ctx == null) return;
      try {
        // Live, so a switch while the noise is playing moves the noise rather than waiting for
        // it to be stopped and started again.
        await applySink(ctx, deviceId);
      } catch (e) {
        errorToast('Output could not be switched')(e);
      }
      // After the sink and not before: the new device is the one whose width is being asked
      // about, and the answer only changes once it is in force. Outside the try, because a
      // sink that refused to move leaves the old device in place and its width still current.
      syncChannels(ctx);
    },
    [applySink, syncChannels],
  );

  // Live, like selectOutput above, and for the same reason — the point of this control is
  // hearing which socket is which, which means hearing the change.
  const selectChannel = useCallback(
    (pick: number | null) => {
      setChannel(pick);
      const ctx = ctxRef.current;
      const node = noiseNodeRef.current;
      // Nothing playing is nothing to move; the pick is read back out of channelRef when the
      // noise is next started.
      if (ctx == null || node == null) return;
      try {
        routeNoise(ctx, node, pick);
      } catch (e) {
        errorToast('Channel could not be switched')(e);
      }
    },
    [routeNoise],
  );

  // Whether it is now playing, rather than nothing: the caller is a calibration run, and a run
  // that began without its signal would spend thirty seconds measuring a quiet room.
  const startNoise = useCallback(async (): Promise<boolean> => {
    if (noiseNodeRef.current != null) return true;
    try {
      const ctx = ctxRef.current ?? openContext();
      ctxRef.current = ctx;
      // A click is the one moment a browser will let a context start, which is the whole
      // reason this is async — see the same line in select().
      if (ctx.state !== 'running') await ctx.resume();

      // The chosen output, in case this context was opened before there was one — or was
      // opened by select(), which has no reason to care where sound comes out. Its own
      // try/catch: a device that cannot be routed to is worth saying, and still a better
      // outcome played on the system's output than not played at all.
      try {
        await applySink(ctx, outputRef.current);
      } catch (e) {
        errorToast('Output could not be selected')(e);
      }
      // With the sink settled, how wide it is — which routeNoise below is about to act on.
      syncChannels(ctx);

      // At the context's own rate, so the browser has no resampling to do on the way out —
      // and rebuilt if that rate has somehow changed under us, since a buffer's rate is
      // fixed at creation.
      let buffer = noiseBufferRef.current;
      if (buffer == null || buffer.sampleRate !== ctx.sampleRate) {
        const length = Math.round(ctx.sampleRate * PINK_NOISE_SECONDS);
        buffer = ctx.createBuffer(1, length, ctx.sampleRate);
        buffer.copyToChannel(pinkNoiseLoop(length), 0);
        noiseBufferRef.current = buffer;
      }

      const node = ctx.createBufferSource();
      node.buffer = buffer;
      // Seamlessly, which is what the crossfade in pinkNoiseLoop is for: this restarts the
      // buffer every eight seconds for as long as it plays.
      node.loop = true;
      // At the destination with no gain node anywhere in between, whichever way routeNoise
      // wires it. "Maximum" here means nothing attenuating it — the samples are already
      // normalised to full scale — and the one volume left is the system's, which no browser
      // can read or set.
      routeNoise(ctx, node, channelRef.current);
      node.start();
      noiseNodeRef.current = node;
      setNoisePlaying(true);
      return true;
    } catch (e) {
      stopNoise();
      errorToast('Pink noise could not be played')(e);
      return false;
    }
  }, [stopNoise, applySink, routeNoise, channelRef, syncChannels, outputRef]);

  /**
   * Take the outputs out of a fresh device list (see useMicCapture's refresh, which reads
   * inputs and outputs off one enumerateDevices call).
   */
  const updateOutputs = useCallback(
    (devices: MediaDeviceInfo[]) => {
      const nextOutputs = audioOutputOptions(devices);
      setOutputs((prev) =>
        sameOptions(prev, nextOutputs) ? prev : nextOutputs,
      );
      // An output that has gone away — a disconnected interface, a closed lid — drops the
      // choice back to the system's. Unlike a missing *input*, which is kept in the list so
      // the picker still shows what it is set to, this one cannot be kept: the sink is the
      // browser's now, so a picker still naming the old device would be describing something
      // that stopped being true.
      const chosen = outputRef.current;
      if (chosen != null && !nextOutputs.some((o) => o.deviceId === chosen)) {
        setOutput(null);
      }
    },
    [outputRef],
  );

  // Whether a source node is live right now, read at call time rather than off state — the
  // same check startNoise makes, for toggleNoise to make before it.
  const isNoisePlaying = useCallback(() => noiseNodeRef.current != null, []);

  const slice: AudioOutputSlice = useMemo(
    () => ({
      noisePlaying,
      outputs,
      output,
      outputSelectable,
      selectOutput,
      outputChannels,
      channel,
      selectChannel,
    }),
    [
      noisePlaying,
      outputs,
      output,
      outputSelectable,
      selectOutput,
      outputChannels,
      channel,
      selectChannel,
    ],
  );

  return {
    slice,
    startNoise,
    stopNoise,
    isNoisePlaying,
    syncChannels,
    updateOutputs,
  };
}

/**
 * A context at the monitor's own sample rate if the browser will give us one.
 *
 * Worth asking for, because matching the rate matches the FFT bin grid, and the bin grid
 * is what decides which bands are the same measurement as the device's (see bandBins).
 * Not worth relying on: what a browser does with a stream recorded at another rate is
 * still undefined in the specification, Firefox refused outright until recently, and iOS
 * follows its hardware whatever it was asked. So the rate that comes back is the one the
 * bands are computed from, and a mismatch is something the panel says out loud.
 */
export function openContext(): AudioContext {
  try {
    return new AudioContext({sampleRate: DEVICE_SAMPLE_RATE});
  } catch {
    return new AudioContext();
  }
}
