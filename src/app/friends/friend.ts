// What a friend shares, and the words for it. Mirrors Friends/Friend.swift and the row of Friends/FriendServer.swift.
import { clockTime, shortDay } from "../model/dates.ts";
import { DAY, HOUR, addDays, dayOf } from "../model/localDay.ts";
import { type Poop, parseID, parsePoop } from "../model/logEntry.ts";

/** How much one friend can see. Each level includes the levels before it. */
export const shareLevels = ["off", "yes_no", "times", "details"] as const;
export type ShareLevel = (typeof shareLevels)[number];

export interface SharedPoop {
	readonly at: number;
	/** Only from friends who share details. */
	readonly details: Poop | null;
}

/** What a friend lets you see. Someone who paused looks the same as someone who switched you off. */
export type Sharing =
	| { readonly kind: "nothing" }
	| { readonly kind: "yesNo"; readonly poopedToday: boolean }
	/** Oldest first. `last` can be from an earlier day. */
	| { readonly kind: "times"; readonly poops: readonly SharedPoop[]; readonly last: number | null };

export interface Friend {
	readonly id: string;
	readonly name: string;
	/** What you share with them. */
	readonly myLevel: ShareLevel;
	readonly sharing: Sharing;
}

/** A row of `friends_today()`. Null if a newer server sends something that this version does not know. */
export function parseFriend(row: Record<string, unknown>): Friend | null {
	const id = parseID(row.friend_id);
	const myLevel = shareLevels.find((level) => level === row.my_level);
	if (!id || typeof row.display_name !== "string" || !myLevel) return null;
	return { id, name: row.display_name, myLevel, sharing: parseSharing(row) };
}

function parseSharing({ pooped_today, poops_today, last_pooped_at }: Record<string, unknown>): Sharing {
	if (typeof pooped_today !== "boolean") return { kind: "nothing" };
	if (!Array.isArray(poops_today)) return { kind: "yesNo", poopedToday: pooped_today };
	return {
		kind: "times",
		poops: poops_today.map(({ at, shape, size, color }) => ({ at: Date.parse(at), details: parsePoop(shape, size, color) })),
		last: typeof last_pooped_at === "string" ? Date.parse(last_pooped_at) : null,
	};
}

/** Such as "2 times", for a page that lists each time below it. */
export const timesCount = (poops: readonly SharedPoop[]): string => `${poops.length} ${poops.length === 1 ? "time" : "times"}`;

/**
 * Turns what a friend shares into words. Times are in this device's time zone.
 * "Today" is the friend's day, so one of today's times can fall on another day here.
 */
export class FriendWords {
	readonly #now: number;
	readonly #timeZone: string;
	readonly #locale: string;
	readonly #isFromToday: boolean;

	/** `loadedAt` is when the server gave the answer. */
	constructor(now: number, loadedAt: number, timeZone: string, locale: string) {
		this.#now = now;
		this.#timeZone = timeZone;
		this.#locale = locale;
		this.#isFromToday = this.#isToday(loadedAt);
	}

	summary(sharing: Sharing): string {
		if (sharing.kind === "nothing") return "Not sharing";
		if (sharing.kind === "yesNo" && sharing.poopedToday) return this.#isFromToday ? "Pooped today" : "Pooped before the last update";
		if (sharing.kind === "yesNo" || sharing.poops.length === 0) return this.#isFromToday ? "Nothing logged yet" : "Nothing logged at the last update";
		return `${timesCount(sharing.poops)}: ${this.#times(sharing.poops)}`;
	}

	/** For a card that shows the count on its own, such as "2×". */
	countAndTimes(sharing: Sharing): { count: string; times: string } | null {
		if (sharing.kind !== "times" || sharing.poops.length === 0) return null;
		return { count: `${sharing.poops.length}×`, times: this.#times(sharing.poops) };
	}

	/** The last poop from before today, if the friend shares it. */
	lastTime(sharing: Sharing): string | null {
		if (sharing.kind !== "times" || sharing.poops.length > 0 || sharing.last === null) return null;
		return `Last time: ${this.#isToday(sharing.last) ? "today at " : ""}${this.time(sharing.last)}`;
	}

	/** Leaves out the day when it is today. */
	time(at: number): string {
		const time = clockTime(at, this.#timeZone, this.#locale);
		if (this.#isToday(at)) return time;
		const day = dayOf(at, this.#timeZone);
		if (addDays(day, 1) === dayOf(this.#now, this.#timeZone)) return `yesterday at ${time}`;
		return `${shortDay(day, this.#locale)} at ${time}`;
	}

	#times(poops: readonly SharedPoop[]): string { return poops.map(({ at }) => this.time(at)).join(", "); }
	#isToday(at: number): boolean { return dayOf(at, this.#timeZone) === dayOf(this.#now, this.#timeZone); }
}

export const levelTitles: Record<ShareLevel, string> = { off: "Nothing", yes_no: "Yes or no", times: "Times", details: "Times and details" };

export const levelNotes: Record<ShareLevel, string | null> = {
	off: null,
	yes_no: "They do not see how many or when.",
	times: "If there are none today, they see the time of your last poop.",
	details: "They also see the shape, size, and color of each poop today. If there are none today, they see the time of your last poop.",
};

/** What a friend would see on a day with poops at 8:10 AM and 1:45 PM. */
export function levelExample(level: ShareLevel, locale: string): string {
	const poops = [8 * HOUR + HOUR / 6, 13.75 * HOUR].map((at) => ({ at: DAY + at, details: null }));
	const words = new FriendWords(DAY, DAY, "UTC", locale);
	switch (level) {
		case "off": return words.summary({ kind: "nothing" });
		case "yes_no": return words.summary({ kind: "yesNo", poopedToday: true });
		default: return words.summary({ kind: "times", poops, last: poops[1].at });
	}
}
