// The only module that imports Recharts. SalesStats loads it with `lazy()`, so
// the chart library is its own chunk, fetched when a chart first renders,
// rather than part of the route's or the app's bundle.
import {Chart, useChart} from '@chakra-ui/charts';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export type HourlyPoint = {label: string} & Record<
  string,
  number | string | undefined
>;

// Recharts 3 draws nothing without a size, and Chart.Root is only a box, not a
// ResponsiveContainer: `responsive` makes the chart follow its CSS size, and
// this makes that size Chart.Root's.
const FILL = {width: '100%', height: '100%'};

export type HourlySeries = {name: string; label: string; color: string};

/**
 * A count per festival hour (units sold, cards used). `split` stacks the series as bars (the first at
 * the bottom); `compare` draws a line per series on the same hours, newest
 * first in `series`.
 */
export default function HourlySalesChart({
  data,
  series,
  variant,
}: {
  data: HourlyPoint[];
  series: HourlySeries[];
  variant: 'split' | 'compare';
}) {
  const chart = useChart<HourlyPoint>({data, series});
  // A single series is named by the section around the chart: no legend, and
  // no total in the tooltip that would just repeat its one value.
  const multi = series.length > 1;

  const axes = [
    <CartesianGrid
      key="grid"
      stroke={chart.color('border.muted')}
      vertical={false}
    />,
    <XAxis
      key="x"
      dataKey={chart.key('label')}
      axisLine={false}
      tickLine={false}
      tick={{fill: chart.color('fg.muted'), fontSize: 12}}
      minTickGap={16}
    />,
    <YAxis
      key="y"
      axisLine={false}
      tickLine={false}
      width={40}
      allowDecimals={false}
      tick={{fill: chart.color('fg.muted'), fontSize: 12}}
    />,
    multi && (
      <Legend key="legend" content={<Chart.Legend />} verticalAlign="top" />
    ),
  ];

  return (
    <Chart.Root h="64" chart={chart}>
      {variant === 'split' ? (
        <BarChart
          data={chart.data}
          barCategoryGap="15%"
          responsive
          style={FILL}
        >
          {axes}
          <Tooltip
            cursor={{fill: chart.color('bg.muted')}}
            animationDuration={100}
            content={<Chart.Tooltip showTotal={multi} />}
          />
          {chart.series.map((s, i) => (
            <Bar
              key={s.name}
              dataKey={chart.key(s.name)}
              name={String(s.label)}
              stackId="units"
              fill={chart.color(s.color)}
              // Only the top of the stack is rounded.
              radius={i === chart.series.length - 1 ? [2, 2, 0, 0] : 0}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      ) : (
        <LineChart data={chart.data} responsive style={FILL}>
          {axes}
          <Tooltip
            cursor={{stroke: chart.color('border')}}
            animationDuration={100}
            content={<Chart.Tooltip />}
          />
          {/* Drawn oldest first so the newest year's line sits on top. */}
          {[...chart.series].reverse().map((s) => (
            <Line
              key={s.name}
              dataKey={chart.key(s.name)}
              name={String(s.label)}
              stroke={chart.color(s.color)}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      )}
    </Chart.Root>
  );
}
