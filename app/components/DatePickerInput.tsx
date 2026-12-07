"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
} from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

type DatePickerInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "defaultValue" | "onChange" | "min" | "max"
> & {
  type: "date" | "datetime-local";
  value?: string;
  defaultValue?: string;
  min?: string;
  max?: string;
  onValueChange?: (value: string) => void;
};

function dateValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

function parseDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (
    date.getFullYear() !== Number(match[1]) ||
    date.getMonth() !== Number(match[2]) - 1 ||
    date.getDate() !== Number(match[3])
  ) {
    return null;
  }
  return date;
}

function timeValue(value: string) {
  const match = /T(\d{2}:\d{2})/.exec(value);
  return match?.[1] ?? "";
}

export default function DatePickerInput({
  type,
  value,
  defaultValue,
  min,
  max,
  onValueChange,
  className,
  id,
  name,
  required,
  disabled,
  ...inputProps
}: DatePickerInputProps) {
  const { t, language } = useTranslation();
  const isDateTime = type === "datetime-local";
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue ?? "");
  const currentValue = value === undefined ? uncontrolledValue : value;
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const selected = parseDate(currentValue);
    const initial = selected ?? new Date();
    return new Date(initial.getFullYear(), initial.getMonth(), 1);
  });
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const locale = language === "nb" ? "nb-NO" : "en-GB";
  const selectedDate = parseDate(currentValue);
  const minDate = min ? parseDate(min) : null;
  const maxDate = max ? parseDate(max) : null;

  const validationMessage = useCallback(
    (nextValue: string) => {
      if (!nextValue) return "";
      const date = parseDate(nextValue);
      if (!date || (isDateTime && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(nextValue))) {
        return t("Enter a valid date or date and time within the allowed range.");
      }
      if ((min && nextValue < min) || (max && nextValue > max)) {
        return t("Enter a valid date or date and time within the allowed range.");
      }
      return "";
    },
    [isDateTime, max, min, t]
  );

  useEffect(() => {
    inputRef.current?.setCustomValidity(validationMessage(currentValue));
  }, [currentValue, validationMessage]);

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;

    const resetValue = () => {
      if (value === undefined) setUncontrolledValue(defaultValue ?? "");
    };
    form.addEventListener("reset", resetValue);
    return () => form.removeEventListener("reset", resetValue);
  }, [defaultValue, value]);

  useEffect(() => {
    if (!calendarOpen) return;

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setCalendarOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCalendarOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [calendarOpen]);

  const setValue = (nextValue: string) => {
    if (value === undefined) setUncontrolledValue(nextValue);
    onValueChange?.(nextValue);
  };

  const openCalendar = () => {
    const selected = parseDate(currentValue);
    if (selected) setVisibleMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
    setCalendarOpen((open) => !open);
  };

  const chooseDate = (date: Date) => {
    const nextDate = dateValue(date);
    const nextValue = isDateTime
      ? `${nextDate}T${timeValue(currentValue) || "09:00"}`
      : nextDate;
    setValue(nextValue);
    if (isDateTime) setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    else setCalendarOpen(false);
  };

  const monthLabel = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
  }).format(visibleMonth);
  const weekdayLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { weekday: "short" });
    return Array.from({ length: 7 }, (_, index) =>
      formatter.format(new Date(2024, 0, index + 1))
    );
  }, [locale]);
  const firstWeekday = (visibleMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth() + 1,
    0
  ).getDate();
  const calendarDays = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  const inputValuePattern = isDateTime
    ? "[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}"
    : "[0-9]{4}-[0-9]{2}-[0-9]{2}";
  const selectedDateValue = selectedDate ? dateValue(selectedDate) : null;
  const minTime =
    isDateTime && selectedDateValue && min?.startsWith(`${selectedDateValue}T`)
      ? timeValue(min)
      : undefined;
  const maxTime =
    isDateTime && selectedDateValue && max?.startsWith(`${selectedDateValue}T`)
      ? timeValue(max)
      : undefined;
  const today = new Date();
  const todayValue = dateValue(today);
  const todayInputValue = isDateTime
    ? `${todayValue}T${timeValue(currentValue) || "09:00"}`
    : todayValue;
  const isTodayAllowed =
    (!min || todayInputValue >= min) && (!max || todayInputValue <= max);

  return (
    <div ref={wrapperRef} className="relative w-full">
      <div className="relative">
        <input
          {...inputProps}
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          value={currentValue}
          onChange={(event) => setValue(event.target.value)}
          required={required}
          disabled={disabled}
          pattern={inputValuePattern}
          placeholder={isDateTime ? "YYYY-MM-DDTHH:MM" : "YYYY-MM-DD"}
          className={`${className ?? ""} pr-12`}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={t("Calendar")}
          aria-haspopup="dialog"
          aria-expanded={calendarOpen}
          aria-controls={id ? `${id}-calendar` : undefined}
          onClick={openCalendar}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r text-white/75 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="h-5 w-5"
          >
            <rect x="3.5" y="5" width="17" height="16" rx="2" />
            <path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" />
          </svg>
        </button>
      </div>

      {calendarOpen && (
        <div
          id={id ? `${id}-calendar` : undefined}
          role="dialog"
          aria-label={t("Calendar")}
          className="absolute z-50 mt-2 w-72 rounded-xl border border-white/15 bg-zinc-900 p-3 text-white shadow-xl"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label={t("Previous month")}
              onClick={() =>
                setVisibleMonth(
                  new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1)
                )
              }
              className="rounded px-2 py-1 text-lg hover:bg-white/10"
            >
              <span aria-hidden="true">‹</span>
            </button>
            <span className="font-semibold">{monthLabel}</span>
            <button
              type="button"
              aria-label={t("Next month")}
              onClick={() =>
                setVisibleMonth(
                  new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1)
                )
              }
              className="rounded px-2 py-1 text-lg hover:bg-white/10"
            >
              <span aria-hidden="true">›</span>
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-white/60">
            {weekdayLabels.map((weekday, index) => (
              <span key={`${weekday}-${index}`} className="py-1">
                {weekday}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-sm">
            {calendarDays.map((day, index) => {
              if (day === null) return <span key={`empty-${index}`} />;
              const date = new Date(
                visibleMonth.getFullYear(),
                visibleMonth.getMonth(),
                day
              );
              const isoDate = dateValue(date);
              const disabledDate =
                (!!minDate && isoDate < dateValue(minDate)) ||
                (!!maxDate && isoDate > dateValue(maxDate));
              const isSelected =
                !!selectedDate && isoDate === dateValue(selectedDate);

              return (
                <button
                  key={isoDate}
                  type="button"
                  disabled={disabledDate}
                  aria-pressed={isSelected}
                  onClick={() => chooseDate(date)}
                  className={`rounded py-1.5 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30 ${
                    isSelected ? "bg-green-700 font-semibold text-white" : ""
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
          {isDateTime && (
            <label className="mt-3 flex items-center justify-between gap-3 border-t border-white/10 pt-3 text-sm">
              <span>{t("Time")}</span>
              <input
                type="time"
                required={required}
                min={minTime}
                max={maxTime}
                value={timeValue(currentValue)}
                onChange={(event) => {
                  const date = selectedDate ?? new Date();
                  setValue(`${dateValue(date)}T${event.target.value}`);
                }}
                className="rounded border border-white/20 bg-black/40 px-2 py-1 text-white"
              />
            </label>
          )}
          <button
            type="button"
            disabled={!isTodayAllowed}
            onClick={() => chooseDate(new Date())}
            className="mt-3 w-full rounded border border-white/15 px-3 py-1.5 text-sm hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t("Today")}
          </button>
        </div>
      )}
    </div>
  );
}
