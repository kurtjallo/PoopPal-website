// The conditions that the rows of the rules table combine. Mirrors Health/HealthFacts.swift and Health/ColorQuestion.swift.
import { DAY, type LocalDay, addDays, dayOf } from "../model/localDay.ts";
import { type LogEntry, type Symptom, inOrder } from "../model/logEntry.ts";

const has = (entry: LogEntry, symptoms: readonly Symptom[]) => entry.symptoms.some((symptom) => symptoms.includes(symptom));
const isRedOrBlack = (entry: LogEntry) => entry.poop?.color === "red" || entry.poop?.color === "black";

export const isLoose = (entry: LogEntry) => entry.poop?.shape === 6 || entry.poop?.shape === 7;
export const isHard = (entry: LogEntry) => entry.poop?.shape === 1 || entry.poop?.shape === 2;
const hasLoggedBloodSign = (entry: LogEntry) => has(entry, ["visible_blood", "tarry"]);
/** A logged symptom, or a red or black color with the answer "I don't know". */
export const hasBloodSign = (entry: LogEntry) => hasLoggedBloodSign(entry) || (isRedOrBlack(entry) && entry.poop?.colorCause === "unknown");
export const hasExplainedColor = (entry: LogEntry) =>
	(entry.poop?.colorCause === "food" || entry.poop?.colorCause === "medicine") && !hasLoggedBloodSign(entry);

/** The question to ask after a red or black log. */
export type ColorQuestion = "red" | "black";
export type ColorAnswer = "blood" | "tarry" | "food" | "medicine" | "unknown";

/** Null when there is nothing to ask, or when the entry already holds an answer. */
export function colorQuestion(entry: LogEntry): ColorQuestion | null {
	if (!entry.poop || entry.poop.colorCause || hasLoggedBloodSign(entry)) return null;
	return entry.poop.color === "red" || entry.poop.color === "black" ? entry.poop.color : null;
}

/** Warning signs come first, because the screen asks for the first answer that fits. */
export const colorAnswers: Record<ColorQuestion, readonly ColorAnswer[]> = {
	red: ["blood", "food", "unknown"],
	black: ["tarry", "medicine", "food", "unknown"],
};

/** Adds the answer to a poop. It never removes a symptom that you logged. */
export function answering(entry: LogEntry, answer: ColorAnswer): LogEntry {
	if (!entry.poop) return entry;
	if (answer === "blood" || answer === "tarry") {
		const symptom = answer === "blood" ? "visible_blood" : "tarry";
		return { ...entry, poop: { ...entry.poop, colorCause: null }, symptoms: inOrder([...entry.symptoms, symptom]) };
	}
	return { ...entry, poop: { ...entry.poop, colorCause: answer } };
}

export type HealthQuestion =
	| { readonly kind: "color"; readonly question: ColorQuestion; readonly entryID: string }
	/** "Did you log every poop?" Pass the answer back as `loggedEveryPoop`. */
	| { readonly kind: "loggedEveryPoop" };

export class HealthFacts {
	/** Oldest first. A log dated after `now` counts as recent, so a late clock cannot hide a warning. */
	readonly #entries: LogEntry[];
	readonly #thisWeek: LogEntry[];
	readonly #recent: LogEntry[];
	readonly #recentStart: number;
	readonly #today: LocalDay;
	readonly #hasFewPoops: boolean;
	readonly #loggedEveryPoop: boolean | null;

	constructor(entries: readonly LogEntry[], now: number, timeZone: string, loggedEveryPoop: boolean | null) {
		const weekStart = now - 7 * DAY;
		this.#recentStart = now - 2 * DAY;
		this.#entries = entries.toSorted((a, b) => a.occurredAt - b.occurredAt);
		this.#thisWeek = this.#entries.filter((entry) => entry.occurredAt >= weekStart);
		this.#recent = this.#entries.filter((entry) => entry.occurredAt >= this.#recentStart);
		this.#today = dayOf(now, timeZone);
		this.#loggedEveryPoop = loggedEveryPoop;
		const hasFullWeekOfHistory = this.#entries.length > 0 && this.#entries[0].occurredAt <= weekStart;
		this.#hasFewPoops = hasFullWeekOfHistory && this.#thisWeek.filter((entry) => entry.poop).length < 3;
	}

	hasRecent(symptoms: readonly Symptom[]) { return this.#recent.some((entry) => has(entry, symptoms)); }
	hasThisWeek(symptoms: readonly Symptom[]) { return this.#thisWeek.some((entry) => has(entry, symptoms)); }

	get hasUnexplainedBloodSign() { return this.#thisWeek.some(hasBloodSign); }

	/** Includes colors that still wait for an answer, because an emergency must not wait for one. */
	get hasPossibleBlood() { return this.hasUnexplainedBloodSign || this.unansweredColors.length > 0; }

	/** Newest first. */
	get unansweredColors(): HealthQuestion[] {
		return this.#thisWeek.toReversed().flatMap((entry) => {
			const question = colorQuestion(entry);
			return question ? [{ kind: "color" as const, question, entryID: entry.id }] : [];
		});
	}

	get hasRecentLoosePoop() { return this.#recent.some(isLoose); }

	get hasSixLoosePoopsInADay() {
		const times = this.#entries.filter(isLoose).map((entry) => entry.occurredAt);
		return times.slice(5).some((sixth, index) => sixth >= this.#recentStart && sixth - times[index] <= DAY);
	}

	/** The third day is today or yesterday, so the advice does not vanish at midnight. */
	get hasLoosePoopsThreeDaysInARow() {
		const days = new Set(this.#entries.filter(isLoose).map((entry) => entry.localDay));
		const yesterday = addDays(this.#today, -1);
		return [...days].some((day) => day >= yesterday && days.has(addDays(day, -1)) && days.has(addDays(day, -2)));
	}

	isMostlyHard(atLeast: number) {
		const hard = this.#thisWeek.filter(isHard).length;
		return hard >= atLeast && hard * 2 > this.#thisWeek.filter((entry) => entry.poop).length;
	}

	get hasConfirmedFewPoops() { return this.#hasFewPoops && this.#loggedEveryPoop === true; }
	get needsLoggedEveryPoopAnswer() { return this.#hasFewPoops && this.#loggedEveryPoop === null && !this.isMostlyHard(2); }

	/** Looks at the latest stretch without a brown poop. A gap of more than 3 days starts a new stretch. */
	get hasUnusualColorForMoreThanThreeDays() {
		let firstDay: LocalDay | null = null;
		let lastDay = this.#today;
		for (const entry of this.#entries.toReversed()) {
			if (!entry.poop || hasExplainedColor(entry)) continue;
			if (entry.poop.color === "brown" || addDays(entry.localDay, 3) < (firstDay ?? this.#today)) break;
			if (firstDay === null) lastDay = entry.localDay;
			firstDay = entry.localDay;
		}
		return firstDay !== null && addDays(firstDay, 3) <= lastDay;
	}
}
