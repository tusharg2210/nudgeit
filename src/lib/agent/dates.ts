import { TZDate } from "@date-fns/tz";
import { addDays, differenceInCalendarDays, format, getDay } from "date-fns";
import type { Lang, Slot } from "./types";

export const IST = "Asia/Kolkata";
export const MAX_DAYS_AHEAD = 3;

/** YYYY-MM-DD for a date in IST. */
export function istDate(now: Date, offsetDays = 0): string {
  const d = addDays(new TZDate(now.getTime(), IST), offsetDays);
  return format(d, "yyyy-MM-dd");
}

function parse(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

export function weekdayOf(ymd: string): number {
  return getDay(parse(ymd)); // 0 = Sunday
}

export function isSunday(ymd: string): boolean {
  return weekdayOf(ymd) === 0;
}

export function daysFromToday(ymd: string, now: Date): number {
  return differenceInCalendarDays(parse(ymd), parse(istDate(now)));
}

export function inWindow(ymd: string, now: Date): boolean {
  const d = daysFromToday(ymd, now);
  return d >= 0 && d <= MAX_DAYS_AHEAD;
}

/** Next allowed delivery date on or after the given date (skips Sunday), or null if outside the window. */
export function nextAllowed(ymd: string, now: Date): string | null {
  let d = ymd;
  for (let i = 0; i < 7; i++) {
    if (!isSunday(d) && inWindow(d, now)) return d;
    d = format(addDays(parse(d), 1), "yyyy-MM-dd");
    if (daysFromToday(d, now) > MAX_DAYS_AHEAD) return null;
  }
  return null;
}

/** Current hour in IST (0-23). */
export function istHour(now: Date): number {
  return new TZDate(now.getTime(), IST).getHours();
}

/** Slot windows (end hour). A slot for today is only offered if it hasn't ended yet. */
export const SLOT_END: Record<Slot, number> = { morning: 12, afternoon: 16, evening: 20 };

export function slotStillOpen(ymd: string, slot: Slot, now: Date): boolean {
  if (daysFromToday(ymd, now) > 0) return true;
  return istHour(now) < SLOT_END[slot] - 1; // need at least an hour left
}

const WEEKDAYS: Record<Lang, string[]> = {
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  hinglish: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  hi: ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"],
  ta: ["ஞாயிறு", "திங்கள்", "செவ்வாய்", "புதன்", "வியாழன்", "வெள்ளி", "சனி"],
};

const MONTHS: Record<Lang, string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  hinglish: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  hi: ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"],
  ta: ["ஜனவரி", "பிப்ரவரி", "மார்ச்", "ஏப்ரல்", "மே", "ஜூன்", "ஜூலை", "ஆகஸ்ட்", "செப்டம்பர்", "அக்டோபர்", "நவம்பர்", "டிசம்பர்"],
};

/** "Monday, 28 Dec" in the customer's language. */
export function formatDate(ymd: string, lang: Lang): string {
  const d = parse(ymd);
  return `${WEEKDAYS[lang][getDay(d)]}, ${d.getUTCDate()} ${MONTHS[lang][d.getUTCMonth()]}`;
}
