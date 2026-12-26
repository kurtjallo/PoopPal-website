// Home is about today. Mirrors Today/HomeView.swift.
import { useEffect, useRef, useState } from "preact/hooks";
import { type App, loggedEveryPoopOn, useApp } from "../context.ts";
import { answering, type HealthQuestion } from "../health/facts.ts";
import { allowsMascot, checkHealth, needsAnAdult } from "../health/rules.ts";
import { type TodayCard, todayCard } from "../log/today.ts";
import { type LocalDay, dayOf } from "../model/localDay.ts";
import { Mascot, type Mood } from "../ui/art.tsx";
import { EntryRow } from "../ui/cards.tsx";
import { Alert } from "../ui/dialog.tsx";
import { useNow, useSeen } from "../ui/hooks.ts";
import { doctorReminder } from "../words.ts";
import { AdviceCard, ColorQuestionView, LoggedEveryPoopView, TellAnAdultCard } from "./health.tsx";

function wordsOf(card: TodayCard): string {
	switch (card.kind) {
		case "question": return "Did you poop today?";
		case "notYet": return "No rush!";
		case "poops": return card.poops.length === 1 ? "1 time today" : `${card.poops.length} times today`;
	}
}

/** The bored capybara goes away after "Not yet", because there it could feel like blame. */
const moods: Record<TodayCard["kind"], Mood> = { question: "waiting", notYet: "hello", poops: "laughing" };

export function Home() {
	const app = useApp();
	const { store, ageGroup, timeZone } = app;
	const now = useNow();
	const today = dayOf(now, timeZone);
	const health = checkHealth(store.entries, now, timeZone, loggedEveryPoopOn(app, today));
	const card = useCardBehindLog(todayCard(store.entries, now, timeZone, store.notYetDay), app);
	const isCalm = ageGroup === "adult" ? !allowsMascot(health) : needsAnAdult(health);
	const title = useRef<HTMLHeadingElement>(null);
	// Starts at the top again when a card or the question changes. A change behind the log screen counts when that is gone.
	const seenHealth = useSeen(JSON.stringify(health), app.logRequest !== null);
	const firstHealth = useRef(seenHealth);
	useEffect(() => {
		if (seenHealth === firstHealth.current) return;
		firstHealth.current = "";
		scrollTo(0, 0);
		title.current?.focus({ preventScroll: true });
	}, [seenHealth]);
	const actions = <Actions card={card} today={today} isCalm={isCalm} />;

	if (isCalm) {
		return (
			<div class="page calm">
				<h1 class="large-title tab-title" ref={title} tabIndex={-1}>Home</h1>
				<div class="column">
					{ageGroup === "teen" ? <TellAnAdultCard /> : <>
						{health.advice.map((advice) => <AdviceCard key={advice.id} advice={advice} />)}
						{health.questions[0] && <OpenQuestion question={health.questions[0]} today={today} now={now} />}
					</>}
					<div class="today-group"><h2 class="heading">{wordsOf(card)}</h2>{actions}</div>
				</div>
			</div>
		);
	}
	const hasPoops = card.kind === "poops";
	return (
		<div class={`page home ${hasPoops ? "blue has-poops" : "purple"}`}>
			<header class="tiles" key={card.kind}>
				<h1 class="bubble" key={wordsOf(card)}>{wordsOf(card)}{hasPoops && "!"}</h1>
				<Mascot mood={moods[card.kind]} />
			</header>
			<div class="column">{actions}</div>
		</div>
	);
}

/** While the log screen is open, the page behind it stays as it was, so you see the change when it closes. */
function useCardBehindLog(current: TodayCard, { logRequest }: App): TodayCard {
	const [covered, setCovered] = useState<TodayCard | null>(null);
	const isLogging = logRequest !== null;
	useEffect(() => {
		if (isLogging) {
			setCovered(current);
			return;
		}
		const timer = setTimeout(() => setCovered(null), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 250);
		return () => clearTimeout(timer);
	}, [isLogging]);
	return covered ?? current;
}

