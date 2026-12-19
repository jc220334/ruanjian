"use client";

import { useMemo, useState } from "react";
import { IconCalendar, IconChevronLeft, IconChevronRight } from "@/components/ui-icons";

const TIME_OPTIONS = [
  "07:00",
  "08:00",
  "09:00",
  "10:00",
  "12:00",
  "14:00",
  "16:00",
  "18:00",
  "20:00",
  "21:00",
  "22:00",
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatIsoDateLocal(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function getNextSaturday(offsetWeeks = 0): Date {
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = base.getDay();
  const daysUntilSat = ((6 - day + 7) % 7) || 7;
  base.setDate(base.getDate() + daysUntilSat + offsetWeeks * 7);
  return base;
}

export function getDefaultWeekendRange(): { start: string; end: string } {
  const sat = getNextSaturday(0);
  const sun = new Date(sat);
  sun.setDate(sat.getDate() + 1);
  return {
    start: `${formatIsoDateLocal(sat)}T09:00`,
    end: `${formatIsoDateLocal(sun)}T20:00`,
  };
}

function formatReadableDateTime(value: string): string {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/);
  if (!match) return "请选择日期";
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  return `${Number(match[2])}月${Number(match[3])}日 ${weekdays[d.getDay()]} · ${match[4]}`;
}

function calcDayCount(start: string, end: string): number {
  const s = start.slice(0, 10);
  const e = end.slice(0, 10);
  if (!s || !e) return 2;
  const diff = Math.round(
    (new Date(e).getTime() - new Date(s).getTime()) / 86_400_000,
  );
  return Math.max(1, diff + 1);
}

export function DateRangePicker({
  startValue,
  endValue,
  onChange,
  invalid,
}: {
  startValue: string;
  endValue: string;
  onChange: (next: { start: string; end: string }) => void;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);

  const startDate = startValue.slice(0, 10);
  const startTime = startValue.slice(11, 16) || "09:00";
  const endDate = endValue.slice(0, 10);
  const endTime = endValue.slice(11, 16) || "20:00";

  const [monthCursor, setMonthCursor] = useState<Date>(() => {
    const parsed = startDate ? new Date(`${startDate}T00:00:00`) : new Date();
    return new Date(parsed.getFullYear(), parsed.getMonth(), 1);
  });
  const [pickingEnd, setPickingEnd] = useState(false);

  const calendarDays = useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ iso: string; dayNum: number } | null> = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) {
      cells.push({
        iso: `${year}-${pad2(month + 1)}-${pad2(d)}`,
        dayNum: d,
      });
    }
    return cells;
  }, [monthCursor]);

  const applyPreset = (offsetWeeks: number, durationDays: number) => {
    const sat = getNextSaturday(offsetWeeks);
    const end = new Date(sat);
    end.setDate(sat.getDate() + durationDays - 1);
    onChange({
      start: `${formatIsoDateLocal(sat)}T${startTime}`,
      end: `${formatIsoDateLocal(end)}T${endTime}`,
    });
    setMonthCursor(new Date(sat.getFullYear(), sat.getMonth(), 1));
  };

  const handleSelectDay = (iso: string) => {
    if (!pickingEnd || iso < startDate) {
      const nextEnd = iso > endDate ? iso : endDate;
      onChange({
        start: `${iso}T${startTime}`,
        end: `${nextEnd < iso ? iso : nextEnd}T${endTime}`,
      });
      setPickingEnd(true);
      return;
    }
    onChange({
      start: `${startDate}T${startTime}`,
      end: `${iso}T${endTime}`,
    });
    setPickingEnd(false);
  };

  const totalDays = calcDayCount(startValue, endValue);

  return (
    <div className="date-range-picker">
      <input type="hidden" name="start" value={startValue} />
      <input type="hidden" name="end" value={endValue} />

      <div className="date-range-head">
        <span className="composer-field-caption">
          <IconCalendar size={12} />
          出行日期与时间（北京时间）
        </span>

        <div className="date-range-presets">
          <button
            type="button"
            className="date-preset-btn"
            onClick={() => applyPreset(0, 2)}
          >
            本周末
          </button>
          <button
            type="button"
            className="date-preset-btn"
            onClick={() => applyPreset(1, 2)}
          >
            下周末
          </button>
          <button
            type="button"
            className="date-preset-btn"
            onClick={() => applyPreset(0, 3)}
          >
            3天小长假
          </button>
        </div>
      </div>

      <button
        type="button"
        className={`date-range-trigger ${invalid ? "is-invalid" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="date-range-slots">
          <div className="date-range-slot">
            <small>出发时间</small>
            <strong className="tabular-nums">
              {formatReadableDateTime(startValue)}
            </strong>
          </div>
          <span aria-hidden="true">→</span>
          <div className="date-range-slot">
            <small>返程时间</small>
            <strong className="tabular-nums">
              {formatReadableDateTime(endValue)}
            </strong>
          </div>
        </div>
        <span className="date-range-duration tabular-nums">
          共 {totalDays} 天
        </span>
      </button>

      {open && (
        <div className="date-range-popover" role="dialog" aria-label="选择出行日期范围">
          <div className="date-cal-header">
            <button
              type="button"
              className="glass-icon-btn"
              aria-label="上个月"
              onClick={() =>
                setMonthCursor(
                  new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1),
                )
              }
            >
              <IconChevronLeft size={15} />
            </button>
            <strong>
              {monthCursor.getFullYear()} 年 {monthCursor.getMonth() + 1} 月
            </strong>
            <button
              type="button"
              className="glass-icon-btn"
              aria-label="下个月"
              onClick={() =>
                setMonthCursor(
                  new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1),
                )
              }
            >
              <IconChevronRight size={15} />
            </button>
          </div>

          <div className="date-cal-grid">
            {["日", "一", "二", "三", "四", "五", "六"].map((w) => (
              <span key={w} className="date-cal-weekday">
                {w}
              </span>
            ))}
            {calendarDays.map((cell, idx) => {
              if (!cell) return <span key={`empty-${idx}`} />;
              const isEdge = cell.iso === startDate || cell.iso === endDate;
              const inRange = cell.iso > startDate && cell.iso < endDate;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  className={`date-cal-day tabular-nums ${isEdge ? "is-edge" : inRange ? "in-range" : ""}`}
                  onClick={() => handleSelectDay(cell.iso)}
                >
                  {cell.dayNum}
                </button>
              );
            })}
          </div>

          <div className="date-time-row">
            <label>
              出发时刻
              <select
                value={startTime}
                onChange={(e) =>
                  onChange({
                    start: `${startDate}T${e.target.value}`,
                    end: endValue,
                  })
                }
              >
                {TIME_OPTIONS.map((t) => (
                  <option key={`start-${t}`} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label>
              返程时刻
              <select
                value={endTime}
                onChange={(e) =>
                  onChange({
                    start: startValue,
                    end: `${endDate}T${e.target.value}`,
                  })
                }
              >
                {TIME_OPTIONS.map((t) => (
                  <option key={`end-${t}`} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="actions" style={{ marginTop: 0, justifyContent: "flex-end" }}>
            <button
              type="button"
              className="primary"
              onClick={() => setOpen(false)}
            >
              确定日期
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
