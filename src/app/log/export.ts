// The whole log as a spreadsheet file (CSV), newest first. Mirrors Settings/LogExport.swift.
// Every cell comes from a fixed list or is a date, so no cell can hold a formula. Quote any free text that is added later.
import { wallTime } from "../model/localDay.ts";
import type { LogEntry } from "../model/logEntry.ts";
import { shapeNames } from "../model/names.ts";

export function csvOf(entries: readonly LogEntry[], timeZone: string): string {
	const time = (at: number, zone: string) => new Date(wallTime(at, zone)).toISOString().slice(0, 19).replace("T", " ");
	// Only a log from an older version or from the iPhone app has these.
	const hasCauses = entries.some(({ poop }) => poop?.colorCause);
	const hasSymptoms = entries.some(({ symptoms }) => symptoms.length > 0);
	const hasPeriod = entries.some(({ isOnPeriod }) => isOnPeriod);
	const header = ["Day", `Time (${timeZone})`, "Time (UTC)", "Kind", "Shape type (1-7)", "Shape", "Size", "Color", ...(hasCauses ? ["Color cause"] : []), ...(hasSymptoms ? ["Symptoms"] : []), ...(hasPeriod ? ["On period"] : [])];
	const rows = entries.map(({ poop, occurredAt, localDay, symptoms, isOnPeriod }) => [
		localDay, time(occurredAt, timeZone), time(occurredAt, "UTC"), poop ? "poop" : "check-in",
		poop?.shape ?? "", poop ? shapeNames[poop.shape].toLowerCase() : "", poop?.size ?? "", poop?.color ?? "",
		...(hasCauses ? [poop?.colorCause ?? ""] : []), ...(hasSymptoms ? [symptoms.map((symptom) => symptom.replaceAll("_", " ")).sort().join("; ")] : []),
		...(hasPeriod ? [isOnPeriod ? "yes" : ""] : []),
	]);
	return [header, ...rows].map((row) => `${row.join(",")}\r\n`).join("");
}
