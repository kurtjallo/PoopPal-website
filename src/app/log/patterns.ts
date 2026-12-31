// What your log shows, worked out for one moment in one time zone. Check-ins are never counted as poops.
// The words describe the log and never judge it. Mirrors Patterns/PatternsSummary.swift and PatternsText.swift.
import { type LocalDay, addDays, dayOf, daysBetween } from "../model/localDay.ts";
import { type LogEntry, type StoolColor, type StoolShape, type StoolSize, colors, shapes, sizes } from "../model/logEntry.ts";

export const poopsForRhythm = 10;
const daysForRhythm = 4;
const recentDays = 14;
const daysForComparison = 3;

export type Rhythm =
	| { readonly kind: "needsMorePoops"; readonly count: number }
	/** There are enough poops, but on too few days. One busy day says little about what is usual. */
	| { readonly kind: "needsMoreDays"; readonly count: number }
	| { readonly kind: "timesADay"; readonly count: number }
	/** Always 2 or more. */
	| { readonly kind: "everyDays"; readonly count: number };

export interface Period {
	readonly firstDay: LocalDay;
	/** Null means the whole period is before your first log. Zero means you logged no poop in it. */
	readonly poops: number | null;
}

export interface Tally<Choice> { readonly choice: Choice; readonly poops: number }

export interface DayGroup { readonly days: number; readonly poops: number; readonly commonShape: StoolShape }

/** Days on your period next to your other days. Only days with a poop count, because an empty day can be a missing log. */
export type PeriodComparison =
	| { readonly kind: "needsMoreDays"; readonly onPeriod: number; readonly other: number }
	| { readonly kind: "ready"; readonly onPeriod: DayGroup; readonly other: DayGroup };

export interface PatternsSummary {
	readonly rhythm: Rhythm;
	/** 14 days, oldest first. */
	readonly days: readonly Period[];
	/** 12 blocks of 7 days that end today, oldest first. Calendar weeks would make the current week look low. */
	readonly weeks: readonly Period[];
	/** The day at the right end of both charts. Null means today. */
	readonly lastDay: LocalDay | null;
	/** From the last 30 days, most common first. Choices you did not log are left out. */
	readonly shapes: readonly Tally<StoolShape>[];
	readonly sizes: readonly Tally<StoolSize>[];
	readonly colors: readonly Tally<StoolColor>[];
	/** Null if no log of the last 90 days has "On my period". */
	readonly period: PeriodComparison | null;
}

const countBy = <Item, Key>(items: readonly Item[], key: (item: Item) => Key): Map<Key, number> => {
	const counts = new Map<Key, number>();
	for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
	return counts;
};

/** Equal counts keep the order of the log questions. */
function tally<Choice>(choices: readonly Choice[], logged: Choice[]): Tally<Choice>[] {
	const counts = countBy(logged, (choice) => choice);
	return choices.flatMap((choice) => counts.has(choice) ? [{ choice, poops: counts.get(choice)! }] : []).sort((a, b) => b.poops - a.poops);
}

/** One log with "On my period" is enough for its whole day. */
function comparePeriod(entries: readonly LogEntry[]): PeriodComparison | null {
	const periodDays = new Set(entries.filter((entry) => entry.isOnPeriod).map((entry) => entry.localDay));
	if (periodDays.size === 0) return null;
	const group = (isPeriod: boolean): DayGroup | null => {
		const poops = entries.filter((entry) => entry.poop && periodDays.has(entry.localDay) === isPeriod);
		if (poops.length === 0) return null;
		return { days: new Set(poops.map((entry) => entry.localDay)).size, poops: poops.length, commonShape: tally(shapes, poops.map((entry) => entry.poop!.shape))[0].choice };
	};
	const [onPeriod, other] = [group(true), group(false)];
	if (onPeriod && other && Math.min(onPeriod.days, other.days) >= daysForComparison) return { kind: "ready", onPeriod, other };
	const missing = (group: DayGroup | null) => Math.max(0, daysForComparison - (group?.days ?? 0));
	return { kind: "needsMoreDays", onPeriod: missing(onPeriod), other: missing(other) };
}

