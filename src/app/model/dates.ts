// Dates and times as words, the same as iOS writes them. All of the app is in English, with the date style of the person's region.
import { type LocalDay, addDays, dayOf } from "./localDay.ts";

const formats = new Map<string, Intl.DateTimeFormat>();
function format(value: number, locale: string, timeZone: string, options: Intl.DateTimeFormatOptions): string {
	const key = JSON.stringify([locale, timeZone, options]);
	let found = formats.get(key);
	if (!found) {
		found = new Intl.DateTimeFormat(locale, { ...options, timeZone, calendar: "gregory" });
		formats.set(key, found);
	}
	return found.format(value);
}
const formatDay = (day: LocalDay, locale: string, options: Intl.DateTimeFormatOptions) => format(Date.parse(`${day}T12:00:00Z`), locale, "UTC", options);

/** Such as "Thursday, December 24". */
export const longDay = (day: LocalDay, locale: string) => formatDay(day, locale, { weekday: "long", month: "long", day: "numeric" });
/** Such as "December 2026". */
export const monthAndYear = (day: LocalDay, locale: string) => formatDay(day, locale, { month: "long", year: "numeric" });
/** Such as "December". */
export const monthName = (day: LocalDay, locale: string) => formatDay(day, locale, { month: "long" });
/** Such as "Dec 24". */
export const shortDay = (day: LocalDay, locale: string) => formatDay(day, locale, { month: "short", day: "numeric" });

/** Such as "8:10 AM". iOS puts a narrow space before AM that does not break, and some browsers replace it. */
export const clockTime = (time: number, timeZone: string, locale: string) =>
	format(time, locale, timeZone, { hour: "numeric", minute: "2-digit" }).replace(/\s(?=[ap]\.?m)/i, "\u202F");

/** Such as "Dec 24, 2026 at 8:10 AM". */
export const dateAndTime = (time: number, timeZone: string, locale: string) =>
	`${format(time, locale, timeZone, { dateStyle: "medium" })} at ${clockTime(time, timeZone, locale)}`;

/** Such as "Today at 2:30 PM". */
export function relativeTime(time: number, now: number, timeZone: string, locale: string): string {
	const [day, today] = [dayOf(time, timeZone), dayOf(now, timeZone)];
	const name = day === today ? "Today" : day === addDays(today, -1) ? "Yesterday" : day === addDays(today, 1) ? "Tomorrow" : null;
	return name ? `${name} at ${clockTime(time, timeZone, locale)}` : dateAndTime(time, timeZone, locale);
}

/** Such as "fever, vomiting, and confusion". */
export const listOf = (words: readonly string[], locale: string) => new Intl.ListFormat(locale, { type: "conjunction" }).format(words);
