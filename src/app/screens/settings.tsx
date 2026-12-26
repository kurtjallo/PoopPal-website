// Settings, your account, and blocked people. Mirrors SettingsView, AccountSection, SharingSection, and NameViews in the iPhone app.
import { useEffect, useState } from "preact/hooks";
import type { Account } from "../account/account.ts";
import { cleanName, lengthOf, maxNameLength, trim } from "../account/names.ts";
import { type Problem, problemOf } from "../account/server.ts";
import { useApp } from "../context.ts";
import type { BlockedPerson, Friends } from "../friends/friends.ts";
import { dateAndTime } from "../model/dates.ts";
import { CardGroup, Chevron, EmptyNote, Row, TileButton, TileLink } from "../ui/cards.tsx";
import { isOnPurpose } from "../ui/clicks.ts";
import { Alert, Confirm, Sheet, Spinner } from "../ui/dialog.tsx";
import { useTask } from "../ui/hooks.ts";
import { IconTile } from "../ui/icons.tsx";
import { Page } from "../ui/page.tsx";
import { doctorReminder, nameNotAllowed, onlyInThisBrowser } from "../words.ts";
import { DeleteAccountSheet } from "./deleteAccount.tsx";
import { ExportButton } from "./export.tsx";
import { PrivacyPolicyLink } from "./privacy.tsx";

export function SettingsTab() {
	const { store, account, ageGroup, askAgeAgain } = useApp();
	const [isDeleting, setDeleting] = useState(false);
	const isSignedIn = account?.phase === "signedIn";
	return (
		<div class="page blue">
			<header class="plain-header"><h1 class="large-title tab-title">Settings</h1></header>
			<div class="column cards">
				<AccountCard />
				{isSignedIn && <SharingSection account={account} />}
				<CardGroup note={store.entries.length === 0 ? "There is nothing to export yet." : null}><ExportButton /></CardGroup>
				<CardGroup note={doctorReminder}>
					<TileLink title="Privacy" icon="lock" color="purple" href="#/settings/privacy" />
					<PrivacyPolicyLink />
					<TileLink title="Support" icon="question" color="tile-pink" href="/support/" isOutside />
				</CardGroup>
				{ageGroup === "teen" && <button type="button" class="btn quiet action" onClick={askAgeAgain}>I am 18 or over now</button>}
				{isSignedIn && <button type="button" class="btn quiet danger" onClick={() => setDeleting(true)}>Delete account</button>}
				{/* It stays open after the account is gone, because it asks about the log in this browser. */}
				{isDeleting && <DeleteAccountSheet account={account!} onClose={() => setDeleting(false)} />}
			</div>
		</div>
	);
}

const Face = () => <span class="face mascot-face" aria-hidden="true"><img src="/pictures/laughing.webp" alt="" /></span>;

/** The card at the top of Settings. */
function AccountCard() {
	const { account, ageGroup, openSignIn } = useApp();
	const words = (title: string, detail: string) => <><Face /><span class="grow"><span class="line">{title}</span><span class="line supporting">{detail}</span></span></>;
	if (!account) return <div class="card account-card">{words(ageGroup === "teen" ? "Your log" : "Accounts are not available yet", onlyInThisBrowser)}</div>;
	if (account.phase === "signedIn") {
		return <a class="card button account-card" href="#/settings/account">{words(account.profile?.name ?? "Your account", backupTitle(account))}<Chevron /></a>;
	}
	const note = account.accountDisappeared ? `Your account was deleted. ${onlyInThisBrowser}`
		: account.isBackupPaused ? "You are signed out. New logs stay in this browser until you sign in again."
		: onlyInThisBrowser;
	return <button type="button" class="card button account-card" onClick={() => openSignIn()}>{words(account.isBackupPaused ? "Sign in again" : "Back up your log", note)}<Chevron /></button>;
}

function backupTitle({ backup }: Account): string {
	switch (backup.kind) {
		case "running": return "Backing up";
		case "done": return "Backed up";
		case "waitingForConnection": return "Waiting for a connection";
		case "failed": return "The last backup did not finish";
	}
}

