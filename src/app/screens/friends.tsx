// Friends, one friend, and a report. Mirrors FriendsView, FriendView, and ReportView in the iPhone app.
import { useEffect, useState } from "preact/hooks";
import { problemOf } from "../account/server.ts";
import { lengthOf, trim } from "../account/names.ts";
import { useApp } from "../context.ts";
import { type Friend, FriendWords, type ShareLevel, levelExample, levelNotes, levelTitles, shareLevels, timesCount } from "../friends/friend.ts";
import type { Friends } from "../friends/friends.ts";
import { poopWords } from "../model/names.ts";
import { Mascot, StoolArt } from "../ui/art.tsx";
import { CardGroup, EmptyNote, TextRow, TileButton } from "../ui/cards.tsx";
import { onPurpose } from "../ui/clicks.ts";
import { Alert, Confirm, Sheet, Spinner } from "../ui/dialog.tsx";
import { replaceRoute } from "../ui/history.ts";
import { useChanges, useNow, useTask } from "../ui/hooks.ts";
import { CheckMark, IconTile } from "../ui/icons.tsx";
import { Page } from "../ui/page.tsx";
import { InviteSheet } from "./invite.tsx";

const Line = ({ children }: { children: string }) => <p class="muted center">{children}</p>;

export function FriendsTab() {
	const { friends } = useApp();
	return (
		<div class="page teal friends">
			<header class="tiles"><h1 class="only-spoken">Friends</h1><Mascot mood="friends" /></header>
			<div class="column">{friends ? <FriendCards friends={friends} /> : <Line>This version of the app cannot add friends yet.</Line>}</div>
		</div>
	);
}

function FriendCards({ friends }: { friends: Friends }) {
	const { account, locale, timeZone } = useApp();
	const now = useNow();
	const [isInviting, setInviting] = useState(false);
	const { list, loadedAt, refreshProblem } = friends;
	const isSignedOut = !account!.owner;
	const words = new FriendWords(now, loadedAt ?? now, timeZone, locale);
	return (
		<>
			{(isSignedOut || list) && <button type="button" class="btn main" onClick={() => setInviting(true)}>Invite a friend</button>}
			{isSignedOut ? <Line>You need an account to add friends.</Line>
				: list && loadedAt ? <>
					{account!.profile?.isSharingPaused && (
						<div class="card selected paused"><IconTile name="pause" color="tile-teal" /><p class="supporting">Sharing is paused. You can change this in Settings.</p></div>
					)}
					{list.length === 0 && <Line>Send a private link to someone you trust. You choose what they see.</Line>}
					{list.map((friend) => <FriendCard key={friend.id} friend={friend} words={words} />)}
					{list.length > 0 && (refreshProblem || now - loadedAt > 15 * 60_000) && (
						<p class="supporting center">{refreshProblem === "noConnection" && "No connection. "}Last updated: {words.time(loadedAt)}.</p>
					)}
				</> : <FriendsNotLoaded friends={friends} />}
			{isInviting && <InviteSheet friends={friends} onClose={() => setInviting(false)} />}
		</>
	);
}

/** Before the first answer of the server. */
const FriendsNotLoaded = ({ friends }: { friends: Friends }) => friends.refreshProblem ? <>
	<Line>{friends.refreshProblem === "noConnection" ? "No connection. Your friends will show here later." : "Your friends could not be loaded."}</Line>
	<button type="button" class="btn outline" onClick={() => friends.refresh()}>Try again</button>
</> : <Spinner label="Loading friends" />;

function FriendCard({ friend, words }: { friend: Friend; words: FriendWords }) {
	const today = words.countAndTimes(friend.sharing);
	const last = words.lastTime(friend.sharing);
	return (
		<a class="card button friend" href={`#/friends/${friend.id}`}>
			<FriendFace friend={friend} />
			<span class="grow">
				<span class="line">{friend.name}</span>
				<span class="line supporting">{today?.times ?? words.summary(friend.sharing)}</span>
				{last && <span class="line supporting">{last}</span>}
			</span>
			{today && <span class="screen-title action">{today.count}</span>}
		</a>
	);
}

const faceColors = ["yellow", "pink", "lilac", "blue"];

