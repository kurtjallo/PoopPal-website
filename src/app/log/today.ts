// What Home shows about today. Mirrors Today/TodayCard.swift.
import { type LocalDay, dayOf } from "../model/localDay.ts";
import type { LogEntry } from "../model/logEntry.ts";

export type TodayCard =
	| { readonly kind: "question" }
	/** You tapped "Not yet" today. */
	| { readonly kind: "notYet" }
	/** Newest first. */
	| { readonly kind: "poops"; readonly poops: readonly LogEntry[] };

/**
 * A poop counts as today when its moment falls on the current calendar day in `timeZone`.
 * The stored `localDay` is ignored, because after a flight it can be a day that is not today here.
 * The server uses the same rule for friends, so both show the same count.
 */
export function todayCard(entries: readonly LogEntry[], now: number, timeZone: string, notYetDay: LocalDay | null): TodayCard {
	const today = dayOf(now, timeZone);
	const poops = entries.filter((entry) => entry.poop && dayOf(entry.occurredAt, timeZone) === today).sort((a, b) => b.occurredAt - a.occurredAt);
	return poops.length ? { kind: "poops", poops } : { kind: notYetDay === today ? "notYet" : "question" };
}
