import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {toaster} from '../chakra-snippets/toaster';
import {errorToast} from '../toast';
import {
  NOMINAL_SENSITIVITY_DB,
  refCorrectionBands,
  referenceMicFor,
  sensitivityFromSensFactor,
  type AudioInputOption,
} from './referenceMic';
import {useLatest} from './chartUtils';
import {
  CAL_STORAGE_KEY,
  emptyCalStore,
  parseUmikCal,
  readCalStore,
  rememberDevice,
  resolveCal,
  serialiseCalStore,
  storeCalFile,
  storedSerials,
  unpairDevice,
  type CalStore,
} from './referenceMicStore';
import type {ReferenceMicSlice} from './useReferenceMic';

// The calibration files stored in this browser, which one applies to the selected input, and
// the level and per-band correction that follow from it. Part of useReferenceMic.

export type CalStoreSlice = Pick<
  ReferenceMicSlice,
  | 'mic'
  | 'calSerial'
  | 'serials'
  | 'importCal'
  | 'useCal'
  | 'sensitivityDb'
  | 'calibrated'
>;

export function useCalStore({
  selected,
  selectedRef,
  resetCalibration,
}: {
  selected: AudioInputOption | null;
  selectedRef: RefObject<AudioInputOption | null>;
  resetCalibration: () => void;
}) {
  // Calibration files live in this browser, not in the repo: a response curve belongs to one
  // physical capsule. Empty until the effect below reads storage, because this hook renders
  // on the server too.
  const [cals, setCals] = useState<CalStore>(emptyCalStore);
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    try {
      setCals(readCalStore(localStorage.getItem(CAL_STORAGE_KEY)));
    } catch {
      // Private-mode Safari throws on localStorage. A panel with no remembered files is a
      // working panel; one that threw on mount is not.
    }
  }, []);

  const mic = useMemo(
    () => referenceMicFor(selected?.label) ?? null,
    [selected],
  );
  // Everything the calibration file contributes, from one parse: its header sets the level
  // and its curve the per-band correction. Keyed on the file's text rather than on the store,
  // so remembering a pairing — which touches only `devices` — does not re-read 615 lines. The
  // curve itself is not kept: it is 615 pairs, the 31 corrections are what anything downstream
  // wants, and this way it can be collected as soon as it has been interpolated.
  // Read out of the store rather than held beside it. Every path that changes which file
  // applies — picking an input, dropping a file, choosing one by hand — records the pairing
  // in `devices`, and resolveCal is what reads it back; a second copy in state would be four
  // writers keeping a cache honest about something it is a copy of.
  //
  // Only for a microphone we recognise. A file is one capsule's response, and the only
  // capsules we can tell apart by name are the ones in REFERENCE_MICS — anything else has
  // no way of saying which file is its own, so a pairing left over from before (or guessed
  // by resolveCal) would bend its curve by somebody else's, with no control on screen to say
  // so.
  const calSerial =
    selected == null || mic == null
      ? null
      : resolveCal(cals, selected.deviceId);
  const calText = calSerial == null ? null : (cals.files[calSerial] ?? null);
  const calibration = useMemo(() => {
    const parsed = calText == null ? null : parseUmikCal(calText);
    return {
      sensFactorDb: parsed?.sensFactorDb ?? null,
      // Always a full set, zeroes and all, so bandDb needs no per-index fallback.
      correction: refCorrectionBands(parsed?.cal ?? []),
    };
  }, [calText]);
  const {correction} = calibration;

  // The sensitivity the file implies, which is the whole point of knowing a model's Sens
  // Factor convention: with a recognised microphone and its own file, the level calibrates
  // itself and there is nothing to ask. Null when either half is missing, and the nominal
  // then stands in — only so the curve lands somewhere visible, never as a claim.
  const derivedSensitivityDb =
    mic == null || calibration.sensFactorDb == null
      ? null
      : sensitivityFromSensFactor(calibration.sensFactorDb, mic.calReferenceDb);
  const sensitivityDb = derivedSensitivityDb ?? NOMINAL_SENSITIVITY_DB;
  // Read by the drain below, which runs on the chart's clock rather than in a render, so a
  // newly dropped calibration takes effect from the next tick on.
  const scaleRef = useLatest({sensitivityDb, correction});

  // Not merely an identity optimisation, which is why this one is written by hand: select()
  // reads it *after* an await, and persistCals writes it synchronously below, so two imports
  // landing in one tick do not lose the first.
  const calsRef = useRef(cals);
  calsRef.current = cals;

  // State and storage together, because a stored file that is not in state has not been
  // taken and one in state that is not stored will not survive the panel closing.
  const persistCals = useCallback((next: CalStore) => {
    setCals(next);
    calsRef.current = next;
    try {
      localStorage.setItem(CAL_STORAGE_KEY, serialiseCalStore(next));
    } catch (e) {
      // Out of quota, or a browser that refuses storage. The file still applies for this
      // session, so this is a warning about the future rather than a failure now.
      errorToast('Calibration could not be saved')(e);
    }
  }, []);

  /**
   * Record which stored calibration a newly opened input gets.
   *
   * Takes the option rather than reading `selected`, because it runs before the selection
   * is set (see useMicCapture's select).
   */
  const pairInput = useCallback(
    (option: AudioInputOption) => {
      // Which stored calibration this input gets, written down so that the next connect
      // needs no answer — the serial cannot be read off the microphone (see
      // CalStore.devices), so being asked once is the price of ever being asked once.
      // Writing it is also what *selects* it: calSerial reads back out of the store.
      // Not for an input we do not recognise, which never gets a file (see calSerial).
      const resolved =
        referenceMicFor(option.label) == null
          ? null
          : resolveCal(calsRef.current, option.deviceId);
      // Only when it is news. The common case is a pairing written last time, and rewriting
      // it would serialise every stored file to localStorage and hand the page a new store
      // — which re-parses the calibration and re-renders everything below — to say what it
      // already said.
      if (
        resolved != null &&
        calsRef.current.devices[option.deviceId] !== resolved
      ) {
        persistCals(rememberDevice(calsRef.current, option.deviceId, resolved));
      }
    },
    [persistCals],
  );

  /**
   * Take a dropped calibration file, and use it for whatever is selected.
   *
   * Filed under the serial in its own header, which is the only place that serial exists —
   * so this is also the moment the current input gets paired with it.
   */
  const importCal = useCallback(
    (text: string) => {
      const result = storeCalFile(calsRef.current, text);
      if (!result.ok) {
        toaster.create({
          type: 'error',
          title: 'Not a calibration file',
          description: result.reason,
        });
        return;
      }
      // Paired as well as stored, which is what puts it in use — see calSerial. The panel
      // only offers this once an input is picked, so there is always something to pair with.
      const deviceId = selectedRef.current?.deviceId;
      persistCals(
        deviceId == null
          ? result.store
          : rememberDevice(result.store, deviceId, result.serial),
      );
      toaster.create({
        type: 'success',
        title: `Calibration ${result.serial}`,
        description: `${result.points} measurement points taken`,
      });
      // Which file applies decides what the microphone's levels *are* (see sensitivityDb and
      // the per-band correction), so a run in progress would end up averaging seconds read on
      // two different scales, and a finished one was read on the old. Neither is salvageable,
      // and both look exactly like a working measurement.
      resetCalibration();
    },
    [persistCals, resetCalibration],
  );

  // Picking one by hand, for the case resolveCal will not guess: several files stored and an
  // input it has not seen. Null is a choice too, and recorded as one — recording it in the
  // store is the whole of the change, since that is where calSerial reads from.
  const useCal = useCallback(
    (serial: string | null) => {
      const deviceId = selectedRef.current?.deviceId;
      // Nothing to pair it with, and so nowhere to put the answer. The panel does not render
      // the control at all without an input, so this is a guard and not a path.
      if (deviceId == null) return;
      persistCals(
        serial == null
          ? unpairDevice(calsRef.current, deviceId)
          : rememberDevice(calsRef.current, deviceId, serial),
      );
      // As in importCal: this changes what the microphone's dB values mean, and so what any
      // measurement through it is worth.
      resetCalibration();
    },
    [persistCals, resetCalibration],
  );

  const serials = useMemo(() => storedSerials(cals), [cals]);
  const calibrated = derivedSensitivityDb != null;
  const slice: CalStoreSlice = useMemo(
    () => ({
      mic,
      calSerial,
      serials,
      importCal,
      useCal,
      sensitivityDb,
      calibrated,
    }),
    [mic, calSerial, serials, importCal, useCal, sensitivityDb, calibrated],
  );

  return {slice, scaleRef, pairInput};
}