/** The first letter of a friend's name. A screen reader skips it. */
function FriendFace({ friend: { id, name } }: { friend: Friend }) {
	const [first] = new Intl.Segmenter("en").segment(name);
	return <span class={`face ${faceColors[parseInt(id.slice(0, 2), 16) % 4]}`} aria-hidden="true">{first?.segment.toUpperCase()}</span>;
}

export function FriendPage({ id }: { id: string }) {
	const { friends } = useApp();
	const friend = friends?.friend(id);
	// After you remove or block someone, their page goes away.
	const [wasThere, setWasThere] = useState(false);
	useEffect(() => {
		if (friend) setWasThere(true);
		else if (wasThere) replaceRoute("/friends");
	}, [!friend]);
	const isMissing = friends && friends.account.owner && !friends.list;
	return (
		<Page title={friend?.name ?? "Friend"} color="teal" back="/friends">
			{friend ? <FriendDetails friend={friend} friends={friends!} />
				: isMissing ? <FriendsNotLoaded friends={friends} />
				: <EmptyNote icon="person" title="Not in your friend list" />}
		</Page>
	);
}

function FriendDetails({ friend, friends }: { friend: Friend; friends: Friends }) {
	const { account, locale, timeZone } = useApp();
	const [question, setQuestion] = useState<"remove" | "block" | null>(null);
	const [isReporting, setReporting] = useState(false);
	const loadedAt = friends.loadedAt!;
	const words = new FriendWords(useNow(), loadedAt, timeZone, locale);
	const { name } = friend;
	const { isBusy, run, errorText, setErrorText, clearError } = useTask(() => "");

	const leave = (failure: string, change: () => Promise<void>) =>
		run(change, (error) => `${failure} ${problemOf(error) === "noConnection" ? "There is no connection. Try again later." : "Try again later."}`);
	const setLevel = (level: ShareLevel) => {
		if (level === friend.myLevel) return;
		friends.setLevel(friend, level).catch(() => {
			const actual = friends.friend(friend.id)?.myLevel ?? friend.myLevel;
			setErrorText(`The change was not confirmed. ${name} may still see this level: ${levelTitles[actual]}. Try again when you have a connection.`);
		});
	};
	const exampleTimes = levelExample("times", locale).replace(/^[^:]*: /, "").replace(", ", " and ");
	const rule = `The examples are for a day with poops at ${exampleTimes}. Your symptoms are never shared.`;
	const changing = friends.levelChanges.get(friend.id);
	return (
		<>
			<CardGroup title={`What ${name} shares with you`} note={friends.refreshProblem && `Last updated: ${words.time(loadedAt)}.`}>
				<TheirPoops friend={friend} words={words} />
			</CardGroup>
			<CardGroup title={`What you share with ${name}`} note={account!.profile?.isSharingPaused ? `Sharing is paused, so ${name} sees “Not sharing” for now. ${rule}` : rule}>
				{shareLevels.map((level) => (
					<button key={level} type="button" class="row level" aria-pressed={level === friend.myLevel} disabled={changing !== undefined} onClick={onPurpose(() => setLevel(level))}>
						<span class="grow">
							<span class="line">{levelTitles[level]}</span>
							<span class="line supporting">{name} sees: “{levelExample(level, locale)}”</span>
							{levelNotes[level] && <span class="line supporting">{levelNotes[level]}</span>}
						</span>
						{changing === level ? <Spinner /> : friend.myLevel === level && <CheckMark />}
					</button>
				))}
			</CardGroup>
			<CardGroup>
				<TileButton title="Remove friend" icon="personMinus" color="tile-orange" disabled={isBusy} onClick={() => setQuestion("remove")} />
				<TileButton title="Report" icon="report" color="purple" disabled={isBusy} onClick={() => setReporting(true)} />
				<TileButton title="Block" icon="hand" color="tile-pink" disabled={isBusy} onClick={() => setQuestion("block")} />
			</CardGroup>
			{question === "remove" && (
				<Confirm title={`Remove ${name}?`} text={`You both stop seeing each other's poops. ${name} is not told. To be friends again, one of you needs a new invite. Your other open invite links stop working.`}
					choices={[{ title: "Remove friend", isDestructive: true, run: () => leave(`${name} was not removed.`, () => friends.remove(friend)) }]} onCancel={() => setQuestion(null)} />
			)}
			{question === "block" && (
				<Confirm title={`Block ${name}?`} text={`You both stop seeing each other's poops, and you cannot add each other again. ${name} is not told. After a block, you cannot report them here.`}
					choices={[
						{ title: "Report first", run: () => setReporting(true) },
						{ title: "Block", isDestructive: true, run: () => leave(`${name} was not blocked.`, () => friends.block(friend)) },
					]} onCancel={() => setQuestion(null)} />
			)}
			{isReporting && <ReportSheet friend={friend} friends={friends} onClose={() => setReporting(false)} />}
			{errorText && <Alert title="That did not work" text={errorText} onClose={clearError} />}
		</>
	);
}

