// What an adult sees until they are signed in. The app needs an account, so nothing else opens before that.
// Only the web app has this page. Someone from 13 to 17 never sees it, because accounts are for adults.
import { useApp } from "../context.ts";
import { Mascot } from "../ui/art.tsx";
import { CardGroup } from "../ui/cards.tsx";
import { useFocus } from "../ui/hooks.ts";
import { doctorReminder } from "../words.ts";
import { ExportButton } from "./export.tsx";

export function SignUpPage() {
	const { account, store, openSignIn, askAgeAgain } = useApp();
	const { isBackupPaused, lastLogin, accountDisappeared } = account!;
	const wasHere = isBackupPaused || lastLogin !== null;
	const heading = useFocus<HTMLHeadingElement>();
	return (
		<main class="page home purple no-tabs">
			<header class="tiles"><h1 class="bubble" ref={heading} tabIndex={-1}>{wasHere ? "Welcome back!" : "Sign up to start"}</h1><Mascot mood="hello" /></header>
			<div class="column">
				{accountDisappeared && <p class="center">Your account was deleted.</p>}
				<p class="center">{wasHere ? "Sign in to open your log." : "Your account keeps a backup of your log, and lets you add friends."}</p>
				{wasHere ? <button type="button" class="btn main" onClick={() => openSignIn("Sign in")}>Sign in again</button> : <>
					<button type="button" class="btn main" onClick={() => openSignIn("Sign up")}>Sign up</button>
					<button type="button" class="btn outline" onClick={() => openSignIn("Sign in")}>I already have an account</button>
				</>}
				{/* Not after a sign-out, because the next person at this computer could open the log of the last one. */}
				{store.entries.length > 0 && !isBackupPaused && <CardGroup note="The log in this browser joins your account when you sign in."><ExportButton /></CardGroup>}
				<p class="supporting center"><a class="action" href="/privacy/" target="_blank" rel="noopener">Privacy policy</a> · <a class="action" href="/support/" target="_blank" rel="noopener">Support</a></p>
				{!isBackupPaused && <button type="button" class="btn quiet action" onClick={askAgeAgain}>Change your age</button>}
				<p class="supporting center">{doctorReminder}</p>
			</div>
		</main>
	);
}
