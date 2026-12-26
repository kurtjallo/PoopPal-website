// The answers and the current screen while someone logs a poop or a check-in. Mirrors LogFlow/LogFlow.swift.
// Each function returns a new flow. A step that saves returns the entry, and the caller reports back with `saved` or `failed`.
import { dayOf } from "../model/localDay.ts";
import { type LogEntry, type StoolColor, type StoolShape, type StoolSize, type Symptom, inOrder, newEntry } from "../model/logEntry.ts";

export type Step = "shape" | "size" | "color" | "checkIn" | "notSaved" | "done";

export interface LogFlow {
	readonly step: Step;
	readonly shape: StoolShape | null;
	readonly size: StoolSize | null;
	readonly color: StoolColor | null;
	/** The last entry we tried to save, or the entry being edited. Later changes keep its ID. */
	readonly entry: LogEntry | null;
	/** What storage holds now. It differs from `entry` after a failed save. */
	readonly savedEntry: LogEntry | null;
	readonly failedSaves: number;
	readonly isEditing: boolean;
	/** When a new log happened. Null means the moment you save it. */
	readonly newLogTime: number | null;
}

const empty = { shape: null, size: null, color: null, entry: null, savedEntry: null, failedSaves: 0, isEditing: false, newLogTime: null };

export const startPoop = (at: number | null = null): LogFlow => ({ ...empty, step: "shape", newLogTime: at });
export const startCheckIn = (at: number | null = null): LogFlow => ({ ...empty, step: "checkIn", newLogTime: at });
export const startEditing = (entry: LogEntry): LogFlow => ({
	...empty, step: entry.poop ? "shape" : "checkIn", isEditing: true, entry, savedEntry: entry,
	shape: entry.poop?.shape ?? null, size: entry.poop?.size ?? null, color: entry.poop?.color ?? null,
});

export const chooseShape = (flow: LogFlow, shape: StoolShape): LogFlow => ({ ...flow, shape, step: "size" });
export const chooseSize = (flow: LogFlow, size: StoolSize): LogFlow => ({ ...flow, size, step: "color" });

const timeOf = (flow: LogFlow, now: number) => Math.min(flow.newLogTime ?? now, now);

/** The entry to save after the last question. */
export function withColor(flow: LogFlow, color: StoolColor, now: number, timeZone: string): LogEntry {
	// A cause explains one color, so a new color needs a new answer.
	const sameColor = [flow.entry, flow.savedEntry].find((entry) => entry?.poop?.color === color);
	const poop = { shape: flow.shape!, size: flow.size!, color, colorCause: sameColor?.poop?.colorCause ?? null };
	return flow.entry ? { ...flow.entry, poop } : newEntry(poop, timeOf(flow, now), timeZone);
}

export const withSymptoms = (flow: LogFlow, symptoms: Iterable<Symptom>, now: number, timeZone: string): LogEntry =>
	flow.entry ? { ...flow.entry, symptoms: inOrder(symptoms) } : newEntry(null, timeOf(flow, now), timeZone, symptoms);

/** Never in the future. */
export function withTime(entry: LogEntry, time: number, now: number, timeZone: string): LogEntry {
	const occurredAt = Math.min(time, now);
	return { ...entry, occurredAt, localDay: dayOf(occurredAt, timeZone) };
}

export const saved = (flow: LogFlow, entry: LogEntry): LogFlow =>
	({ ...flow, color: entry.poop?.color ?? null, entry, savedEntry: entry, failedSaves: 0, step: "done" });
export const failed = (flow: LogFlow, entry: LogEntry): LogFlow =>
	({ ...flow, color: entry.poop?.color ?? null, entry, failedSaves: flow.failedSaves + 1, step: "notSaved" });

export function previousStep({ step, entry }: LogFlow): Step | null {
	switch (step) {
		case "shape":
		case "checkIn": return null;
		case "size": return "shape";
		case "color": return "size";
		case "notSaved":
		case "done": return entry?.poop ? "color" : "checkIn";
	}
}

export const goBack = (flow: LogFlow): LogFlow => ({ ...flow, step: previousStep(flow) ?? flow.step });

/** Which of the three questions is on screen, starting at 1. */
export const questionNumber = ({ step }: LogFlow): number | null => ({ shape: 1, size: 2, color: 3 } as Partial<Record<Step, number>>)[step] ?? null;
