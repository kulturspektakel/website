import {useCallback, useMemo, useRef, useState, type RefObject} from 'react';
import {toaster} from '../chakra-snippets/toaster';
import {type AudioInputOption} from './referenceMic';
import {
  CALIBRATION_SAMPLES,
  createCalibrationRun,
  type BandReading,
  type CalibrationResult,
  type CalibrationRun,
} from './bandCalibration';
import type {CalibrationPhase, CalibrationSlice} from './useReferenceMic';

// Measuring the monitor against the microphone — the run, its phase, and the once-a-second
// feed that drives it. Part of useReferenceMic: the noise it plays comes from useAudioOutput,
// and `selectedRef`/`laeqRef` are the capture's, passed in rather than duplicated.
export function useCalibrationRun({
  startNoise,
  stopNoise,
  isNoisePlaying,
  selectedRef,
  laeqRef,
}: {
  startNoise: () => Promise<boolean>;
  stopNoise: () => void;
  isNoisePlaying: () => boolean;
  selectedRef: RefObject<AudioInputOption | null>;
  laeqRef: RefObject<number | null>;
}) {
  // The run itself lives in a ref rather than in state: it is fed once a second from a callback
  // that must not be rebuilt (see observeSecond), and nothing renders it — what renders is the
  // three numbers below.
  const runRef = useRef<CalibrationRun | null>(null);
  // The monitor's timestamp on the last second that was counted, so a tick landing between two
  // of its records does not count the previous one twice. Both clocks are ~1 Hz and neither is
  // ours, so this happens most runs.
  const countedAtRef = useRef<number | null>(null);
  const [calPhase, setCalPhase] = useState<CalibrationPhase>('idle');
  const [calSeconds, setCalSeconds] = useState(0);
  const [calReady, setCalReady] = useState(false);
  const [calResult, setCalResult] = useState<CalibrationResult | null>(null);
  // Read by observeSecond, which is called from a chart effect and so must not have the phase as
  // a dependency — a new identity every phase change would tear that effect down mid-run.
  const calPhaseRef = useRef<CalibrationPhase>('idle');
  const setPhase = useCallback((next: CalibrationPhase) => {
    calPhaseRef.current = next;
    setCalPhase(next);
  }, []);

  // Everything a run leaves behind, in one place — the accumulator, the counter, and the noise
  // it was playing. `reason` is what to say about it: absent when the reader stopped it (they
  // know), a sentence when it stopped itself.
  const endRun = useCallback(
    (reason?: string) => {
      runRef.current = null;
      countedAtRef.current = null;
      setCalSeconds(0);
      setPhase('idle');
      stopNoise();
      if (reason != null) {
        toaster.create({
          type: 'info',
          title: 'Calibration stopped',
          description: reason,
        });
      }
    },
    [setPhase, stopNoise],
  );

  const cancelCalibration = useCallback(() => {
    if (calPhaseRef.current !== 'running') return;
    endRun();
  }, [endRun]);

  // A finished reading as well as a run in progress: a difference measured through one
  // microphone says nothing about another, and the panel labels it with neither. Called when the
  // input changes, which includes the panel closing.
  const resetCalibration = useCallback(() => {
    if (calPhaseRef.current === 'running') endRun();
    setCalResult(null);
    setPhase('idle');
    // The meter as well as the finding: this runs when the input changes, and a level left
    // standing would be attributed to whichever microphone is picked next.
    laeqRef.current = null;
  }, [endRun, setPhase]);

  const startCalibration = useCallback(async () => {
    if (calPhaseRef.current === 'running') return;
    // The noise first, and only then the run: everything a run measures is the room with this
    // signal in it, and a run whose signal failed to start would be thirty seconds of finding
    // that out. Its first seconds are discarded anyway (SETTLE_SAMPLES), which is what covers
    // the moment between this resolving and the noise actually being audible.
    if (!(await startNoise())) return;
    setCalResult(null);
    setCalSeconds(0);
    countedAtRef.current = null;
    runRef.current = createCalibrationRun();
    setPhase('running');
  }, [startNoise, setPhase]);

  const observeSecond = useCallback(
    (
      device: BandReading | null,
      reference: BandReading | null,
      deviceLastSeen: number | null,
      // The monitor's published LAeq for this second, which a run records beside the bands
      // (see CalibrationResult.laeq). Null where the record is stale, on the same terms as
      // `device` — a level from a record that has stopped arriving is not this second's.
      deviceLaeq: number | null,
    ) => {
      // Asked every second whether or not anything is running, because this is also the answer
      // to "could a run be started" — and React bails out of a setState that changes nothing, so
      // the steady state costs no renders.
      setCalReady(
        selectedRef.current != null && device != null && reference != null,
      );

      const run = runRef.current;
      if (run == null || calPhaseRef.current !== 'running') return;

      // Not receiving is the end of the run, not a gap in it. A calibration is a claim about
      // thirty *consecutive* seconds of one signal in one room; stitching it around a silence
      // would be a different measurement wearing the same label.
      if (reference == null) {
        endRun('The reference microphone stopped delivering.');
        return;
      }
      if (device == null) {
        endRun('The monitor stopped reporting.');
        return;
      }
      // The monitor's records and this clock are independent, so some ticks fall between two of
      // them. Skipped rather than counted — the level would be the previous record's, weighed
      // twice — and skipped rather than cancelled, since the monitor is plainly still there.
      if (deviceLastSeen != null && deviceLastSeen === countedAtRef.current) {
        return;
      }
      countedAtRef.current = deviceLastSeen;

      run.add(device, reference, deviceLaeq);
      setCalSeconds(run.seconds());
      if (run.samples() >= CALIBRATION_SAMPLES) {
        setCalResult(run.result());
        runRef.current = null;
        countedAtRef.current = null;
        setPhase('done');
        // The signal has done its job. Left playing, it would be a full-scale noise nobody
        // asked for any more, with the reader's attention on a chart.
        stopNoise();
      }
    },
    [endRun, setPhase, stopNoise],
  );

  const toggleNoise = useCallback(async () => {
    // A run owns the noise for as long as it lasts — stopping it here would leave thirty seconds
    // of average being taken of a quiet room, and starting it changes nothing.
    if (calPhaseRef.current === 'running') return;
    if (isNoisePlaying()) {
      stopNoise();
      return;
    }
    await startNoise();
  }, [startNoise, stopNoise, isNoisePlaying]);

  const calibration: CalibrationSlice = useMemo(
    () => ({
      phase: calPhase,
      seconds: calSeconds,
      ready: calReady,
      result: calResult,
      start: startCalibration,
      cancel: cancelCalibration,
      clear: resetCalibration,
    }),
    [
      calPhase,
      calSeconds,
      calReady,
      calResult,
      startCalibration,
      cancelCalibration,
      resetCalibration,
    ],
  );

  return {calibration, observeSecond, resetCalibration, toggleNoise};
}
