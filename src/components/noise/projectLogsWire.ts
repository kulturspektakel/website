import {
  decodeDb,
  logMinuteIndex,
  type DeviceLog,
  type LevelColumn,
  type ProjectLogs,
} from './noise';

// The shape ProjectLogs travels in from the server to the browser.
//
// The page reads ProjectLogs: one dense column of decoded dB values per device and
// level, `null` where there is no reading, each column as long as the whole project.
// Sent as is, that is far too big. TanStack Start serialises server-fn results with
// seroval, which wraps every number and every null in its own node
// (`{"t":0,"s":61.5}`), about 13–15 bytes per value. Fifteen monitors over a
// fortnight come to ~41 MB, beyond Start's 32 MiB cap on a server-fn result (and
// far beyond Vercel's 4.5 MB function response limit).
//
// So the server sends what it stored instead:
//   - only the stretch each device has rows for (`from` plus the column length),
//     not the whole project window. A monitor that was out for an afternoon costs
//     an afternoon;
//   - the raw one-byte level codes (see decodeDb) rather than decoded floats, with
//     NO_READING in place of null;
//   - as a Uint8Array, which seroval sends as a single base64 string, so about
//     1.33 bytes per value before gzip.
// The same 15 × 14 days come to ~2 MB (1.1 MB gzipped, down from 1.7 MB).
//
// useProjectLogs calls decodeProjectLogs once when the query resolves, so the query
// cache holds plain ProjectLogs and nothing else needs to know this format exists.

export type WireDeviceLog = {
  // Index on the project's minute grid of the first element of every column.
  from: number;
  // Same length for every column present. A column with no reading at all is left
  // out, like in ProjectLogs.
  columns: Partial<Record<LevelColumn, Uint8Array>>;
};

export type ProjectLogsWire = Omit<ProjectLogs, 'devices'> & {
  devices: Record<string, WireDeviceLog>;
};

// Marks a minute without a reading. Level codes share the one-byte encoding of the
// bands field (0–255 → 20–147.5 dB), so reserving the top code costs only that
// code: a stored 255 is sent as 254, i.e. 147.5 dB reads as 147 dB, a level no
// monitor's microphone reaches. A Uint16Array would avoid even that, but Start's
// serialisable types only include Uint8Array.
export const NO_READING = 0xff;

/**
 * Server side: turn the stored rows of a project into the wire format.
 *
 * `columns` pairs each level column the page can show with the row field holding
 * its stored code. Every column is sent, so switching weighting or window on the
 * page never needs another request. Rows outside the grid are skipped (the page
 * cannot show them), and a null field (a 5m/30m window the device's rolling buffer
 * had not filled yet) stays NO_READING rather than becoming a zero.
 */
export function encodeProjectLogs<F extends string>(
  grid: Omit<ProjectLogs, 'devices'>,
  rows: readonly ({deviceId: string; measuredAt: Date} & Record<
    F,
    number | null
  >)[],
  columns: ReadonlyArray<readonly [LevelColumn, F]>,
): ProjectLogsWire {
  const placed = rows.flatMap((row) => {
    const at = logMinuteIndex(grid, row.measuredAt.getTime());
    return at >= 0 && at < grid.minutes ? [{row, at}] : [];
  });

  // First pass: each device's first and last minute, so every column can be
  // allocated at exactly the length it needs.
  const extents = new Map<string, {first: number; last: number}>();
  for (const {row, at} of placed) {
    const extent = extents.get(row.deviceId);
    if (extent) {
      extent.first = Math.min(extent.first, at);
      extent.last = Math.max(extent.last, at);
    } else {
      extents.set(row.deviceId, {first: at, last: at});
    }
  }

  const devices: Record<string, Required<WireDeviceLog>> = {};
  for (const [deviceId, {first, last}] of extents) {
    devices[deviceId] = {
      from: first,
      columns: Object.fromEntries(
        columns.map(([column]) => [
          column,
          new Uint8Array(last - first + 1).fill(NO_READING),
        ]),
      ),
    };
  }

  // Second pass: fill in the codes.
  for (const {row, at} of placed) {
    const device = devices[row.deviceId]!;
    for (const [column, field] of columns) {
      const code = row[field];
      if (code != null) {
        device.columns[column]![at - device.from] = Math.min(
          code,
          NO_READING - 1,
        );
      }
    }
  }

  // Drop the columns that never got a reading: the 30m windows of a short
  // deployment, and anything recorded before those columns existed.
  for (const device of Object.values(devices)) {
    for (const [column, codes] of Object.entries(device.columns)) {
      if (codes.every((code) => code === NO_READING)) {
        delete device.columns[column as LevelColumn];
      }
    }
  }

  return {
    start: grid.start,
    stepMs: grid.stepMs,
    minutes: grid.minutes,
    devices,
  };
}

/**
 * Client side: expand the wire format back into ProjectLogs, with every column
 * `minutes` long and decoded to dB.
 */
export function decodeProjectLogs(wire: ProjectLogsWire): ProjectLogs {
  const devices: Record<string, DeviceLog> = {};
  for (const [deviceId, {from, columns}] of Object.entries(wire.devices)) {
    const log: DeviceLog = {};
    for (const [column, codes] of Object.entries(columns) as [
      LevelColumn,
      Uint8Array,
    ][]) {
      const values = new Array<number | null>(wire.minutes).fill(null);
      codes.forEach((code, i) => {
        if (code !== NO_READING) values[from + i] = decodeDb(code);
      });
      log[column] = values;
    }
    devices[deviceId] = log;
  }
  return {
    start: wire.start,
    stepMs: wire.stepMs,
    minutes: wire.minutes,
    devices,
  };
}
