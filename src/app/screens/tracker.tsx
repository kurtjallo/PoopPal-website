// The past: a month calendar, your usual rhythm, and the logs of the chosen day. Mirrors History/TrackerView.swift and MonthGrid.swift.
import { useState } from "preact/hooks";
import { useApp } from "../context.ts";
import { HistoryCalendar, nextMonth, previousMonth, weeksOf } from "../log/calendar.ts";
import { headlineParts, poopCount, summarize } from "../log/patterns.ts";
import { summaryOf } from "../log/words.ts";
import { longDay, monthAndYear, monthName, relativeTime } from "../model/dates.ts";
import { type LocalDay, addDays, dayNumber } from "../model/localDay.ts";
import type { LogEntry } from "../model/logEntry.ts";
import { firstWeekday } from "../locale.ts";
import { PoopSwirl } from "../ui/art.tsx";
import { Chevron, EntryRow } from "../ui/cards.tsx";
import { Alert, Confirm } from "../ui/dialog.tsx";
import { useNow } from "../ui/hooks.ts";
import { Icon } from "../ui/icons.tsx";

/** What the person chose here. It stays when they visit another tab. */
export interface TrackerPlace {
	/** Null follows today, also after midnight. */
	readonly day: LocalDay | null;
	/** Null follows the day. */
	readonly month: LocalDay | null;
}

export function Tracker({ place, setPlace }: { place: TrackerPlace; setPlace: (place: TrackerPlace) => void }) {
	const { store, timeZone, locale } = useApp();
	const now = useNow();
	const [toDelete, setToDelete] = useState<LogEntry | null>(null);
	const [hasFailed, setFailed] = useState(false);

	const calendar = new HistoryCalendar(store.entries, now, timeZone);
	const day = calendar.shownDay(place.day);
	const { lead, main } = headlineParts(summarize(store.entries, now, timeZone).rhythm);
	return (
		<div class="page yellow">
			<header class="plain-header"><h1 class="large-title tab-title">Tracker</h1></header>
			<div class="column tracker">
				<div class="tracker-month">
					<MonthGrid calendar={calendar} month={calendar.shownMonth(place.month, day)} setMonth={(month) => setPlace({ ...place, month })}
						selected={day} select={(day) => setPlace({ ...place, day: day === calendar.today ? null : day })} />
					{/* The usual rhythm in one line. The charts are behind it. */}
					<a class="card button sun rhythm" href="#/tracker/patterns"><span class="grow">{lead} <strong class="screen-title">{main}</strong></span><Chevron /></a>
				</div>
				<DayLogs day={day} calendar={calendar} onDelete={setToDelete} />
			</div>
			{toDelete && (
				<Confirm title="Delete this log?" text={`${relativeTime(toDelete.occurredAt, now, timeZone, locale)}\n${summaryOf(toDelete, locale)}\n\nYou cannot undo this.`}
					choices={[{ title: "Delete", isDestructive: true, run: () => { store.delete(toDelete.id).catch(() => setFailed(true)); } }]} onCancel={() => setToDelete(null)} />
			)}
			{hasFailed && <Alert title="That was not deleted" text="Your log did not change. Try again." onClose={() => setFailed(false)} />}
		</div>
	);
}

function DayLogs({ day, calendar, onDelete }: { day: LocalDay; calendar: HistoryCalendar; onDelete: (entry: LogEntry) => void }) {
	const { openLog, timeZone, locale } = useApp();
	const isToday = day === calendar.today;
	const on = isToday ? undefined : day;
	return (
		<section class="day-logs" aria-label={longDay(day, locale)}>
			<h2 class="heading" aria-live="polite">{isToday ? "Today" : longDay(day, locale)}</h2>
			{calendar.entriesOn(day).map((entry) => (
				<div key={entry.id} class="deletable">
					{entry.poop
						? <button type="button" class="card button" onClick={() => openLog({ kind: "edit", entry })}><EntryRow entry={entry} listedOn={day} /></button>
						// A check-in from an older version. It can only be deleted.
						: <div class="card padded"><EntryRow entry={entry} listedOn={day} /></div>}
					<button type="button" class="icon-button" aria-label={`Delete the log from ${relativeTime(entry.occurredAt, Date.now(), timeZone, locale)}`} onClick={() => onDelete(entry)}><Icon name="trash" /></button>
				</div>
			))}
			{calendar.canAdd(day) && <button type="button" class="btn main" onClick={() => openLog({ kind: "poop", day: on })}>Add a poop</button>}
		</section>
	);
}

function MonthGrid({ calendar, month, setMonth, selected, select }: {
	calendar: HistoryCalendar; month: LocalDay; setMonth: (month: LocalDay) => void; selected: LocalDay; select: (day: LocalDay) => void;
}) {
	const { locale } = useApp();
	const first = firstWeekday(locale);
	const weeks = weeksOf(month, first);
	const hasCheckIns = weeks.flat().some((day) => day && calendar.entriesOn(day).some(({ poop }) => !poop));
	const isLast = month >= calendar.lastMonth;
	// 2023-01-01 was a Sunday.
	const letters = Array.from({ length: 7 }, (_, column) =>
		new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" }).format(Date.parse(addDays("2023-01-01" as LocalDay, first - 1 + column))));
	return (
		<section class="month" aria-label={monthAndYear(month, locale)}>
			<div class="month-bar">
				<button type="button" class="icon-button" aria-label="Previous month" onClick={() => setMonth(previousMonth(month))}><Icon name="left" /></button>
				<h2 class="heading" aria-live="polite">{month.slice(0, 4) === calendar.today.slice(0, 4) ? monthName(month, locale) : monthAndYear(month, locale)}</h2>
				<button type="button" class="icon-button" aria-label="Next month" disabled={isLast} onClick={() => setMonth(nextMonth(month))}><Icon name="right" /></button>
			</div>
			<div class="days">
				{letters.map((letter, column) => <span key={column} class="weekday" aria-hidden="true">{letter}</span>)}
				{weeks.flat().map((day, index) => day
					? <DayCell key={day} day={day} calendar={calendar} isSelected={day === selected} onClick={() => select(day)} />
					: <span key={index} />)}
			</div>
			{hasCheckIns && <p class="legend" aria-hidden="true"><span class="check-in-mark" />Check-in</p>}
		</section>
	);
}

/** A day with a poop shows the poop instead of the date. If there are more, their count is on it. */
function DayCell({ day, calendar, isSelected, onClick }: { day: LocalDay; calendar: HistoryCalendar; isSelected: boolean; onClick: () => void }) {
	const { locale } = useApp();
	const entries = calendar.entriesOn(day);
	const poops = entries.filter(({ poop }) => poop).length;
	const checkIns = entries.length - poops;
	const isToday = day === calendar.today;
	const label = [
		isToday && "Today", longDay(day, locale), poops > 0 && poopCount(poops), checkIns > 0 && (checkIns === 1 ? "1 check-in" : `${checkIns} check-ins`),
	].filter(Boolean).join(", ");
	return (
		<button type="button" class={`day${isToday ? " today" : ""}`} aria-label={label} aria-pressed={isSelected} disabled={!calendar.canOpen(day)} onClick={onClick}>
			{poops > 0 ? <PoopSwirl /> : dayNumber(day)}
			{poops > 1 && <span class="count-mark">{poops}</span>}
			{checkIns > 0 && <span class="check-in-mark" />}
		</button>
	);
}
