export const SPARK_WIDTH = 80;
export const SPARK_HEIGHT = 24;

export function sparkPoints(trend: number[], width = SPARK_WIDTH, height = SPARK_HEIGHT): string {
  if (trend.length === 0) return "";
  const top = Math.max(1, ...trend);
  const step = trend.length > 1 ? width / (trend.length - 1) : 0;
  return trend
    .map((value, index) => {
      const x = trend.length > 1 ? index * step : width / 2;
      const y = height - 1 - (Math.max(0, value) / top) * (height - 2);
      return `${round(x)},${round(y)}`;
    })
    .join(" ");
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export function Sparkline({ trend }: { trend: number[] }) {
  const total = trend.reduce((sum, value) => sum + value, 0);
  return (
    <span className="inline-flex items-center">
      <svg
        aria-hidden="true"
        width={SPARK_WIDTH}
        height={SPARK_HEIGHT}
        viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
        className="overflow-visible text-ink-soft"
      >
        <polyline
          points={sparkPoints(trend)}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
      <span className="sr-only">
        {total.toLocaleString("en")} events in the last {trend.length} days
      </span>
    </span>
  );
}
