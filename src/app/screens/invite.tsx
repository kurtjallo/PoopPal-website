// Sends an invite, and accepts one. Mirrors InviteView and AcceptInviteView in the iPhone app.
import { useState } from "preact/hooks";
import { problemOf } from "../account/server.ts";
import { useApp } from "../context.ts";
import type { Friends } from "../friends/friends.ts";
import { type OpenedInvite, inviteLink } from "../friends/invite.ts";
import { Mascot, type Mood } from "../ui/art.tsx";
import { CardGroup, Row } from "../ui/cards.tsx";
import { onPurpose } from "../ui/clicks.ts";
import { Alert, Sheet } from "../ui/dialog.tsx";
import { useTask } from "../ui/hooks.ts";

/** Most people who get here are new. The next page also has "I already have an account". */
function SignUpButton() {
	const { account, openSignIn } = useApp();
	return account!.isBackupPaused
		? <button type="button" class="btn main" onClick={() => openSignIn()}>Sign in again</button>
		: <button type="button" class="btn main" onClick={() => openSignIn("Sign up")}>Sign up</button>;
}

/** What both people see after an invite. The screens for sending and accepting show the same words. */
const InvitePoints = ({ isSharingPaused }: { isSharingPaused: boolean }) => (
	<CardGroup>
		<Row title="What they see" detail={`How many times you pooped today, and the time of each. If there are none today, they see the time of your last poop.${isSharingPaused ? " Sharing is paused now, so this starts when you turn it on again." : ""}`} />
		<Row title="What you see" detail="The same about them." />
		<Row title="What stays private" detail="Shape, size, and color, unless you choose to share them. Symptoms are never shared." />
		<Row title="How to stop" detail="You can share less, pause, or remove a friend at any time." />
	</CardGroup>
);

/** Explains sharing, creates a link, and sends it. */
export function InviteSheet({ friends, onClose }: { friends: Friends; onClose: () => void }) {
	const { account } = useApp();
	const [link, setLink] = useState<string | null>(null);
	const [isCopied, setCopied] = useState(false);
	const { isBusy, run, errorText, setErrorText, clearError } = useTask((error) => {
		switch (problemOf(error)) {
			case "refused": return "You already have 10 open invites. Wait until one is used or expires.";
			case "noConnection": return "There is no connection. Try again later.";
			default: return "The link was not created. Try again later.";
		}
	});
	const create = () => run(async () => setLink(inviteLink(location.origin, await friends.createInvite())));

	async function send(link: string) {
		try {
			if (canShare) return await navigator.share({ url: link });
			await navigator.clipboard.writeText(link);
			setCopied(true);
		} catch (error) {
			// The person closed the share sheet.
			if ((error as Error).name !== "AbortError") setErrorText("The link was not copied. Try again.");
		}
	}
	/** A computer has no share sheet that is worth it, so it copies the link. */
	const canShare = typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches;

	return (
		<Sheet title="Invite a friend" action={link ? "Done" : "Not now"} isBusy={isBusy} onDismiss={onClose} bottom={
			!account!.owner ? <>
				<p class="supporting center">You need an account to add a friend.</p>
				<SignUpButton />
			</> : link ? <>
				<p class="supporting center" role="status">{isCopied ? "The link is copied. Paste it in a message to your friend." : "Your link is ready. Send it now, because the app cannot show it again."}</p>
				<button type="button" class="btn main" onClick={() => send(link)}>{canShare ? "Send the link" : "Copy the link"}</button>
			</> : <button type="button" class="btn main" onClick={create}>Create a link</button>
		}>
			<Mascot mood="friends" />
			<InvitePoints isSharingPaused={account!.profile?.isSharingPaused === true} />
			<p class="supporting">The link works once and expires after 48 hours. Anyone who has it can use it, so send it to one person.</p>
			{errorText && <Alert title="That did not work" text={errorText} onClose={clearError} />}
		</Sheet>
	);
}

/** Opens after an invite link. Nothing is accepted until the person agrees. */
export function AcceptInviteSheet({ invite, onClose }: { invite: OpenedInvite; onClose: () => void }) {
	const { account, friends, ageGroup } = useApp();
	/** The name of the new friend, or an empty text if you were friends already. */
	const [friendName, setFriendName] = useState<string | null>(null);
	const [hasFailed, setFailed] = useState(false);
	const { isBusy, run, errorText, clearError } = useTask((error) => {
		switch (problemOf(error)) {
			case "noConnection": return "There is no connection. Try again.";
			case "signedOut": return "Your login expired. Sign in again, and then accept the invite.";
			default: return "The invite was not accepted. Try again later.";
		}
	});

	const message = (title: string, text: string, mood: Mood = "friends") => (
		<Sheet title={title} onDismiss={onClose} bottom={<button type="button" class="btn main" onClick={onClose}>Done</button>}>
			<Mascot mood={mood} />
			<p class="muted center">{text}</p>
		</Sheet>
	);
	if (!friends) {
		return ageGroup === "teen"
			? message("Friends are for people who are 18 or over", "Your log stays in this browser, and nobody else sees it.")
			: message("You cannot add friends yet", "This version of the app has no accounts.");
	}
	if (friendName !== null) return message(friendName ? `You and ${friendName} are friends` : "You are friends", "Tap your friend on the Friends tab to change what you share.");
	if (invite.kind === "broken" || hasFailed) return message("This invite does not work", "Ask your friend for a new link. A link works once and expires after 48 hours.", "oops");

	const accept = () => run(async () => {
		try {
			setFriendName((await friends.accept(invite.code))?.name ?? "");
		} catch (error) {
			if (problemOf(error) !== "refused") throw error;
			setFailed(true);
		}
	});
	return (
		<Sheet title="Share with a friend?" action="Not now" isBusy={isBusy} onDismiss={onClose} bottom={
			account!.owner ? <button type="button" class="btn main" onClick={onPurpose(accept)}>Add friend</button> : <>
				<p class="supporting center">You need an account to add a friend. After you sign in, you can still say no.</p>
				<SignUpButton />
			</>
		}>
			<p>Someone sent you an invite. Accept it only if you know who it is from.</p>
			<InvitePoints isSharingPaused={account!.profile?.isSharingPaused === true} />
			{errorText && <Alert title="That did not work" text={errorText} onClose={clearError} />}
		</Sheet>
	);
}
