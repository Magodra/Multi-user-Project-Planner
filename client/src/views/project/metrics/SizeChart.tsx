/**
 * A number over time as a step line: it stays the same until something is
 * created or deleted. The crosshair follows the pointer, or the arrow keys.
 */
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import {
  type MetricPoint,
  type MetricRange,
  formatForDisplay,
  fromDateInputValue,
  nowIso,
  toDateInputValue,
} from "@planning/shared";
import { addDays, axisTicks, countAt, seriesOf } from "./metrics";

const HEIGHT = 170;
const MARGIN = { top: 14, right: 16, bottom: 22, left: 40 };

const dayText = (date: string) => formatForDisplay(fromDateInputValue(date), "days");

export function SizeChart({
  history,
  range,
  unit,
}: {
  history: MetricPoint[];
  range: MetricRange;
  /** What is counted, in the singular, e.g. "task". */
  unit: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    // clientWidth is whole pixels, so fractional changes do not redraw.
    const observer = new ResizeObserver(() => setWidth(box.clientWidth));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const series = seriesOf(history, range, toDateInputValue(nowIso()));
  const ticks = axisTicks(Math.max(...series.steps.map((s) => s.count)));
  const right = width - MARGIN.right;
  const bottom = HEIGHT - MARGIN.bottom;
  const x = (day: number) => MARGIN.left + (day / series.days) * (right - MARGIN.left);
  const y = (count: number) => bottom - (count / ticks.at(-1)!) * (bottom - MARGIN.top);

  const line = series.steps
    .map((s, i) => (i === 0 ? `M${x(0)},${y(s.count)}` : `H${x(s.day)}V${y(s.count)}`))
    .join("")
    .concat(`H${x(series.days)}`);
  const current = countAt(series, series.days);
  const units = (count: number) => (count === 1 ? unit : `${unit}s`);
  const day = hover === null ? null : Math.min(hover, series.days);
  const toDay = (d: number) => setHover(Math.max(0, Math.min(series.days, d)));

  const onPointerMove = (e: PointerEvent) => {
    const px = e.clientX - boxRef.current!.getBoundingClientRect().left;
    toDay(Math.round(((px - MARGIN.left) / (right - MARGIN.left)) * series.days));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    toDay((day ?? series.days) + by);
  };

  return (
    <div
      ref={boxRef}
      className="pp-size-chart"
      style={{ height: HEIGHT }}
      role="group"
      aria-label={`${current} ${units(current)} today, ${countAt(series, 0)} on ${dayText(series.start)}`}
      tabIndex={0}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setHover(null)}
      onFocus={(e) => e.target.matches(":focus-visible") && setHover(series.days)}
      onBlur={() => setHover(null)}
      onKeyDown={onKeyDown}
    >
      {width > MARGIN.left + MARGIN.right && (
        <svg width={width} height={HEIGHT} aria-hidden>
          {ticks.map((t) => (
            <g key={t}>
              <line className="pp-chart-grid" x1={MARGIN.left} x2={right} y1={y(t)} y2={y(t)} />
              <text className="pp-chart-text" x={MARGIN.left - 8} y={y(t) + 4} textAnchor="end">
                {t.toLocaleString()}
              </text>
            </g>
          ))}
          <text className="pp-chart-text" x={MARGIN.left} y={HEIGHT - 5}>
            {dayText(series.start)}
          </text>
          <text className="pp-chart-text" x={right} y={HEIGHT - 5} textAnchor="end">
            Today
          </text>
          <path className="pp-chart-area" d={`${line}V${bottom}H${x(0)}Z`} />
          <path className="pp-chart-line" d={line} />
          {day !== null && (
            <line className="pp-chart-cross" x1={x(day)} x2={x(day)} y1={MARGIN.top} y2={bottom} />
          )}
          <circle
            className="pp-chart-dot"
            r={5}
            cx={x(day ?? series.days)}
            cy={y(day === null ? current : countAt(series, day))}
          />
        </svg>
      )}
      {day !== null && (
        <div
          className="pp-chart-tip"
          role="status"
          style={x(day) > width / 2 ? { right: width - x(day) + 10 } : { left: x(day) + 10 }}
        >
          <b>{countAt(series, day).toLocaleString()}</b> {units(countAt(series, day))}
          <div>{dayText(addDays(series.start, day))}</div>
        </div>
      )}
    </div>
  );
}
