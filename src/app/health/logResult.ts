// What the last screen of the log flow shows for one saved log. Mirrors Health/LogResult.swift.
import { DAY } from "../model/localDay.ts";
import type { LogEntry, Symptom } from "../model/logEntry.ts";
import { type ColorQuestion, HealthFacts, colorQuestion, hasBloodSign, hasExplainedColor, isHard, isLoose } from "./facts.ts";
import {
	type Advice, type RuleID, Urgency, adviceFor, checkHealth, faintOrConfused, healthRules, needsAnAdult,
	seriousAlone, seriousWithConstipation, seriousWithLoosePoop, worthMentioning,
} from "./rules.ts";

export type LogResult =
	| { readonly kind: "celebrate" }
	/** Replaces the celebration. Both parts can be empty, after a harmless answer to the color question. */
	| { readonly kind: "calm"; readonly advice: readonly Advice[]; readonly question: ColorQuestion | null };

/** `entries` is the whole history, with `entry` in it. */
export function logResult(entry: LogEntry, entries: readonly LogEntry[], now: number, timeZone: string, loggedEveryPoop: boolean | null): LogResult {
	const advice = adviceCausedBy(entry, entries, now, timeZone, loggedEveryPoop);
	const isRedOrBlack = entry.poop?.color === "red" || entry.poop?.color === "black";
	return advice.length === 0 && !isRedOrBlack ? { kind: "celebrate" } : { kind: "calm", advice, question: colorQuestion(entry) };
}

export const resultNeedsAnAdult = (result: LogResult): boolean =>
	result.kind === "calm" && (needsAnAdult({ advice: result.advice, questions: [] }) || result.question !== null);

/** Checks every rule and not only the advice on Home. There, an older warning can hide the one that this log causes. */
function adviceCausedBy(entry: LogEntry, entries: readonly LogEntry[], now: number, timeZone: string, loggedEveryPoop: boolean | null): readonly Advice[] {
	if (entry.occurredAt < now - 7 * DAY) return [];
	const facts = new HealthFacts(entries, now, timeZone, loggedEveryPoop);
	const causedByEntry = healthRules.filter((rule) => rule.urgency >= Urgency.soon && rule.applies(facts) && involves(rule.id, entry));
	// The table is in order of urgency, so the first match is the one that must never be missing.
	const mostUrgent = causedByEntry[0];
	if (!mostUrgent) return [];
	const ids = causedByEntry.map(({ id }) => id);
	const shown = checkHealth(entries, now, timeZone, loggedEveryPoop).advice.filter(({ id }) => ids.includes(id));
	return shown.some(({ urgency }) => urgency >= mostUrgent.urgency) ? shown : [adviceFor(mostUrgent, facts), ...shown];
}

/** True when this log is one of the reasons for the advice. */
function involves(id: RuleID, entry: LogEntry): boolean {
	const has = (symptoms: readonly Symptom[]) => entry.symptoms.some((symptom) => symptoms.includes(symptom));
	switch (id) {
		case "bleedingEmergency": return has(faintOrConfused) || hasBloodSign(entry) || colorQuestion(entry) !== null;
		case "bleeding": return hasBloodSign(entry);
		case "looseWithSymptoms": return isLoose(entry) || has(seriousWithLoosePoop);
		case "sixLooseInADay":
		case "looseThreeDays": return isLoose(entry);
		case "constipationWithSymptoms": return isHard(entry) || has(seriousWithConstipation);
		case "constipation": return isHard(entry);
		case "unusualColor": return entry.poop !== null && entry.poop.color !== "brown" && !hasExplainedColor(entry);
		case "seriousSymptom": return has(seriousAlone);
		case "symptomToMention": return has(worthMentioning);
	}
}
