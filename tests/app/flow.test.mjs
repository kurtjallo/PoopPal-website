// The same checks as LogFlowTests.swift in the iPhone app.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	chooseShape, chooseSize, failed, goBack, previousStep, questionNumber, saved, startCheckIn, startEditing, startPoop, withColor, withSymptoms, withTime,
} from "../../src/app/log/flow.ts";
import { todayCard } from "../../src/app/log/today.ts";
import { timeAt, wallTime } from "../../src/app/model/localDay.ts";
import { checkIn, poop } from "./fakes.mjs";

const noon = 1_798_718_400_000; // 2026-12-31 12:00 UTC
const old = { ...poop({ at: 1_798_675_200_000, symptoms: ["fever"] }), localDay: "2026-12-31", poop: { shape: 6, size: "large", color: "black", colorCause: "medicine" } };
const answered = (flow, shape, size) => chooseSize(chooseShape(flow, shape), size);
const color = (flow, name, now = noon, zone = "UTC") => withColor(flow, name, now, zone);

test("three taps save one log at the current time", () => {
	let flow = startPoop();
	assert.deepEqual([flow.step, questionNumber(flow), previousStep(flow)], ["shape", 1, null]);
	flow = chooseShape(flow, 4);
	assert.deepEqual([flow.step, questionNumber(flow), previousStep(flow)], ["size", 2, "shape"]);
	flow = chooseSize(flow, "medium");
	assert.deepEqual([flow.step, questionNumber(flow), previousStep(flow)], ["color", 3, "size"]);
	const entry = color(flow, "brown");
	assert.deepEqual(entry, { id: entry.id, poop: { shape: 4, size: "medium", color: "brown", colorCause: null }, occurredAt: noon, localDay: "2026-12-31", symptoms: [] });
	flow = saved(flow, entry);
	assert.deepEqual([flow.step, flow.entry, questionNumber(flow), previousStep(flow)], ["done", entry, null, "color"]);
});

test("changes after saving keep the same ID and time", () => {
	let flow = answered(startPoop(), 7, "small");
	flow = saved(flow, color(flow, "brown"));
	const { id } = flow.entry;
	flow = saved(flow, { ...flow.entry, symptoms: ["fever"] });
	flow = goBack(flow);
	assert.equal(flow.step, "color");
	const entry = color(flow, "green", noon + 60_000);
	assert.deepEqual([entry.id, entry.symptoms, entry.poop.color, entry.occurredAt], [id, ["fever"], "green", noon]);
});

test("a failed save keeps the answers and can be retried", () => {
	let flow = answered(startPoop(), 1, "small");
	const entry = color(flow, "brown");
	flow = failed(flow, entry);
	assert.deepEqual([flow.step, flow.entry, flow.savedEntry, flow.failedSaves], ["notSaved", entry, null, 1]);
	flow = failed(flow, entry);
	assert.equal(flow.failedSaves, 2);
	flow = saved(flow, entry);
	assert.deepEqual([flow.step, flow.savedEntry, flow.failedSaves], ["done", entry, 0]);
});

test("the time can move to an earlier day but never to the future", () => {
	const day = 86_400_000;
	assert.equal(withTime(old, noon - day, noon, "UTC").localDay, "2026-12-30");
	assert.equal(withTime(old, noon + 3_600_000, noon, "UTC").occurredAt, noon);
	assert.equal(withTime(old, noon - 43_000_000, noon, "America/New_York").localDay, "2026-12-30");
	assert.equal(withTime(old, noon, noon, "UTC").id, old.id);
	let flow = answered(startPoop(noon - 7 * day), 4, "medium");
	assert.deepEqual([color(flow, "brown").occurredAt, color(flow, "brown").localDay], [noon - 7 * day, "2026-12-24"]);
	assert.equal(withSymptoms(startCheckIn(noon + 60_000), ["fever"], noon, "UTC").occurredAt, noon);
});

test("editing starts with the old answers and keeps what was not asked", () => {
	const flow = startEditing(old);
	assert.deepEqual([flow.step, flow.shape, flow.size, flow.color], ["shape", 6, "large", "black"]);
	assert.deepEqual(color(answered(flow, 7, "large"), "black", noon, "Asia/Tokyo"), { ...old, poop: { ...old.poop, shape: 7 } });
});

test("a new color drops the reason for the old one, but a failed change does not lose it", () => {
	const flow = answered(startEditing(old), 6, "large");
	const red = color(flow, "red");
	assert.equal(red.poop.colorCause, null);
	assert.equal(color(goBack(failed(flow, red)), "black").poop.colorCause, "medicine");
});

test("a check-in saves symptoms without a poop, and can lose its only symptom", () => {
	let flow = startCheckIn();
	assert.deepEqual([previousStep(flow), flow.savedEntry], [null, null]);
	const entry = withSymptoms(flow, ["severe_pain", "vomiting"], noon, "UTC");
	assert.deepEqual([entry.poop, entry.symptoms], [null, ["vomiting", "severe_pain"]]);
	flow = goBack(saved(flow, entry));
	assert.equal(flow.step, "checkIn");
	assert.deepEqual(withSymptoms(flow, [], noon, "UTC"), { ...entry, symptoms: [] });
	assert.equal(startEditing(checkIn()).step, "checkIn");
});

test("a typed time that a clock change skips or repeats still becomes a real time", () => {
	const at = (text, zone) => new Date(timeAt(Date.parse(`${text}Z`), zone)).toISOString();
	assert.equal(at("2026-03-08T02:30:00", "America/New_York"), "2026-03-08T07:30:00.000Z"); // shows as 3:30
	assert.equal(at("2026-11-01T01:30:00", "America/New_York"), "2026-11-01T05:30:00.000Z"); // the first of two
	assert.equal(at("2026-06-01T08:10:00", "Asia/Kolkata"), "2026-06-01T02:40:00.000Z");
	assert.equal(new Date(wallTime(Date.parse("2026-06-01T02:40:00Z"), "Asia/Kolkata")).toISOString(), "2026-06-01T08:10:00.000Z");
});

test("Home counts a poop by its moment here, and not by the day that was saved with it", () => {
	const now = Date.parse("2026-06-10T20:00:00Z");
	const [morning, lateYesterday] = [
		// Logged in Tokyo, where it was already June 11.
		{ ...poop({ at: Date.parse("2026-06-10T16:00:00Z") }), localDay: "2026-06-11" },
		// Logged in Honolulu on June 10 there. In New York it was still June 9, 23:30.
		{ ...poop({ at: Date.parse("2026-06-10T03:30:00Z") }), localDay: "2026-06-10" },
	];
	assert.deepEqual(todayCard([morning, lateYesterday], now, "America/New_York", null), { kind: "poops", poops: [morning] });
	assert.deepEqual(todayCard([lateYesterday], now, "America/New_York", "2026-06-10"), { kind: "notYet" });
	assert.deepEqual(todayCard([lateYesterday], now, "America/New_York", "2026-06-09"), { kind: "question" });
});
