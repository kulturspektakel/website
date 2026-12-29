import type {ReactNode} from 'react';
import {HStack, Table, Text} from '@chakra-ui/react';
import {eventYear} from '../../utils/salesFilter';
import type {SalesEvent} from './SalesFilterBar';
import {Growth, numberFormat, percentFormat, SkeletonCell} from './SalesTable';
import type {ExportRow} from './SectionHeading';

/** One line of a `MetricsTable`, read off a festival's values `T`. */
export type MetricRow<T> = {
  label: string;
  /** Before the label, e.g. a person's avatar. */
  icon?: ReactNode;
  description?: string;
  /** Null where it doesn't apply: a dash, with no change and no export. */
  value: (v: T) => number | null;
  /**
   * A share (0–1): printed as a percentage, and its change is never muted
   * as too small a base (see `Growth`), which is meant for counts.
   */
  share?: boolean;
  /** How the value prints; a plain number (or a `share`'s percentage). */
  format?: (n: number) => string;
  /** The value in the export, e.g. cents as euros; as is by default. */
  exportValue?: (n: number) => number;
  /** An operator before the label (+, −, =), for statements that add up. */
  sign?: string;
  /** Printed small under the value. */
  note?: (v: T) => string;
  /** A closing line (a balance, a sum), set off above. */
  total?: boolean;
};

/**
 * Numbers per festival as a statement: a line per row, a column per picked
 * festival (newest first). When comparing, each value has its change against
 * the next-older festival below it. A festival missing from `values` had
 * nothing (`empty`), unless it's `pending`: still loading, so skeletons.
 */
export function MetricsTable<T>({
  title,
  rows,
  values,
  empty,
  events,
  pending,
}: {
  /** The first column's header. */
  title: string;
  rows: MetricRow<T>[];
  values: ReadonlyMap<string, T>;
  empty: T;
  events: SalesEvent[];
  /** Festivals whose numbers are still loading (see `pendingEventIds`). */
  pending?: ReadonlySet<string>;
}) {
  const valueOf = (eventId: string) =>
    pending?.has(eventId) ? undefined : (values.get(eventId) ?? empty);
  const signs = rows.some((r) => r.sign != null);

  return (
    <Table.ScrollArea borderWidth="1px" borderRadius="md">
      <Table.Root size="sm">
        <Table.Header>
          <Table.Row>
            {signs && <Table.ColumnHeader w="8" pe="0" />}
            <Table.ColumnHeader>{title}</Table.ColumnHeader>
            {events.map((e) => (
              // Fits 182.394,02 €.
              <Table.ColumnHeader key={e.id} textAlign="end" w="32" minW="32">
                {eventYear(e.start)}
              </Table.ColumnHeader>
            ))}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {rows.map((row) => {
            const format =
              row.format ??
              ((n: number) =>
                (row.share ? percentFormat : numberFormat).format(n));
            return (
              <Table.Row
                key={row.label}
                fontWeight={row.total ? 'semibold' : undefined}
                borderTopWidth={row.total ? '2px' : undefined}
                verticalAlign="top"
              >
                {signs && (
                  <Table.Cell w="8" pe="0" textAlign="center" color="fg.muted">
                    <span aria-hidden>{row.sign}</span>
                  </Table.Cell>
                )}
                <Table.Cell minW="44">
                  {row.icon ? (
                    <HStack gap="2">
                      {row.icon}
                      {row.label}
                    </HStack>
                  ) : (
                    row.label
                  )}
                  {/* The scroll area keeps cells on one line; the explanation
                      wraps instead of widening the table. */}
                  {row.description && (
                    <Text
                      fontSize="xs"
                      lineHeight="shorter"
                      fontWeight="normal"
                      color="fg.muted"
                      whiteSpace="normal"
                    >
                      {row.description}
                    </Text>
                  )}
                </Table.Cell>
                {events.map((e, i) => {
                  const v = valueOf(e.id);
                  const prev = events[i + 1] && valueOf(events[i + 1].id);
                  if (v === undefined) {
                    return <SkeletonCell key={e.id} w="20" />;
                  }
                  const n = row.value(v);
                  const p = prev ? row.value(prev) : null;
                  return (
                    <Table.Cell key={e.id} textAlign="end">
                      {n == null ? '–' : format(n)}
                      {(row.note || prev) && (
                        // One line under the value: the note, then the
                        // change, so the changes line up at the end.
                        <HStack
                          justify="flex-end"
                          gap="2"
                          fontSize="xs"
                          fontWeight="normal"
                        >
                          {row.note && (
                            <Text color="fg.muted">{row.note(v)}</Text>
                          )}
                          {n != null && p != null && (
                            <Growth
                              current={n}
                              previous={p}
                              minBase={row.share ? 0 : undefined}
                            />
                          )}
                        </HStack>
                      )}
                    </Table.Cell>
                  );
                })}
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table.Root>
    </Table.ScrollArea>
  );
}

/** A `MetricsTable` as rows to copy: a line per row, a column per festival. */
export function metricsExport<T>(
  rows: MetricRow<T>[],
  values: ReadonlyMap<string, T>,
  empty: T,
  events: SalesEvent[],
  title: string,
): ExportRow[] {
  return rows.map((r) => {
    const row: ExportRow = {[title]: r.label};
    for (const e of events) {
      const n = r.value(values.get(e.id) ?? empty);
      row[eventYear(e.start)] =
        n == null ? null : r.exportValue ? r.exportValue(n) : n;
    }
    return row;
  });
}