/** Your name, how you are signed in, the backup, and sign out. */
export function AccountPage({ account }: { account: Account }) {
	const { timeZone, locale } = useApp();
	const [isChangingName, setChangingName] = useState(false);
	const [isSigningOut, setSigningOut] = useState(false);
	const { backup, profile, lastLogin, store: { waitingCount } } = account;
	const canRetry = backup.kind === "waitingForConnection" || backup.kind === "failed";
	const detail = backup.kind === "done" ? dateAndTime(backup.at, timeZone, locale)
		: !canRetry ? null
		: waitingCount === 0 ? "Everything you logged here is backed up."
		: `${waitingCount === 1 ? "1 change is" : `${waitingCount} changes are`} safe in this browser and will be sent later.`;
	const signOutText = waitingCount === 0 ? "Your backup stays on the server. Delete the log here if someone else will use this browser."
		: waitingCount === 1 ? "1 change is not backed up yet. If you delete the log here, you lose that change."
		: `${waitingCount} changes are not backed up yet. If you delete the log here, you lose those changes.`;
	return (
		<Page title="Your account" color="blue" back="/settings">
			{profile && (
				<CardGroup title="Name" note="Your friends see this name.">
					<Row title={profile.name} />
					<TileButton title="Change name" icon="pencil" color="action-fill" onClick={() => setChangingName(true)} />
				</CardGroup>
			)}
			<CardGroup>
				{lastLogin && <Row title={`Signed in with ${lastLogin === "google" ? "Google" : "email"}`} />}
				<Row title={backupTitle(account)} detail={detail} />
				{canRetry && <TileButton title="Back up now" icon="refresh" color="action-fill" onClick={() => account.sync(true)} />}
			</CardGroup>
			<CardGroup><TileButton title="Sign out" icon="leave" color="tile-orange" onClick={() => setSigningOut(true)} /></CardGroup>
			{/* The backup asks the server again, so a lost answer or an ended login shows here. */}
			{isChangingName && profile && <ChangeNameSheet account={account} name={profile.name} onClose={() => { setChangingName(false); account.sync(); }} />}
			{isSigningOut && (
				<Confirm title="Sign out?" text={signOutText} onCancel={() => setSigningOut(false)} choices={[
					{ title: "Sign out and keep the log here", run: () => account.signOut(false) },
					{ title: "Sign out and delete the log here", isDestructive: true, run: () => account.signOut(true) },
				]} />
			)}
		</Page>
	);
}

/** After a sign-out that should have deleted the log here. It opens on top of every tab. */
export const LogNotErased = ({ account }: { account: Account }) => (
	<Confirm title="Your log could not be deleted" text="You are signed out, but the log is still in this browser." onCancel={() => account.keepLogAfterAll()}
		choices={[{ title: "Delete the log", isDestructive: true, run: () => account.eraseLogAgain() }]} />
);

/** Asks for the name that friends see. Sign-in and Settings use it. */
export function NameForm({ name: first, onAnswer }: { name: string; onAnswer: (name: string) => void }) {
	const [text, setText] = useState(first);
	const name = cleanName(text);
	const isTooLong = !name && lengthOf(trim(text)) > maxNameLength;
	return (
		<form onSubmit={(event) => { event.preventDefault(); if (name) onAnswer(name); }}>
			<CardGroup note={isTooLong ? `Use at most ${maxNameLength} characters.` : "Friends you add will see this name."}>
				<input class="row field" type="text" name="name" autocomplete="given-name" aria-label="Name" placeholder="Name" value={text} onInput={(event) => setText(event.currentTarget.value)} />
			</CardGroup>
			<button type="submit" class="btn main" disabled={!name}>Save name</button>
		</form>
	);
}

