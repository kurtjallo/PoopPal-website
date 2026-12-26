// One thing you logged: a poop, or a check-in that has symptoms only. Mirrors Model/LogEntry.swift.
// The values match the enums in the database, so rows need no translation.
import { type LocalDay, dayOf, parseDay } from "./localDay.ts";

/** Types 1 to 7 of the Bristol Stool Chart. */
export const shapes = [1, 2, 3, 4, 5, 6, 7] as const;
export const sizes = ["small", "medium", "large"] as const;
export const colors = ["brown", "green", "yellow", "red", "black", "pale"] as const;
/** `unknown` means that you answered "I don't know". This is not an explanation, so the health rules still warn. */
export const colorCauses = ["food", "medicine", "unknown"] as const;
/** In the order of the screens. */
export const symptoms = [
	"straining", "unfinished", "tarry", "fever", "vomiting", "dehydration", "faint", "confusion",
	"visible_blood", "mild_pain", "severe_pain", "high_fever", "cannot_pass_gas", "lower_back_pain", "weight_loss",
] as const;

export type StoolShape = (typeof shapes)[number];
export type StoolSize = (typeof sizes)[number];
export type StoolColor = (typeof colors)[number];
export type ColorCause = (typeof colorCauses)[number];
export type Symptom = (typeof symptoms)[number];

export interface Poop {
	readonly shape: StoolShape;
	readonly size: StoolSize;
	readonly color: StoolColor;
	/** Your answer about a red or black color. Null means not answered yet. */
	readonly colorCause: ColorCause | null;
}

export interface LogEntry {
	/** A UUID in lowercase. */
	readonly id: string;
	/** Null for a check-in. */
	readonly poop: Poop | null;
	/** Milliseconds since 1970. */
	readonly occurredAt: number;
	/** The calendar day where you were. It does not change when you travel. */
	readonly localDay: LocalDay;
	/** Each one once, in the order of `symptoms`. */
	readonly symptoms: readonly Symptom[];
	/** You turned on "On my period". Friends never see it. */
	readonly isOnPeriod: boolean;
}

const inOrder = (chosen: Iterable<Symptom>): Symptom[] => {
	const set = new Set(chosen);
	return symptoms.filter((symptom) => set.has(symptom));
};

export const newEntry = (poop: Poop | null, occurredAt: number, timeZone: string): LogEntry =>
	({ id: crypto.randomUUID(), poop, occurredAt, localDay: dayOf(occurredAt, timeZone), symptoms: [], isOnPeriod: false });

/** The ID breaks ties, so entries with the same time keep their order. */
export const newestFirst = (a: LogEntry, b: LogEntry): number =>
	b.occurredAt - a.occurredAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

export const isSameEntry = (a: LogEntry, b: LogEntry): boolean => JSON.stringify(toRow(a)) === JSON.stringify(toRow(b));

/** An entry as this browser and the server store it. The names match the columns of the `entries` table. */
export interface EntryRow {
	id: string;
	kind: "poop" | "check_in";
	occurred_at: string;
	local_day: string;
	shape: number | null;
	size: string | null;
	color: string | null;
	color_cause: string | null;
	symptoms: string[];
	on_period: boolean;
}

/** Empty fields are null. If they were left out, an edit could not clear an old value on the server. */
export const toRow = ({ id, poop, occurredAt, localDay, symptoms, isOnPeriod }: LogEntry): EntryRow => ({
	id,
	kind: poop ? "poop" : "check_in",
	occurred_at: new Date(occurredAt).toISOString(),
	local_day: localDay,
	shape: poop?.shape ?? null,
	size: poop?.size ?? null,
	color: poop?.color ?? null,
	color_cause: poop?.colorCause ?? null,
	symptoms: [...symptoms].sort(),
	on_period: isOnPeriod,
});

const known = <Value>(values: readonly Value[], value: unknown): Value | null => values.includes(value as Value) ? value as Value : null;

export const parseID = (value: unknown): string | null =>
	typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : null;

/** Null if a newer version saved something that this version does not know. */
export function parseEntry(row: unknown): LogEntry | null {
	if (typeof row !== "object" || row === null) return null;
	const { id, kind, occurred_at, local_day, shape, size, color, color_cause, symptoms: chosen, on_period } = row as Record<string, unknown>;
	const entryID = parseID(id);
	const occurredAt = typeof occurred_at === "string" ? Date.parse(occurred_at) : NaN;
	const localDay = parseDay(local_day);
	if (!entryID || Number.isNaN(occurredAt) || !localDay || !Array.isArray(chosen)) return null;
	if (!chosen.every((symptom) => known(symptoms, symptom))) return null;
	// This browser can hold logs from a version that did not know the period.
	const entry = { id: entryID, occurredAt, localDay, symptoms: inOrder(chosen), isOnPeriod: on_period === true };
	if (kind === "check_in") return { ...entry, poop: null };
	const poop = kind === "poop" ? parsePoop(shape, size, color) : null;
	const colorCause = known(colorCauses, color_cause);
	if (!poop || (color_cause != null && !colorCause)) return null;
	return { ...entry, poop: { ...poop, colorCause } };
}

export function parsePoop(shape: unknown, size: unknown, color: unknown): Poop | null {
	const [knownShape, knownSize, knownColor] = [known(shapes, shape), known(sizes, size), known(colors, color)];
	return knownShape && knownSize && knownColor ? { shape: knownShape, size: knownSize, color: knownColor, colorCause: null } : null;
}
