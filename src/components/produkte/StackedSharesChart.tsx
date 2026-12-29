// Imports Recharts, so it's loaded with `lazy()` (see `hourly.ts`), like
// HourlySalesChart.
import {Box, HStack, Stack, Text} from '@chakra-ui/react';
import {Chart, useChart} from '@chakra-ui/charts';
import {Bar, BarChart, Legend, Tooltip, XAxis, YAxis} from 'recharts';
import {numberFormat, percentFormat} from './SalesTable';
import {
  shareValue,
  type ShareEvent,
  type ShareRow,
  type ShareScale,
} from './shares';

type Point = {label: string; eventId: string} & Record<string, number | string>;

const FILL = {width: '100%', height: '100%'};
/** A festival's bar, and the room between bars, in px. */
const BAR = 18;
const GAP = 8;

/** A category's key as a data key: the "none" category's is empty. */
const dataKey = (key: string) => `k${key}`;

/**
 * Each festival (newest on top) as one bar split into the categories, in
 * their order and `colors`: with `scale="share"` every bar is the whole, so
 * a shift between years shows as the boundaries moving; with `"count"` its
 * length is the festival's total. The tooltip lists the hovered festival's
 * categories with their details.
 */
export default function StackedSharesChart({
  rows,
  events,
  colors,
  scale,
}: {
  /** The categories, in the order they're stacked (left to right). */
  rows: ShareRow[];
  events: ShareEvent[];
  /** A colour token per category, in `rows`' order. */
  colors: string[];
  scale: ShareScale;
}) {
  const data: Point[] = events.map((e) => {
    const point: Point = {label: e.label, eventId: e.id};
    for (const r of rows)
      point[dataKey(r.key)] = shareValue(r.values[e.id], scale);
    return point;
  });
  const chart = useChart<Point>({
    data,
    series: rows.map((r, i) => ({
      name: dataKey(r.key),
      label: r.label,
      color: colors[i],
    })),
  });
  const format = scale === 'share' ? percentFormat : numberFormat;

  return (
    <Chart.Root h={`${events.length * (BAR + GAP) + 72}px`} chart={chart}>
      <BarChart
        data={chart.data}
        layout="vertical"
        barSize={BAR}
        responsive
        style={FILL}
      >
        <XAxis
          type="number"
          domain={scale === 'share' ? [0, 1] : [0, 'auto']}
          axisLine={false}
          tickLine={false}
          tick={{fill: chart.color('fg.muted'), fontSize: 12}}
          tickFormatter={(v: number) => format.format(v)}
          allowDecimals={scale === 'share'}
        />
        <YAxis
          type="category"
          dataKey={chart.key('label')}
          axisLine={false}
          tickLine={false}
          width={44}
          tick={{fill: chart.color('fg'), fontSize: 12}}
        />
        <Legend
          content={<Chart.Legend />}
          verticalAlign="top"
          height={40}
          // Recharts sorts the items by name unless told not to; they're to
          // read in the segments' order instead.
          itemSorter={null}
        />
        <Tooltip
          cursor={{fill: chart.color('bg.muted')}}
          animationDuration={100}
          content={({active, payload}) => {
            const point = payload?.[0]?.payload as Point | undefined;
            return active && point ? (
              <StackTooltip
                title={point.label}
                eventId={point.eventId}
                rows={rows}
                colors={colors.map((c) => chart.color(c))}
              />
            ) : null;
          }}
        />
        {chart.series.map((s) => (
          <Bar
            key={s.name}
            dataKey={chart.key(s.name)}
            name={String(s.label)}
            stackId="split"
            fill={chart.color(s.color)}
            // A surface-coloured edge parts neighbouring segments.
            stroke={chart.color('bg')}
            strokeWidth={1}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </Chart.Root>
  );
}

/** One festival's categories, each with its share and detail. */
function StackTooltip({
  title,
  eventId,
  rows,
  colors,
}: {
  title: string;
  eventId: string;
  rows: ShareRow[];
  /** Resolved colours, in `rows`' order. */
  colors: string[];
}) {
  return (
    <Stack
      gap="1"
      rounded="l2"
      bg="bg.panel"
      px="2.5"
      py="1.5"
      textStyle="xs"
      shadow="md"
      maxW="80"
    >
      <Text fontWeight="medium">{title}</Text>
      {rows.map((r, i) => {
        const v = r.values[eventId];
        if (!v) return null;
        return (
          <HStack key={r.key} gap="1.5" align="baseline">
            <Box boxSize="2" rounded="full" flexShrink="0" bg={colors[i]} />
            <Text color="fg.muted" flexShrink="0">
              {r.label}
            </Text>
            <Text fontWeight="medium" fontVariantNumeric="tabular-nums">
              {percentFormat.format(v.share)}
            </Text>
            <Text color="fg.muted">{v.detail}</Text>
          </HStack>
        );
      })}
    </Stack>
  );
}
