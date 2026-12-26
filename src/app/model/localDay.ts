// A calendar day without a time zone. Mirrors Model/LocalDay.swift and the end of History/HistoryCalendar.swift.

/** Such as `2026-12-24`. Days compare correctly as text. */
export type LocalDay = string & { readonly __brand: "LocalDay" };

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

const pad = (value: number, length = 2) => String(value).padStart(length, "0");
const fromUTC = (date: Date) => `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` as LocalDay;
const utcStart = (day: LocalDay) => Date.parse(`${day}T00:00:00Z`);

/** Null if the text is not a real day. */
export function parseDay(text: unknown): LocalDay | null {
	if (typeof text !== "string" || !/^\d{4}-\d\d-\d\d$/.test(text)) return null;
	const time = utcStart(text as LocalDay);
	return !Number.isNaN(time) && fromUTC(new Date(time)) === text ? text as LocalDay : null;
}

const clocks = new Map<string, Intl.DateTimeFormat>();
function clock(timeZone: string): Intl.DateTimeFormat {
	let found = clocks.get(timeZone);
	if (!found) {
		found = new Intl.DateTimeFormat("en-US", {
			timeZone, calendar: "gregory", numberingSystem: "latn", hourCycle: "h23", era: "short",
			year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
		});
		clocks.set(timeZone, found);
	}
	return found;
}

/** What a clock in `timeZone` shows, as if it were UTC. Whole seconds. */
export function wallTime(time: number, timeZone: string): number {
	const parts: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
	for (const { type, value } of clock(timeZone).formatToParts(time)) parts[type] = Number(value);
	return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour, parts.minute, parts.second);
}

export const dayOf = (time: number, timeZone: string): LocalDay => fromUTC(new Date(wallTime(time, timeZone)));

/** The moment at which a clock in `timeZone` shows `wall`. If a clock change skips that time, it is the same distance after the change. */
export function timeAt(wall: number, timeZone: string): number {
	const offset = (time: number) => wallTime(time, timeZone) - Math.floor(time / 1000) * 1000;
	const [before, after] = [offset(wall - DAY), offset(wall + DAY)];
	for (const guess of [wall - before, wall - after]) if (wallTime(guess, timeZone) === wall) return guess;
	return wall - before;
}

/** The time a new log on a past day starts with. */
export const noon = (day: LocalDay, timeZone: string): number => timeAt(utcStart(day) + 12 * HOUR, timeZone);

export const addDays = (day: LocalDay, days: number): LocalDay => fromUTC(new Date(utcStart(day) + days * DAY));
export const daysBetween = (from: LocalDay, to: LocalDay): number => Math.round((utcStart(to) - utcStart(from)) / DAY);

/** 1 for Sunday to 7 for Saturday. */
export const weekday = (day: LocalDay): number => new Date(utcStart(day)).getUTCDay() + 1;
export const dayNumber = (day: LocalDay): number => Number(day.slice(8));
