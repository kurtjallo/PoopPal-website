// Your logs by the day they were saved on. It uses the stored `localDay`, so travel never moves an old log.
// Mirrors History/HistoryCalendar.swift.
import { type LocalDay, addDays, dayNumber, dayOf, daysBetween, weekday } from "../model/localDay.ts";
import { type LogEntry } from "../model/logEntry.ts";

/** A month is its first day. */
export const monthOf = (day: LocalDay): LocalDay => addDays(day, 1 - dayNumber(day));
export const previousMonth = (month: LocalDay): LocalDay => monthOf(addDays(month, -1));
export const nextMonth = (month: LocalDay): LocalDay => monthOf(addDays(month, 31));

/** Rows of 7, with null before the first day and after the last day. `firstWeekday` is 1 for Sunday to 7 for Saturday. */
export function weeksOf(month: LocalDay, firstWeekday: number): (LocalDay | null)[][] {
	const cells: (LocalDay | null)[] = Array((weekday(month) - firstWeekday + 7) % 7).fill(null);
	for (let day = 0; day < daysBetween(month, nextMonth(month)); day++) cells.push(addDays(month, day));
	while (cells.length % 7) cells.push(null);
	return Array.from({ length: cells.length / 7 }, (_, row) => cells.slice(row * 7, row * 7 + 7));
}

export class HistoryCalendar {
	readonly today: LocalDay;
	readonly lastMonth: LocalDay;
	readonly #days = new Map<LocalDay, LogEntry[]>();

	constructor(entries: readonly LogEntry[], now: number, timeZone: string) {
		this.today = dayOf(now, timeZone);
		let last = this.today;
		for (const entry of entries.toSorted((a, b) => b.occurredAt - a.occurredAt)) {
			const day = this.#days.get(entry.localDay);
			if (day) day.push(entry);
			else this.#days.set(entry.localDay, [entry]);
			if (entry.localDay > last) last = entry.localDay;
		}
		this.lastMonth = monthOf(last);
	}

	/** Newest first. */
	entriesOn(day: LocalDay): readonly LogEntry[] { return this.#days.get(day) ?? []; }

	/** After a flight west, a log can be on a day that has not started here. You can still open that day. */
	canOpen(day: LocalDay): boolean { return day <= this.today || this.#days.has(day); }
	canAdd(day: LocalDay): boolean { return day <= this.today; }

	/** The chosen day, or today if you can no longer open it, for example after you delete its only log. */
	shownDay(chosen: LocalDay | null): LocalDay { return chosen && this.canOpen(chosen) ? chosen : this.today; }

	shownMonth(chosen: LocalDay | null, day: LocalDay): LocalDay {
		const month = chosen ?? monthOf(day);
		return month < this.lastMonth ? month : this.lastMonth;
	}
}