/** Closes only after the server saved the new name. After an error, the typed name stays. */
function ChangeNameSheet({ account, name, onClose }: { account: Account; name: string; onClose: () => void }) {
	const { isBusy, run, errorText, clearError } = useTask((error) => {
		switch (problemOf(error)) {
			case "nameNotAllowed": return nameNotAllowed;
			case "noConnection": return "There is no connection. Try again later.";
			case "signedOut": return "You are signed out. Sign in again in Settings, and then change your name.";
			default: return "Something went wrong. Try again later.";
		}
	});
	return (
		<Sheet title="Your name" action="Cancel" isBusy={isBusy} onDismiss={onClose}>
			<NameForm name={name} onAnswer={(name) => run(async () => { await account.changeName(name); onClose(); })} />
			{errorText && <Alert title="The new name was not saved" text={errorText} onClose={clearError} />}
		</Sheet>
	);
}

function SharingSection({ account }: { account: Account }) {
	const [errorText, setErrorText] = useState<string | null>(null);
	const isPaused = account.profile?.isSharingPaused;
	const note = isPaused === undefined ? "The app needs a connection to check whether sharing is paused."
		: isPaused ? "Sharing is paused. All friends see “Not sharing”, and they are not told why."
		: "Sharing is on. Each friend sees what you chose for them.";
	const pause = (isPaused: boolean) => account.setSharingPaused(isPaused).catch(() => setErrorText(
		account.profile?.isSharingPaused ? "Sharing is still paused. Try again later." : "Friends may be able to see your poops. Try again when you have a connection.",
	));
	return (
		<CardGroup note={note}>
			<label class="row" onClick={(event) => { if (!isOnPurpose(event)) event.preventDefault(); }}>
				<IconTile name="pause" color="tile-teal" /><span class="grow">Pause sharing</span>
				{account.isChangingPause ? <Spinner /> : isPaused === undefined ? <span class="supporting">Not checked yet</span>
					: <input type="checkbox" role="switch" class="switch" checked={isPaused} onChange={(event) => { event.currentTarget.checked = isPaused; void pause(!isPaused); }} />}
			</label>
			<TileLink title="Blocked people" icon="hand" color="tile-orange" href="#/settings/blocked" />
			{errorText && <Alert title="The change was not confirmed" text={errorText} onClose={() => setErrorText(null)} />}
		</CardGroup>
	);
}

export function BlockedPeople({ friends }: { friends: Friends }) {
	const [people, setPeople] = useState<readonly BlockedPerson[] | null>(null);
	const [selected, setSelected] = useState<BlockedPerson | null>(null);
	const [loadProblem, setLoadProblem] = useState<Problem | null>(null);
	const [unblockFailed, setUnblockFailed] = useState(false);
	const { owner } = friends.account;
	const load = () => {
		setLoadProblem(null);
		friends.blockedPeople().then(setPeople, (error) => setLoadProblem(problemOf(error) ?? "unavailable"));
	};
	useEffect(load, [owner]);
	const nameOf = ({ name }: BlockedPerson) => name ?? "Name not in this browser";
	const unblock = (person: BlockedPerson) => {
		friends.unblock(person).then(() => setPeople((people) => people!.filter(({ id }) => id !== person.id)), () => setUnblockFailed(true));
	};
	return (
		<Page title="Blocked people" color="blue" back="/settings">
			{people?.length ? (
				<CardGroup note={people.some(({ name }) => name === null) ? "The names are saved only in the browser or on the phone where you blocked someone." : null}>
					{people.map((person) => <button key={person.id} type="button" class="row" onClick={() => setSelected(person)}><span class="grow">{nameOf(person)}</span><span class="action">Unblock</span></button>)}
				</CardGroup>
			) : loadProblem ? <>
				<EmptyNote icon="offline" title={loadProblem === "noConnection" ? "No connection" : "Could not load the list"} />
				<button type="button" class="btn outline" onClick={load}>Try again</button>
			</> : !people ? <Spinner /> : <EmptyNote icon="hand" title="Nobody is blocked" />}
			{selected && (
				<Confirm title={`Unblock ${nameOf(selected)}?`} text="You do not become friends again. One of you needs a new invite for that."
					choices={[{ title: "Unblock", run: () => unblock(selected) }]} onCancel={() => setSelected(null)} />
			)}
			{unblockFailed && <Alert title="Not unblocked" text="Try again when you have a connection." onClose={() => setUnblockFailed(false)} />}
		</Page>
	);
}
