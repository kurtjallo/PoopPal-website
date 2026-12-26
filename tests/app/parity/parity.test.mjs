// The web app must give the same answers as the iPhone app. answers.json holds the iPhone's own answers. See generate.swift.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cleanCode, cleanEmail, cleanName, isPasswordAllowed, passwordRule } from "../../../src/app/account/names.ts";
import { FriendWords, levelExample, levelNotes, levelTitles, shareLevels } from "../../../src/app/friends/friend.ts";
import { openInvite } from "../../../src/app/friends/invite.ts";
import { answering, colorAnswers, colorQuestion } from "../../../src/app/health/facts.ts";
import { logResult, resultNeedsAnAdult } from "../../../src/app/health/logResult.ts";
import { allowsMascot, checkHealth, healthRules, needsAnAdult } from "../../../src/app/health/rules.ts";
import { HistoryCalendar, monthOf, nextMonth, previousMonth, weeksOf } from "../../../src/app/log/calendar.ts";
import { csvOf } from "../../../src/app/log/export.ts";
import { headline, summarize } from "../../../src/app/log/patterns.ts";
import { todayCard } from "../../../src/app/log/today.ts";
import { entryAllowsMascot, summaryOf } from "../../../src/app/log/words.ts";
import { clockTime, dateAndTime, longDay, monthAndYear, monthName, relativeTime, shortDay } from "../../../src/app/model/dates.ts";
import { addDays, dayOf, daysBetween, noon, parseDay, weekday } from "../../../src/app/model/localDay.ts";
import { colorCauses, colors, parseEntry, shapes, sizes, symptoms, toRow } from "../../../src/app/model/logEntry.ts";
import { colorNames, shapeDescriptions, shapeNames, sizeNames, symptomNames } from "../../../src/app/model/names.ts";
import { nameNotAllowed } from "../../../src/app/words.ts";

const answers = JSON.parse(readFileSync(new URL("answers.json", import.meta.url), "utf8"));
const locale = "en-US";

let lastID = 0;
const long = ([occurredAt, localDay, chosen, shape, size, color, cause]) => ({
	// Later entries get a higher ID, as in the Swift code, where the order of the list decides.
	id: `00000000-0000-4000-8000-${String(++lastID).padStart(12, "0")}`,
	occurredAt, localDay, symptoms: chosen.map((index) => symptoms[index]),
	poop: shape === undefined ? null : { shape, size: sizes[size], color: colors[color], colorCause: colorCauses[cause] ?? null },
});
const short = ({ occurredAt, localDay, symptoms: chosen, poop }) => [
	occurredAt, localDay, chosen.map((symptom) => symptoms.indexOf(symptom)),
	...(poop ? [poop.shape, sizes.indexOf(poop.size), colors.indexOf(poop.color), colorCauses.indexOf(poop.colorCause)] : []),
];
const adviceOf = (advice) => advice.map(({ id, messages }) => [id, messages.map((message) => healthRules.find((rule) => rule.id === id).messages.indexOf(message))]);
const pairs = (tallies) => tallies.map(({ choice, poops }) => [choice, poops]);

test("the health messages and every other fixed word are the same", () => {
	const { words } = answers;
	assert.deepEqual(healthRules.map(({ id, topic, urgency, messages }) => ({
		id, topic, urgency, messages: messages.map(({ logged, says, source, symptom }) => [logged, says, source.name, source.topic, source.url, symptom ?? null]),
	})), words.rules);
	assert.deepEqual(shapes.map((shape) => [shapeNames[shape], shapeDescriptions[shape]]), words.shapes);
	assert.deepEqual(sizes.map((size) => [size, sizeNames[size]]), words.sizes);
	assert.deepEqual(colors.map((color) => [color, colorNames[color]]), words.colors);
	assert.deepEqual([...colorCauses], words.causes);
	assert.deepEqual(symptoms.map((symptom) => [symptom, symptomNames[symptom]]), words.symptoms);
	assert.deepEqual([colorAnswers.red, colorAnswers.black], words.answers);
	assert.equal(nameNotAllowed, words.notAllowed);
	assert.deepEqual(shareLevels.map((level) => [level, levelTitles[level], levelExample(level, locale), levelNotes[level]]), answers.typed.levels);
});

