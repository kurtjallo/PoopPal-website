// One log as words. Mirrors the end of LogFlow/ResultPages.swift.
import { listOf } from "../model/dates.ts";
import type { LogEntry } from "../model/logEntry.ts";
import { poopWords, symptomNames } from "../model/names.ts";

/** Such as "Smooth snake, medium, brown", with any symptoms and the period on the next lines. */
export function summaryOf({ poop, symptoms, isOnPeriod }: LogEntry, locale: string): string {
	const list = listOf(symptoms.map((symptom) => symptomNames[symptom].toLowerCase()), locale);
	const last = list ? list[0].toUpperCase() + list.slice(1) : poop || isOnPeriod ? null : "No symptoms";
	return [poop && poopWords(poop), last, isOnPeriod && "On my period"].filter(Boolean).join("\n");
}

/** False for a red or black poop, and for a log with symptoms from an older version. The character then stays away. */
export const entryAllowsMascot = ({ poop, symptoms }: LogEntry): boolean =>
	poop !== null && symptoms.length === 0 && poop.colorCause === null && poop.color !== "red" && poop.color !== "black";
