import {Heading, HStack, IconButton} from '@chakra-ui/react';
import {LuEllipsis} from 'react-icons/lu';
import {
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuTrigger,
} from '../chakra-snippets/menu';
import {toaster} from '../chakra-snippets/toaster';
import {errorToast} from '../toast';
import type {HourlyPoint, HourlySeries} from './HourlySalesChart';

/** One row of a section's data; keys are the column names. */
export type ExportRow = Record<string, string | number | null>;

/**
 * An hourly chart's data as rows to copy: per hour, a column per series named
 * by its label; empty where a series has no value that hour.
 */
export function hourlyExport(
  data: HourlyPoint[],
  series: HourlySeries[],
): ExportRow[] {
  return data.map((p) => {
    const row: ExportRow = {Stunde: p.label};
    for (const s of series) {
      const v = p[s.name];
      row[s.label] = typeof v === 'number' ? v : null;
    }
    return row;
  });
}

/** The columns in first-seen order, so rows missing a key still line up. */
function columnsOf(rows: ExportRow[]) {
  const columns = new Set<string>();
  for (const row of rows) for (const key of Object.keys(row)) columns.add(key);
  return [...columns];
}

function csvCell(value: string | number | null | undefined) {
  if (value == null) return '';
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function toCsv(rows: ExportRow[]) {
  const columns = columnsOf(rows);
  return [
    columns.map(csvCell).join(','),
    ...rows.map((row) => columns.map((c) => csvCell(row[c])).join(',')),
  ].join('\n');
}

const FORMATS = {
  csv: {label: 'CSV', serialize: toCsv},
  json: {
    label: 'JSON',
    serialize: (rows: ExportRow[]) => JSON.stringify(rows, null, 2),
  },
} as const;

/**
 * A dashboard section's heading, with a menu on the right that copies the
 * section's data to the clipboard as CSV or JSON. `getRows` is only called on
 * copy, so building the rows costs nothing until then.
 */
export function SectionHeading({
  title,
  getRows,
}: {
  title: string;
  getRows: () => ExportRow[];
}) {
  const copy = (format: keyof typeof FORMATS) => {
    const {label, serialize} = FORMATS[format];
    navigator.clipboard.writeText(serialize(getRows())).then(
      () =>
        toaster.create({
          type: 'success',
          title: `${title} als ${label} kopiert`,
        }),
      errorToast('Kopieren fehlgeschlagen'),
    );
  };

  return (
    <HStack justify="space-between" gap="2">
      <Heading size="lg">{title}</Heading>
      <MenuRoot>
        <MenuTrigger asChild>
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={`${title}: Daten kopieren`}
          >
            <LuEllipsis />
          </IconButton>
        </MenuTrigger>
        <MenuContent>
          {(Object.keys(FORMATS) as (keyof typeof FORMATS)[]).map((f) => (
            <MenuItem key={f} value={f} onClick={() => copy(f)}>
              Als {FORMATS[f].label} kopieren
            </MenuItem>
          ))}
        </MenuContent>
      </MenuRoot>
    </HStack>
  );
}
