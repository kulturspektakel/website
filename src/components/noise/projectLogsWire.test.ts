import {describe, expect, it} from 'vitest';
import {fromCrossJSON, toCrossJSONAsync} from 'seroval';
import {
  decodeProjectLogs,
  encodeProjectLogs,
  NO_READING,
  type ProjectLogsWire,
} from './projectLogsWire';
import {decodeDb, type ProjectLogs} from './noise';
import {MINUTE_MS} from './timeframe';

const START = Date.parse('2026-07-25T20:00:00Z');
const GRID = {start: START, stepMs: MINUTE_MS, minutes: 6};
const COLUMNS = [
  ['laeq_1m', 'laeq'],
  ['laeq_5m', 'laeq5m'],
  ['laeq_30m', 'laeq30m'],
] as const;

const row = (
  deviceId: string,
  minute: number,
  laeq: number,
  laeq5m: number | null = null,
) => ({
  deviceId,
  // Mid-minute, so the test also covers flooring onto the grid.
  measuredAt: new Date(START + minute * MINUTE_MS + 30_000),
  laeq,
  laeq5m,
  laeq30m: null,
});

const decoded = (codes: (number | null)[]) =>
  codes.map((code) => (code == null ? null : decodeDb(code)));

describe('projectLogs wire format', () => {
  it('sends only each device’s own stretch and decodes to dense ProjectLogs', () => {
    const wire = encodeProjectLogs(
      GRID,
      [
        // Deployed late, with a gap at minute 3 and the 5m window not yet filled
        // at minute 2.
        row('mic-1', 2, 80),
        row('mic-1', 4, 90, 85),
        row('mic-1', 5, 255, 95),
        // Outside the grid on both sides: skipped.
        row('mic-1', -1, 10, 10),
        row('mic-1', 6, 10, 10),
        row('mic-2', 0, 0),
      ],
      COLUMNS,
    );

    expect(wire.devices['mic-1']).toEqual({
      from: 2,
      columns: {
        // The top code is reserved for "no reading", so 255 travels as 254.
        laeq_1m: Uint8Array.of(80, NO_READING, 90, 254),
        laeq_5m: Uint8Array.of(NO_READING, NO_READING, 85, 95),
        // laeq_30m never had a reading, so it is not sent.
      },
    });

    const expected: ProjectLogs = {
      ...GRID,
      devices: {
        'mic-1': {
          laeq_1m: decoded([null, null, 80, null, 90, 254]),
          laeq_5m: decoded([null, null, null, null, 85, 95]),
        },
        'mic-2': {laeq_1m: decoded([0, null, null, null, null, null])},
      },
    };
    expect(decodeProjectLogs(wire)).toEqual(expected);
  });

  it('survives seroval, which Start uses to send server-fn results', async () => {
    const wire = encodeProjectLogs(GRID, [row('mic-1', 1, 120, 100)], COLUMNS);

    const json = JSON.stringify(
      await toCrossJSONAsync(wire, {refs: new Map()}),
    );
    const received = fromCrossJSON(JSON.parse(json), {
      refs: new Map(),
    }) as ProjectLogsWire;

    expect(received.devices['mic-1']!.columns.laeq_1m).toBeInstanceOf(
      Uint8Array,
    );
    expect(decodeProjectLogs(received)).toEqual(decodeProjectLogs(wire));
  });
});
