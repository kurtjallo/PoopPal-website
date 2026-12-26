// Friends, one friend, and a report. Mirrors FriendsView, FriendView, and ReportView in the iPhone app.
import { useEffect, useState } from "preact/hooks";
import { problemOf } from "../account/server.ts";
import { lengthOf, trim } from "../account/names.ts";
import { useApp } from "../context.ts";
import { type Friend, FriendWords, type ShareLevel, levelExample, levelTitles, shareLevels, timesCount } from "../friends/friend.ts";
import type { Friends } from "../friends/friends.ts";
import { poopWords } from "../model/names.ts";
import { Mascot, StoolArt } from "../ui/art.tsx";
import { CardGroup, EmptyNote, TextRow } from "../ui/cards.tsx";
import { onPurpose } from "../ui/clicks.ts";
import { Alert, Confirm, Sheet, Spinner } from "../ui/dialog.tsx";
import { replaceRoute } from "../ui/history.ts";
import { useChanges, useNow, useTask } from "../ui/hooks.ts";
import { CheckMark, Icon, type IconName, IconTile } from "../ui/icons.tsx";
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
	const words = new FriendWords(now, loadedAt ?? now, timeZone, locale);
	return (
		<>
			{list && <button type="button" class="btn main" onClick={() => setInviting(true)}>Invite a friend</button>}
			{list && loadedAt ? <>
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
function FriendFace({ friend: { id, name }, isLarge }: { friend: Friend; isLarge?: boolean }) {
	const [first] = new Intl.Segmenter("en").segment(name);
	return <span class={`face ${faceColors[parseInt(id.slice(0, 2), 16) % 4]}${isLarge ? " large" : ""}`} aria-hidden="true">{first?.segment.toUpperCase()}</span>;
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
		<Page title={friend?.name ?? "Friend"} color="teal" back="/friends" wall={friend && <TheirDay friend={friend} friends={friends!} />}>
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
	const words = new FriendWords(useNow(), friends.loadedAt!, timeZone, locale);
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
	const changing = friends.levelChanges.get(friend.id);
	return (
		<>
			<TheirDetails friend={friend} words={words} />
			<CardGroup title={`What you share with ${name}`} note={account!.profile?.isSharingPaused ? `Sharing is paused, so ${name} sees “Not sharing” for now.` : "If you have not pooped today, both Times choices show when you last did."}>
				{shareLevels.map((level) => (
					<button key={level} type="button" class="row level" aria-pressed={level === friend.myLevel} disabled={changing !== undefined} onClick={onPurpose(() => setLevel(level))}>
						<span class="grow">
							<span class="line">{levelTitles[level]}</span>
							<span class="line supporting">{level === "details" ? "Also shape, size, and color" : `${level === "times" ? "Such as " : ""}${levelExample(level, locale)}`}</span>
						</span>
						{level === "details" && <span class="examples"><StoolArt shape={4} size="medium" color="brown" /><StoolArt shape={5} size="small" color="green" /></span>}
						{changing === level ? <Spinner /> : friend.myLevel === level ? <CheckMark /> : <span class="circle" />}
					</button>
				))}
			</CardGroup>
			<div class="small-actions">
				<SmallAction title="Remove friend" icon="personMinus" disabled={isBusy} onClick={() => setQuestion("remove")} />
				<SmallAction title="Report" icon="report" disabled={isBusy} onClick={() => setReporting(true)} />
				<SmallAction title="Block" icon="hand" disabled={isBusy} onClick={() => setQuestion("block")} />
			</div>
			{question === "remove" && (
				<Confirm title={`Remove ${name}?`} text={`You both stop seeing each other's poops. ${name} is not told. To be friends again, one of you needs a new invite. Your other open invite links stop working.`}
					choices={[{ title: "Remove friend", isDestructive: true, run: () => leave(`${name} was not removed.`, () => friends.remove(friend)) }]} onCancel={() => setQuestion(null)} />
			)}
			{question === "block" && (
				<Confirm title={`Block ${name}?`} text={`You both stop seeing each other's poops, and you cannot add each other again. ${name} is not told. Your other open invite links stop working. After a block, you cannot report them here.`}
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

const SmallAction = ({ title, icon, ...rest }: { title: string; icon: IconName; disabled: boolean; onClick: () => void }) =>
	<button type="button" {...rest}><Icon name={icon} /><span>{title}</span></button>;

/** What the friend shares, in front of the wall. */
function TheirDay({ friend, friends }: { friend: Friend; friends: Friends }) {
	const { locale, timeZone } = useApp();
	const words = new FriendWords(useNow(), friends.loadedAt!, timeZone, locale);
	const { sharing } = friend;
	const today = words.countAndTimes(sharing);
	const hasDetails = sharing.kind === "times" && sharing.poops.every(({ details }) => details);
	const below = [
		// The cards below show these times too.
		today && !hasDetails && today.times, words.lastTime(sharing), friends.refreshProblem && `Last updated: ${words.time(friends.loadedAt!)}.`,
	].filter(Boolean);
	return (
		<>
			<p class="bubble">{today && sharing.kind === "times" ? `${timesCount(sharing.poops)}${words.isFromToday ? " today" : ""}` : words.summary(sharing)}</p>
			<FriendFace friend={friend} isLarge />
			{below.map((text) => <p key={text} class="card-title center">{text}</p>)}
		</>
	);
}

function TheirDetails({ friend: { sharing }, words }: { friend: Friend; words: FriendWords }) {
	const detailed = sharing.kind === "times" ? sharing.poops.filter(({ details }) => details) : [];
	if (detailed.length === 0) return null;
	return (
		<CardGroup>
			{detailed.map(({ at, details }) => (
				<div key={at} class="row their-poop"><StoolArt {...details!} /><span class="grow"><span class="line">{words.time(at)}</span><span class="line supporting">{poopWords(details!)}</span></span></div>
			))}
		</CardGroup>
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