export function summarize(entries: readonly LogEntry[], now: number, timeZone: string): PatternsSummary {
	const past = entries.filter((entry) => entry.occurredAt <= now);
	const poops = past.filter((entry) => entry.poop).sort((a, b) => a.occurredAt - b.occurredAt);

	// After a flight west, your newest log can be on a later calendar day than today.
	const today = dayOf(now, timeZone);
	const loggedDays = past.map((entry) => entry.localDay).sort();
	const newest = loggedDays.at(-1);
	const lastDay = newest && newest > today ? newest : today;
	const firstLog = loggedDays[0];
	const poopsByDay = countBy(poops, (entry) => entry.localDay);

	const periods = (count: number, length: number): Period[] => Array.from({ length: count }, (_, index) => {
		const end = addDays(lastDay, -(count - 1 - index) * length);
		const firstDay = addDays(end, 1 - length);
		if (!firstLog || firstLog > end) return { firstDay, poops: null };
		let total = 0;
		for (let day = 0; day < length; day++) total += poopsByDay.get(addDays(firstDay, day)) ?? 0;
		return { firstDay, poops: total };
	});

	const monthStart = addDays(lastDay, -29);
	const month = poops.filter((entry) => entry.localDay >= monthStart).map((entry) => entry.poop!);

	return {
		rhythm: rhythmOf(poops),
		days: periods(14, 1),
		weeks: periods(12, 7),
		lastDay: lastDay === today ? null : lastDay,
		shapes: tally(shapes, month.map((poop) => poop.shape)),
		sizes: tally(sizes, month.map((poop) => poop.size)),
		colors: tally(colors, month.map((poop) => poop.color)),
		period: comparePeriod(past.filter((entry) => entry.localDay >= addDays(lastDay, -89))),
	};
}

/**
 * Uses the last days that have a poop, and medians, so one busy day or one long break does not decide it.
 * Days without a poop count only through the time between days, because the app cannot know if an empty day was a missing log.
 */
function rhythmOf(poops: readonly LogEntry[]): Rhythm {
	if (poops.length < poopsForRhythm) return { kind: "needsMorePoops", count: poopsForRhythm - poops.length };
	const days = [...countBy(poops, (entry) => entry.localDay)].sort(([a], [b]) => a < b ? -1 : 1).slice(-recentDays);
	if (days.length < daysForRhythm) return { kind: "needsMoreDays", count: daysForRhythm - days.length };
	const between = median(days.slice(1).map(([day], index) => daysBetween(days[index][0], day)));
	return between > 1 ? { kind: "everyDays", count: between } : { kind: "timesADay", count: median(days.map(([, count]) => count)) };
}

/** Rounded to a whole number, with halves rounded up. */
function median(values: number[]): number {
	const sorted = values.toSorted((a, b) => a - b);
	return Math.floor((sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)] + 1) / 2);
}

/** The important words come last, so a screen can show them larger. */
export function headlineParts({ kind, count }: Rhythm): { lead: string; main: string } {
	switch (kind) {
		case "needsMorePoops": return { lead: "Your rhythm shows after", main: `${count} more ${count === 1 ? "poop" : "poops"}` };
		case "needsMoreDays": return { lead: "Your rhythm shows after", main: `poops on ${count} more ${count === 1 ? "day" : "days"}` };
		case "timesADay": return { lead: "You usually go", main: count === 1 ? "about once a day" : count === 2 ? "about twice a day" : `about ${count} times a day` };
		case "everyDays": return { lead: "You usually go", main: `about every ${count} days` };
	}
}

export const headline = (rhythm: Rhythm): string => Object.values(headlineParts(rhythm)).join(" ");

/** Such as "Shows after a poop on 2 more period days and 1 other day". */
export function periodHint(onPeriod: number, other: number): string {
	const parts = [
		onPeriod > 0 && `${onPeriod} more period ${onPeriod === 1 ? "day" : "days"}`,
		other > 0 && `${other} other ${other === 1 ? "day" : "days"}`,
	].filter(Boolean);
	return `Shows after a poop on ${parts.join(" and ")}.`;
}

/** Poops a day, such as "1.5". Always one digit, rounded half up, as in the iPhone app. */
export function averageOf({ poops, days }: DayGroup): string {
	const tenths = Math.floor((poops * 20 + days) / (days * 2));
	return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

export const poopCount = (count: number): string => count === 1 ? "1 poop" : `${count} poops`;