function TheirPoops({ friend, words }: { friend: Friend; words: FriendWords }) {
	const { sharing } = friend;
	const poops = sharing.kind === "times" ? sharing.poops : [];
	const detailed = poops.filter(({ details }) => details);
	// The rows below show the times, unless one poop came without details.
	const title = poops.length > 0 && poops.length === detailed.length ? timesCount(poops) : words.summary(sharing);
	const last = words.lastTime(sharing);
	return (
		<div class="row their-poops">
			<div class="their-poop"><FriendFace friend={friend} /><span class="grow"><span class="line">{title}</span>{last && <span class="line supporting">{last}</span>}</span></div>
			{detailed.map(({ at, details }) => (
				<div key={at} class="their-poop"><StoolArt {...details!} /><span class="grow"><span class="line">{words.time(at)}</span><span class="line supporting">{poopWords(details!)}</span></span></div>
			))}
		</div>
	);
}

/** The same rule as the server. */
const maxReport = 500;

function ReportSheet({ friend, friends, onClose }: { friend: Friend; friends: Friends; onClose: () => void }) {
	const [reason, setReason] = useState("");
	const [isSent, setSent] = useState(false);
	const [isBlocking, setBlocking] = useState(false);
	const { name } = friend;
	const wordsAfter = (failure: string) => (error: unknown) => {
		switch (problemOf(error)) {
			case "refused": return `${failure} You can send 10 reports a day. Try again tomorrow.`;
			case "noConnection": return `${failure} There is no connection. Try again later.`;
			default: return `${failure} Try again later.`;
		}
	};
	const { isBusy, run, errorText, clearError } = useTask(wordsAfter("Your report was not sent."));
	useChanges(friends);
	const trimmed = trim(reason);
	const length = lengthOf(trimmed);
	return (
		<Sheet title={isSent ? "Report sent" : `Report ${name}`} action={isSent ? "Done" : "Cancel"} isBusy={isBusy} onDismiss={onClose}>
			{isSent ? <>
				<CardGroup><TextRow>Our team will look at it.</TextRow><TextRow>{name} is still in your friend list.</TextRow></CardGroup>
				<CardGroup><button type="button" class="row danger" onClick={() => setBlocking(true)}>Block {name} too</button></CardGroup>
			</> : <>
				<CardGroup note={length > maxReport
					? `Use at most ${maxReport} characters. You have ${length}.`
					: `Our team reads your report. ${name} is not told. If someone is in danger, contact the police first.`}>
					<textarea class="row field" rows={5} aria-label="What happened?" placeholder="What happened?" value={reason} onInput={(event) => setReason(event.currentTarget.value)} />
				</CardGroup>
				<button type="button" class="btn main" disabled={length < 1 || length > maxReport} onClick={() => run(async () => { await friends.report(friend, trimmed); setSent(true); })}>Send report</button>
			</>}
			{isBlocking && (
				<Confirm title={`Block ${name}?`} text="You both stop seeing each other's poops, and you cannot add each other again." onCancel={() => setBlocking(false)}
					choices={[{ title: "Block", isDestructive: true, run: () => run(async () => { await friends.block(friend); onClose(); }, wordsAfter(`${name} was not blocked.`)) }]} />
			)}
			{errorText && <Alert title="That did not work" text={errorText} onClose={clearError} />}
		</Sheet>
	);
}
