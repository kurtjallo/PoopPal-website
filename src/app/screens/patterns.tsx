// Your patterns, with charts. Mirrors Patterns/PatternsView.swift and PatternsCharts.swift.
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { useApp } from "../context.ts";
import { type DayGroup, type PatternsSummary, type Period, type PeriodComparison, type Tally, averageOf, headline, periodHint, poopCount, poopsForRhythm, summarize } from "../log/patterns.ts";
import { shortDay } from "../model/dates.ts";
import { colorNames, shapeNames, sizeNames } from "../model/names.ts";
import { StoolArt } from "../ui/art.tsx";
import { EmptyNote } from "../ui/cards.tsx";
import { useNow } from "../ui/hooks.ts";
import { Page } from "../ui/page.tsx";

export function Patterns() {
	const { store, timeZone } = useApp();
	const summary = summarize(store.entries, useNow(), timeZone);
	const { rhythm } = summary;
	const hasPoops = !(rhythm.kind === "needsMorePoops" && rhythm.count === poopsForRhythm);
	return (
		<Page title="Your patterns" color="yellow" back="/tracker">
			{hasPoops || summary.period ? <>
				<Frequency summary={summary} />
				{summary.period && <PeriodCard comparison={summary.period} />}
				{/* Every poop has a shape, a size, and a color, so all three lists are empty together. */}
				{summary.shapes.length > 0 && (
					<section class="group common">
						<h2 class="heading">Most common in the last 30 days</h2>
						<Common title="Shapes" tallies={summary.shapes} name={(shape) => shapeNames[shape]} picture={(shape) => <StoolArt shape={shape} size="large" color="brown" />} />
						<Common title="Sizes" tallies={summary.sizes} name={(size) => sizeNames[size]} picture={(size) => <StoolArt shape={4} size={size} color="brown" />} />
						<Common title="Colors" tallies={summary.colors} name={(color) => colorNames[color]} picture={(color) => <StoolArt shape={4} size="large" color={color} />} />
					</section>
				)}
			</> : <EmptyNote icon="chart" title="No poops logged yet" text={`${headline(rhythm)}.`} />}
		</Page>
	);
}

function Frequency({ summary }: { summary: PatternsSummary }) {
	const [span, setSpan] = useState<"days" | "weeks">("days");
	return (
		<section class="card padded frequency">
			<h2 class="heading">How often you go</h2>
			<div class="segments" role="group" aria-label="Time shown">
				<button type="button" aria-pressed={span === "days"} onClick={() => setSpan("days")}>14 days</button>
				<button type="button" aria-pressed={span === "weeks"} onClick={() => setSpan("weeks")}>12 weeks</button>
			</div>
			<Chart periods={summary[span]} title={span === "days" ? "Poops per day" : "Poops per week"} lastDay={summary.lastDay} />
		</section>
	);
}

function Chart({ periods, title, lastDay }: { periods: readonly Period[]; title: string; lastDay: PatternsSummary["lastDay"] }) {
	const { locale } = useApp();
	const counts = periods.flatMap(({ poops }) => poops ?? []);
	const top = Math.max(2, ...counts);
	const empty = periods.length - counts.length;
	const start = shortDay(periods[Math.min(empty, periods.length - 1)].firstDay, locale);
	const spoken = `${poopCount(counts.reduce((sum, count) => sum + count, 0))} since ${start}. The highest bar is ${Math.max(0, ...counts)}.`;
	const height = 100;
	return (
		<figure class="chart">
			<figcaption class="supporting">{title}</figcaption>
			<div class="plot" role="img" aria-label={`${title}. ${spoken}`}>
				<svg viewBox={`0 0 ${periods.length} ${height}`} preserveAspectRatio="none" aria-hidden="true">
					{periods.map(({ firstDay, poops }, index) => poops
						? <rect key={firstDay} x={index + 0.15} width="0.7" y={height * (1 - poops / top)} height={height * poops / top} /> : null)}
				</svg>
				{empty > 0 && <span class="no-data" style={{ width: `${empty / periods.length * 100}%` }} />}
				<span class="top-label" aria-hidden="true">{top}</span><span class="zero-label" aria-hidden="true">0</span>
			</div>
			{/* Text under the chart instead of axis labels, so it can wrap at large sizes. */}
			<div class="ends supporting" aria-hidden="true"><span>{shortDay(periods[0].firstDay, locale)}</span><span>{lastDay ? shortDay(lastDay, locale) : "Today"}</span></div>
			{empty > 0 && <p class="legend" aria-hidden="true"><span class="no-data-mark" />Before your first log</p>}
			<div class="only-spoken"><table>
				<caption>{title}</caption>
				<tbody>{periods.map(({ firstDay, poops }) => <tr key={firstDay}><th scope="row">{shortDay(firstDay, locale)}</th><td>{poops === null ? "Before your first log" : poopCount(poops)}</td></tr>)}</tbody>
			</table></div>
		</figure>
	);
}

/** Compares days on your period with your other days. It describes the log and says nothing about health. */
function PeriodCard({ comparison }: { comparison: PeriodComparison }) {
	const column = (title: string, group: DayGroup) => (
		<section>
			<h3 class="card-title">{title}</h3>
			<p><span class="screen-title">{averageOf(group)}</span> <span class="line supporting">poops a day</span></p>
			<StoolArt shape={group.commonShape} size="large" color="brown" />
			<p><span class="only-spoken">Most common shape: </span>{shapeNames[group.commonShape]}</p>
		</section>
	);
	return (
		<section class="card padded">
			<h2 class="heading">On your period</h2>
			{comparison.kind === "needsMoreDays" ? <p>{periodHint(comparison.onPeriod, comparison.other)}</p> : <>
				<div class="comparison">{column("Period days", comparison.onPeriod)}{column("Other days", comparison.other)}</div>
				<p class="supporting">The average and the most common shape, from days with a poop in the last 90 days.</p>
			</>}
		</section>
	);
}

/** The three most common choices, each with its count. */
const Common = <Choice extends string | number>({ title, tallies, name, picture }: {
	title: string; tallies: readonly Tally<Choice>[]; name: (choice: Choice) => string; picture: (choice: Choice) => ComponentChildren;
}) => (
	<section class="card padded">
		<h3 class="card-title">{title}</h3>
		<ul class="tallies">
			{tallies.slice(0, 3).map(({ choice, poops }) => (
				<li key={choice}>{picture(choice)}<span class="grow">{name(choice)}</span><span aria-hidden="true">{poops}</span><span class="only-spoken">{poopCount(poops)}</span></li>
			))}
		</ul>
	</section>
);
