// The whole log as a spreadsheet file (CSV), newest first. Mirrors Settings/LogExport.swift.
// Every cell comes from a fixed list or is a date, so no cell can hold a formula. Quote any free text that is added later.
import { wallTime } from "../model/localDay.ts";
import type { LogEntry } from "../model/logEntry.ts";
import { shapeNames } from "../model/names.ts";

export function csvOf(entries: readonly LogEntry[], timeZone: string): string {
	const time = (at: number, zone: string) => new Date(wallTime(at, zone)).toISOString().slice(0, 19).replace("T", " ");
	const header = ["Day", `Time (${timeZone})`, "Time (UTC)", "Kind", "Shape type (1-7)", "Shape", "Size", "Color", "Color cause", "Symptoms"];
	const rows = entries.map(({ poop, occurredAt, localDay, symptoms }) => [
		localDay, time(occurredAt, timeZone), time(occurredAt, "UTC"), poop ? "poop" : "check-in",
		poop?.shape ?? "", poop ? shapeNames[poop.shape].toLowerCase() : "", poop?.size ?? "", poop?.color ?? "", poop?.colorCause ?? "",
		symptoms.map((symptom) => symptom.replaceAll("_", " ")).sort().join("; "),
	]);
	return [header, ...rows].map((row) => `${row.join(",")}\r\n`).join("");
}