/** One at a time, in order. The next one appears after an answer. */
function OpenQuestion({ question, today, now }: { question: HealthQuestion; today: LocalDay; now: number }) {
	const { store, answerLoggedEveryPoop } = useApp();
	const [hasFailed, setFailed] = useState(false);
	if (question.kind === "loggedEveryPoop") return <LoggedEveryPoopView onAnswer={(value) => answerLoggedEveryPoop(today, value)} />;
	const entry = store.entries.find(({ id }) => id === question.entryID);
	if (!entry) return null;
	return (
		<>
			<ColorQuestionView question={question.question} occurredAt={entry.occurredAt} now={now}
				onAnswer={(answer) => { store.save(answering(entry, answer)).catch(() => setFailed(true)); }} />
			{hasFailed && <Alert title="That did not save" text="Your log did not change. Try again." onClose={() => setFailed(false)} />}
		</>
	);
}

/** What you can do on Home, and today's poops. */
function Actions({ card, today, isCalm }: { card: TodayCard; today: LocalDay; isCalm: boolean }) {
	const { store, openLog } = useApp();
	const logPoop = () => openLog({ kind: "poop" });
	return (
		<div class="actions">
			{card.kind === "question" && <>
				<button type="button" class="btn main" onClick={logPoop}>Yes, log it!</button>
				<button type="button" class="btn outline" onClick={() => store.setNotYet(today)}>Not yet</button>
			</>}
			{card.kind === "notYet" && <button type="button" class="btn main" onClick={logPoop}>Log a poop</button>}
			{card.kind === "poops" && <>
				{card.poops.map((entry) => (
					<button key={entry.id} type="button" class="card button" onClick={() => openLog({ kind: "edit", entry })}><EntryRow entry={entry} /></button>
				))}
				<button type="button" class="btn main" onClick={logPoop}>Log another</button>
			</>}
			<button type="button" class="btn quiet" onClick={() => openLog({ kind: "checkIn" })}>Log symptoms only</button>
			{/* Never next to a health message or a question about a color. */}
			{!isCalm && <WhereLogGoes />}
			{/* Last, so the buttons are between it and the capybara. */}
			<p class="supporting center">{doctorReminder}</p>
		</div>
	);
}

/** Safari and every other browser of an iPhone delete the data of a website after 7 days without a visit. An icon on the Home Screen prevents it. */
const mayBeForgotten = () => "GestureEvent" in window && !matchMedia("(display-mode: standalone)").matches;

/** Whose account gets the log, because people share browsers. Or how to get an account. */
function WhereLogGoes() {
	const { store, settings, account, openSignIn } = useApp();
	const [isKnown, setKnown] = useState(settings.knowsWhereLogIs);
	if (account?.owner) return <p class="supporting center">Your log goes to {account.profile ? `${account.profile.name}'s` : "the signed-in"} account.</p>;
	if (isKnown || store.entries.length === 0 || store.owner) {
		return account && (
			<div class="sign-up">
				<p class="supporting center">Back up your log and add friends.</p>
				{account.isBackupPaused
					? <button type="button" class="btn outline" onClick={() => openSignIn()}>Sign in again</button>
					: <button type="button" class="btn outline" onClick={() => openSignIn("Sign up")}>Sign up</button>}
			</div>
		);
	}
	// Once, after the first log without an account.
	const close = () => {
		setKnown(true);
		try {
			settings.knowsWhereLogIs = true;
		} catch { /* The browser saves nothing, so the note comes back the next time. */ }
	};
	return (
		<section class="card padded sun">
			<h2 class="card-title">Your log is only in this browser</h2>
			<p class="supporting">
				If you clear the data of the browser or lose this device, you lose the log.
				{mayBeForgotten() && " This browser can also delete it if you do not open PoopPal for 7 days."}
			</p>
			<div class="pair">
				{account && <button type="button" class="btn quiet action" onClick={() => { close(); openSignIn("Sign up"); }}>Sign up</button>}
				<button type="button" class="btn quiet action" onClick={close}>OK</button>
			</div>
		</section>
	);
}
