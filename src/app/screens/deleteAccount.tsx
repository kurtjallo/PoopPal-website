// Deletes the account. Mirrors Settings/DeleteAccountView.swift.
import { useEffect, useState } from "preact/hooks";
import type { Account } from "../account/account.ts";
import { problemOf } from "../account/server.ts";
import { CardGroup, TextRow } from "../ui/cards.tsx";
import { Alert, Confirm, Sheet, Spinner } from "../ui/dialog.tsx";
import { useTask } from "../ui/hooks.ts";
import { ExportButton } from "./export.tsx";

export function DeleteAccountSheet({ account, onClose }: { account: Account; onClose: () => void }) {
	/** Deleting the account deletes the only copy of logs that are not in this browser yet. */
	const [wholeLog, setWholeLog] = useState<"downloading" | "here" | "maybeIncomplete">("downloading");
	const [usesApple, setUsesApple] = useState(false);
	const [isConfirming, setConfirming] = useState(false);
	const [isDeleted, setDeleted] = useState(false);
	const { isBusy, run, errorText, clearError } = useTask((error) => problemOf(error) === "signedOut"
		? "Your login ended, so the app could not delete your account. Sign in again, and then delete it. If the app then asks for your name, your account was already deleted."
		// The server can finish a deletion even if its answer never comes.
		: "The app could not confirm that your account is deleted. Check your connection, and then try again.");

	const download = async () => {
		setWholeLog("downloading");
		setUsesApple(await account.usesApple());
		setWholeLog(await account.downloadWholeLog() ? "here" : "maybeIncomplete");
	};
	useEffect(() => { void download(); }, []);

	const erase = () => run(async () => { await account.store.eraseLog(); onClose(); }, () => "The log in this browser was not deleted. Try again.");
	return (
		<Sheet title={isDeleted ? "Deleted" : "Delete account?"} action={isDeleted ? undefined : "Cancel"} isBusy={isBusy} onDismiss={onClose}>
			{isDeleted ? <>
				<CardGroup>
					<TextRow>Your account is deleted. If others made reports about you, those can stay on the server for up to a year.</TextRow>
					{usesApple && <TextRow>The Apple login may not be cancelled. To remove it, open the Settings app on your iPhone, tap your name, and tap <strong>Sign in with Apple</strong>. If PoopPal is there, choose it, tap <strong>Delete</strong>, and confirm.</TextRow>}
				</CardGroup>
				<CardGroup note="If you delete the log now, there is no copy left unless you exported one.">
					<button type="button" class="row action" onClick={onClose}>Keep the log in this browser</button>
					<button type="button" class="row danger" onClick={erase}>Delete the log in this browser</button>
				</CardGroup>
			</> : <>
				<CardGroup>
					<TextRow>This deletes your account, your backup, your name, your friends, and everything else on the server, except reports that others made about you. It cannot be undone.</TextRow>
					<TextRow>The log in this browser stays, but you need a new account to open it here again. You can delete it in the next step.</TextRow>
				</CardGroup>
				<CardGroup note="Save a copy first if you want to keep one.">
					{wholeLog === "downloading" ? <div class="row"><Spinner label="Getting your whole log" /><span>Getting your whole log</span></div> : <>
						{wholeLog === "maybeIncomplete" && <>
							<TextRow>The app could not get your whole backup. Logs from another device may be missing here. If you delete your account now, those logs are gone for good.</TextRow>
							<button type="button" class="row action" onClick={download}>Try again</button>
						</>}
						<ExportButton />
					</>}
				</CardGroup>
				<CardGroup><button type="button" class="row danger" disabled={wholeLog === "downloading"} onClick={() => setConfirming(true)}>Delete account</button></CardGroup>
			</>}
			{isConfirming && (
				<Confirm title="Delete your account?" text="This cannot be undone." onCancel={() => setConfirming(false)}
					choices={[{ title: "Delete account", isDestructive: true, run: () => run(async () => { await account.deleteAccount(); setDeleted(true); }) }]} />
			)}
			{errorText && <Alert title="That did not work" text={errorText} onClose={clearError} />}
		</Sheet>
	);
}
