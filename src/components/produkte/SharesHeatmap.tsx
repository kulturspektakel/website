import {Box, HStack, Image, Table} from '@chakra-ui/react';
import {Tooltip} from '../chakra-snippets/tooltip';
import {numberFormat, percentFormat} from './SalesTable';
import {
  shareValue,
  type ShareEvent,
  type ShareRow,
  type ShareScale,
} from './shares';

/**
 * Above this much of the strongest cell's shade, a cell's number switches
 * to the accent's contrast ink to stay legible.
 */
const INK_SWITCH = 0.55;

/**
 * Categories as rows and festivals as columns (newest first), each cell its
 * share (or count, by `scale`) printed and shaded in the accent, from clear
 * to full at the largest cell. Many categories and years stay compact, and
 * a trend shows as a row darkening or fading. A dash where a festival had
 * none; the tooltip has the cell's detail.
 */
export function SharesHeatmap({
  title,
  rows,
  events,
  scale,
}: {
  /** The first column's header. */
  title: string;
  rows: ShareRow[];
  events: ShareEvent[];
  scale: ShareScale;
}) {
  const max = Math.max(
    ...rows.flatMap((r) =>
      events.map((e) => shareValue(r.values[e.id], scale)),
    ),
  );
  const format = scale === 'share' ? percentFormat : numberFormat;
  const withIcons = rows.some((r) => r.icon);

  return (
    <Table.ScrollArea borderWidth="1px" borderRadius="md">
      <Table.Root size="sm">
        <Table.Header>
          <Table.Row>
            <Table.ColumnHeader>{title}</Table.ColumnHeader>
            {events.map((e) => (
              <Table.ColumnHeader key={e.id} textAlign="end" w="20" minW="20">
                {e.label}
              </Table.ColumnHeader>
            ))}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {rows.map((r) => (
            <Table.Row key={r.key}>
              <Table.Cell>
                <HStack gap="2">
                  {r.icon ? (
                    <Image src={r.icon} alt="" boxSize="5" flexShrink="0" />
                  ) : (
                    // Room for the icon others have, so the names line up.
                    withIcons && <Box boxSize="5" flexShrink="0" />
                  )}
                  {r.label}
                </HStack>
              </Table.Cell>
              {events.map((e) => {
                const v = r.values[e.id];
                if (!v) {
                  return (
                    <Table.Cell key={e.id} textAlign="end" color="fg.muted">
                      –
                    </Table.Cell>
                  );
                }
                const t = max > 0 ? shareValue(v, scale) / max : 0;
                return (
                  <Table.Cell
                    key={e.id}
                    textAlign="end"
                    fontVariantNumeric="tabular-nums"
                    // A thin ring in the table's ground parts the cells.
                    boxShadow="inset 0 0 0 1px var(--chakra-colors-bg)"
                    style={{
                      background: `color-mix(in srgb, var(--chakra-colors-accent-solid) ${Math.round(t * 100)}%, transparent)`,
                    }}
                    color={t > INK_SWITCH ? 'accent.contrast' : 'fg'}
                  >
                    <Tooltip
                      content={`${e.label}: ${percentFormat.format(v.share)} · ${v.detail}`}
                      openOnTap
                    >
                      <span>{format.format(shareValue(v, scale))}</span>
                    </Tooltip>
                  </Table.Cell>
                );
              })}
            </Table.Row>
          ))}
        </Table.Body>
      </Table.Root>
    </Table.ScrollArea>
  );
}