test(`health messages, results, patterns, calendar, and today are the same for ${answers.logs.length} logs`, () => {
	const seen = new Set();
	for (const asked of answers.logs) {
		const { now, zone, loggedEveryPoop } = asked;
		const entries = asked.entries.map(long);
		const index = (id) => entries.findIndex((entry) => entry.id === id);
		const check = checkHealth(entries, now, zone, loggedEveryPoop);
		const summary = summarize(entries, now, zone);
		const calendar = new HistoryCalendar(entries, now, zone);
		const chosen = asked.calendar[0];
		const shown = calendar.shownDay(chosen);
		const today = todayCard(entries, now, zone, asked.notYet);
		const actual = {
			now, zone, loggedEveryPoop, entries: asked.entries,
			advice: adviceOf(check.advice), mascot: allowsMascot(check), adult: needsAnAdult(check),
			questions: check.questions.map((question) => question.kind === "color" ? [question.question, index(question.entryID)] : "loggedEveryPoop"),
			results: asked.results.map(([at]) => {
				const result = logResult(entries[at], entries, now, zone, loggedEveryPoop);
				return result.kind === "celebrate" ? [at] : [at, adviceOf(result.advice), result.question, resultNeedsAnAdult(result)];
			}),
			rhythm: [summary.rhythm.kind, summary.rhythm.count], headline: headline(summary.rhythm),
			lastDay: summary.lastDay ? shortDay(summary.lastDay, locale) : "Today",
			days: [summary.days[0].firstDay, summary.days.map(({ poops }) => poops)],
			weeks: [summary.weeks[0].firstDay, summary.weeks.map(({ poops }) => poops)],
			shapes: pairs(summary.shapes), sizes: pairs(summary.sizes), colors: pairs(summary.colors),
			calendar: [
				chosen, shown, calendar.shownMonth(monthOf(chosen), shown), calendar.lastMonth,
				calendar.canOpen(chosen), calendar.canAdd(chosen), calendar.entriesOn(shown).map(({ id }) => index(id)),
			],
			notYet: asked.notYet, today: today.kind === "poops" ? today.poops.map(({ id }) => index(id)) : today.kind,
		};
		assert.deepEqual(actual, asked);
		for (const [id] of actual.advice) seen.add(id);
		seen.add(actual.rhythm[0]);
	}
	// A comparison proves nothing about a rule that never matched.
	assert.deepEqual([...seen].sort(), [...healthRules.map(({ id }) => id), "needsMorePoops", "needsMoreDays", "timesADay", "everyDays"].sort());
});

test(`calendar days are the same at ${answers.days.length} moments, with every clock change`, () => {
	for (const asked of answers.days) {
		const [moment, zone, , , , other] = asked;
		const day = dayOf(moment, zone);
		assert.deepEqual([moment, zone, day, noon(day, zone), weekday(day), addDays(day, daysBetween(day, other)), daysBetween(day, other)], asked);
	}
	for (const [text, day] of answers.parsedDays) assert.equal(parseDay(text), day);
});

test("months and dates look the same", () => {
	answers.months.forEach((asked, index) => {
		const [month, firstWeekday] = asked;
		const day = addDays(month, index);
		assert.deepEqual([
			month, firstWeekday, previousMonth(month), nextMonth(month), weeksOf(month, firstWeekday),
			monthAndYear(month, locale), monthName(month, locale), longDay(day, locale), shortDay(day, locale),
		], asked);
	});
	const [near, far] = answers.relative;
	const zone = "America/New_York"; // as in generate.sh
	const today = Date.parse("2026-06-10T04:00:00Z"); // midnight there
	for (const [offset, minutes, text] of near) {
		assert.equal(relativeTime(today + offset * 86_400_000 + minutes * 60_000, today + 43_200_000, zone, locale), text);
	}
	for (const asked of far) {
		const [moment] = asked;
		const both = dateAndTime(moment, zone, locale);
		assert.deepEqual([moment, relativeTime(moment, today, zone, locale), both, both, clockTime(moment, zone, locale)], asked);
	}
});

test("the words about friends are the same", () => {
	for (const asked of answers.friends) {
		const [now, loadedAt, zone, question] = asked;
		const sharing = question === "nothing" ? { kind: "nothing" }
			: typeof question === "boolean" ? { kind: "yesNo", poopedToday: question }
			: { kind: "times", poops: question[0].map((at) => ({ at, details: null })), last: question[1] };
		const words = new FriendWords(now, loadedAt, zone, locale);
		const card = words.countAndTimes(sharing);
		assert.deepEqual([now, loadedAt, zone, question, words.summary(sharing), card && [card.count, card.times], words.lastTime(sharing), words.time(loadedAt)], asked);
	}
});

test("names, emails, codes, passwords, and invite codes are cleaned and refused the same way", () => {
	for (const [text, name] of answers.names) assert.equal(cleanName(text), name, JSON.stringify(text));
	for (const [text, email] of answers.typed.emails) assert.equal(cleanEmail(text), email, JSON.stringify(text));
	for (const [text, code] of answers.typed.codes) assert.equal(cleanCode(text), code, JSON.stringify(text));
	for (const [text, isAllowed, rule] of answers.typed.passwords) assert.deepEqual([isPasswordAllowed(text), passwordRule(text)], [isAllowed, rule], text);
	for (const [code, works] of answers.typed.invites) assert.equal(openInvite(encodeURI(decodeURI(code))).kind === "code", works, code);
});

test("the exported file is the same, byte for byte", () => {
	for (const [zone, entries, csv] of answers.exports) assert.equal(csvOf(entries.map(long), zone), csv);
});

test("one log has the same words, and an answer changes it the same way", () => {
	for (const [entry, words, mascot, changed] of answers.summaries) {
		const log = long(entry);
		assert.equal(summaryOf(log, locale), words);
		assert.equal(entryAllowsMascot(log), mascot);
		const question = colorQuestion(log);
		assert.deepEqual(question ? colorAnswers[question].map((answer) => [answer, short(answering(log, answer))]) : [], changed);
	}
});

test("the server gets the same row, and a row turns back into the same log", () => {
	for (const [entry, id, text] of answers.rows) {
		const log = { ...long(entry), id };
		const row = JSON.parse(text);
		// iOS writes IDs in capitals. For Postgres, both are the same.
		const { owner_id, ...expected } = { ...row, id: row.id.toLowerCase() };
		assert.equal(owner_id.toLowerCase(), id);
		assert.deepEqual(toRow(log), expected);
		assert.deepEqual(parseEntry(row), log);
	}
});
