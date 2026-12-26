// The optional account, and the backup that comes with it. The log works the same without it. Mirrors Account/Account.swift.
//
// A log belongs to one account from its first upload until you delete the log or that account.
// Only that account can receive it. Signing out does not change this.
import { Observable } from "../observable.ts";
import type { EntryStore } from "../storage/entryStore.ts";
import type { LoginKind, Settings } from "../storage/settings.ts";
import { Stopped, type Sync, download, upload } from "./logSync.ts";
import { type CodePurpose, type Login, type Profile, type Server, ServerError, problemOf } from "./server.ts";
import { type SyncLock, noSyncLock } from "./syncLock.ts";

export type Backup =
	| { readonly kind: "running" }
	| { readonly kind: "done"; readonly at: number }
	| { readonly kind: "waitingForConnection" }
	/** It runs again when you open the app or log something. */
	| { readonly kind: "failed" };

/** What must be answered before a sign-in can finish. Nothing is uploaded until then. */
export type SignInQuestion =
	| { readonly kind: "name"; readonly suggestion: string }
	/** The log in this browser belongs to someone else's account. */
	| { readonly kind: "replaceLog" }
	/**
	 * The log belongs to an account that someone asked to delete here, but the answer got lost.
	 * The app cannot know if this is the same person, so it must ask before it adds the log.
	 */
	| { readonly kind: "keepLog" };

/** All tabs share one login. Without this, a second tab would drop the login of a sign-in that the first one has not finished. */
export interface SignInLock {
	hold(): void;
	release(): void;
	isHeld(): Promise<boolean>;
}

const noLock: SignInLock = { hold() {}, release() {}, isHeld: async () => false };

export const currentTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";

export class Account extends Observable {
	readonly store: EntryStore;
	phase: "signedOut" | "signedIn";
	backup: Backup = { kind: "running" };
	profile: Profile | null = null;
	question: SignInQuestion | null = null;
	/** True if the account was deleted somewhere else. */
	accountDisappeared = false;
	/** True if a sign-out should have deleted the log here, and could not. */
	logWasNotErased = false;
	/** Runs after someone signed in, signed out, or deleted the account. */
	onOwnerChange: () => void = () => {};

	readonly #server: Server;
	readonly #settings: Settings;
	readonly #lock: SignInLock;
	readonly #syncLock: SyncLock;
	#signingIn: { user: string; login: LoginKind; suggestedName: string; profile: Profile | null; mayReplaceLog: boolean; keepsLog: boolean } | null = null;
	#isChangingAccount = false;
	#syncing: Promise<void> | null = null;
	#stop = new AbortController();
	#needsSync = false;
	#needsDownload = false;
	/** False if the last download had logs that this version of the app cannot read. */
	#couldReadWholeBackup = true;
	/** Goes up before and after each change of the pause switch. */
	#pauseChanges = 0;
	#nameChanges = 0;

	constructor(store: EntryStore, server: Server, settings: Settings, lock: SignInLock = noLock, syncLock: SyncLock = noSyncLock) {
		super();
		this.store = store;
		this.#server = server;
		this.#settings = settings;
		this.#lock = lock;
		this.#syncLock = syncLock;
		const isSignedIn = store.owner !== null && server.signedInUser() === store.owner;
		this.phase = isSignedIn && !settings.hasUnfinishedSignIn ? "signedIn" : "signedOut";
	}

	/** The signed-in person. Null while signed out. */
	get owner(): string | null { return this.phase === "signedIn" ? this.store.owner : null; }
	get lastLogin(): LoginKind | null { return this.#settings.lastLogin; }
	/** The log is linked to an account, but nobody is signed in. */
	get isBackupPaused(): boolean { return this.phase === "signedOut" && this.store.owner !== null; }
	/** True while a backup or a change of the account runs, or waits for an answer of the person. */
	get isBusy(): boolean { return this.#syncing !== null || this.#isChangingAccount || this.question !== null || this.isChangingPause; }
	get isChangingPause(): boolean { return this.#pauseChanges % 2 === 1; }

	/** Call this each time the app comes to the front. */
	async appOpened(): Promise<void> {
		// Another tab can have finished a sign-in while this page slept. With the old owner, this page would end that login.
		await this.store.reload().catch(() => {});
		// This comes first. A sign-in can start during a wait, and nothing may wait between the checks below and the sign-out.
		const isSigningInElsewhere = await this.#lock.isHeld();
		// A sign-in can stop halfway. Such a login has no consent, so it must not be used.
		const user = this.#server.signedInUser();
		if (!isSigningInElsewhere && this.phase === "signedOut" && !this.#isChangingAccount && !this.#signingIn
			&& user && (user !== this.store.owner || this.#settings.hasUnfinishedSignIn)) {
			await this.#server.signOut();
			// A new sign-in can start in the meantime.
			if (!this.#isChangingAccount && !this.#signingIn) this.#settings.hasUnfinishedSignIn = false;
		}
		this.sync(true);
	}

	// Sign in and out

	/** Blocks every other change of the account until `step` ends. */
	async #changeAccount<Value>(step: () => Promise<Value>): Promise<Value> {
		this.#isChangingAccount = true;
		try {
			return await step();
		} finally {
			this.#isChangingAccount = false;
			this.changed();
		}
	}

	/**
	 * Call this only after the person agreed to the backup.
	 * Afterwards, either the phase is "signedIn", or `question` holds the next step.
	 */
	async signIn(login: Login): Promise<void> {
		if (this.phase !== "signedOut" || this.#isChangingAccount) return;
		await this.#changeAccount(async () => {
			this.accountDisappeared = false;
			this.#lock.hold();
			this.#settings.hasUnfinishedSignIn = true;
			try {
				const user = await this.#server.signIn(login);
				const profile = await this.#server.profile(user);
				const suggestedName = login.kind === "google" ? login.name : "";
				this.#signingIn = { user, login: login.kind, suggestedName, profile, mayReplaceLog: false, keepsLog: false };
				await this.#finishSignIn();
			} catch (error) {
				await this.#dropSignIn();
				throw error;
			}
		});
	}

	/** Sends a code by email. The code and the password then go to `signIn`. */
	async signUp(email: string, password: string, robotToken?: string): Promise<void> {
		if (this.phase === "signedOut") await this.#server.signUp(email, password, robotToken);
	}

	async sendCode(email: string, purpose: CodePurpose, robotToken?: string): Promise<void> {
		if (this.phase === "signedOut") await this.#server.sendCode(email, purpose, robotToken);
	}

	/** Creates the profile. If this fails, the question stays, so the person can try again. */
	async answerName(name: string): Promise<void> {
		const signingIn = this.#signingIn;
		if (!signingIn || this.#isChangingAccount) return;
		await this.#changeAccount(async () => {
			const timeZone = currentTimeZone();
			await this.#server.saveProfile(signingIn.user, name, timeZone);
			signingIn.profile = { name, timeZone, isSharingPaused: false };
			await this.#finishSignIn();
		});
	}

	/** The person agreed to delete the log in this browser, which belongs to another account. */
	async answerReplaceLog(): Promise<void> {
		if (!this.#signingIn || this.#isChangingAccount) return;
		this.#signingIn.mayReplaceLog = true;
		await this.#changeAccount(() => this.#finishSignIn());
	}

	/** The person said that the log is theirs. It joins the new account. */
	async answerKeepLog(): Promise<void> {
		if (!this.#signingIn || this.question?.kind !== "keepLog" || this.#isChangingAccount) return;
		this.#signingIn.keepsLog = true;
		await this.#changeAccount(() => this.#finishSignIn());
	}

	async cancelSignIn(): Promise<void> {
		if (!this.#signingIn || this.#isChangingAccount) return;
		// The next sign-in must not start before this one is gone.
		await this.#changeAccount(() => this.#dropSignIn());
	}

	async #dropSignIn(): Promise<void> {
		this.#signingIn = null;
		this.question = null;
		await this.#server.signOut();
		this.#settings.hasUnfinishedSignIn = false;
		this.#lock.release();
	}

	/** Asks the next open question, or links the log to the account and starts the backup. */
	async #finishSignIn(): Promise<void> {
		const [signingIn, store] = [this.#signingIn, this.store];
		if (!signingIn) return;
		const isOther = store.owner !== null && store.owner !== signingIn.user;
		if (isOther && !signingIn.mayReplaceLog && !signingIn.keepsLog && (store.entries.length > 0 || store.waitingCount > 0)) {
			this.question = { kind: store.owner === this.#settings.deletionAsked ? "keepLog" : "replaceLog" };
			return;
		}
		if (!signingIn.profile) {
			this.question = { kind: "name", suggestion: signingIn.suggestedName };
			return;
		}
		if (isOther) await (signingIn.keepsLog ? store.unlink() : store.eraseLog());
		await store.link(signingIn.user);
		this.profile = signingIn.profile;
		this.#settings.lastLogin = signingIn.login;
		this.#settings.hasUnfinishedSignIn = false;
		this.#signingIn = null;
		this.#lock.release();
		this.question = null;
		this.phase = "signedIn";
		this.#isChangingAccount = false;
		this.onOwnerChange();
		this.sync(true);
	}

	/**
	 * The log stays linked to its account unless it is erased here.
	 * The tab can close at any moment, so the login goes away first and at once, and nothing here waits for the network.
	 * If the log went first, a login could be left, and the backup would bring the log back.
	 */
	async signOut(erasingLog: boolean): Promise<void> {
		if (this.phase !== "signedIn" || this.#isChangingAccount || !this.store.owner) return;
		await this.#changeAccount(async () => {
			this.#stopSync();
			void this.#server.signOut();
			this.#settings.deletionAsked = null;
			this.phase = "signedOut";
			this.profile = null;
			if (erasingLog) await this.#eraseLog();
			this.onOwnerChange();
		});
	}

	/** After `logWasNotErased`. */
	async eraseLogAgain(): Promise<void> {
		if (this.phase === "signedOut" && !this.#isChangingAccount) await this.#changeAccount(() => this.#eraseLog());
	}

	/** The person has read `logWasNotErased`, and leaves the log where it is. */
	keepLogAfterAll(): void {
		this.logWasNotErased = false;
		this.changed();
	}

	async #eraseLog(): Promise<void> {
		this.logWasNotErased = await this.store.eraseLog().then(() => false, () => true);
	}

	// Delete the account

	/** True if someone used Apple on an iPhone. Only the iPhone app can cancel that login. */
	async usesApple(): Promise<boolean> { return (await this.#server.loginKinds()).includes("apple"); }

	/** The log in this browser stays. It is no longer linked, so it can join a new account later. */
	async deleteAccount(): Promise<void> {
		// An earlier try worked, but its answer got lost.
		if (this.accountDisappeared) return;
		const { owner } = this;
		if (!owner || this.#isChangingAccount) throw new ServerError("signedOut");
		await this.#changeAccount(async () => {
			this.#stopSync();
			this.#settings.deletionAsked = owner;
			try {
				await this.#server.deleteAccount(owner);
			} catch (error) {
				// The answer can get lost after the server finished. A missing profile proves that the account is gone.
				const isGone = await this.#server.profile(owner).then((profile) => profile === null, () => false);
				if (!isGone) {
					this.#isChangingAccount = false;
					this.sync();
					throw error;
				}
			}
			await this.#forgetAccount();
		});
	}

	async #forgetAccount(): Promise<void> {
		this.phase = "signedOut";
		this.profile = null;
		try {
			await this.store.unlink();
		} catch {
			// The login stays, so the next start finds the missing account and tries this again.
			return;
		}
		this.#settings.deletionAsked = null;
		this.#settings.lastLogin = null;
		void this.#server.signOut();
		this.onOwnerChange();
	}

	// Change the profile

	/** The profile shows the new name only after the server saved it. */
	async changeName(name: string): Promise<void> {
		const { owner } = this;
		if (!owner || this.#isChangingAccount) throw new ServerError("signedOut");
		await this.#server.saveName(owner, name);
		this.#nameChanges++;
		if (this.store.owner === owner && this.profile) this.profile = { ...this.profile, name };
		this.changed();
	}

	/**
	 * The profile shows a pause only after the server confirmed it.
	 * If the answer gets lost and the server cannot be asked again, this assumes that friends can see your poops.
	 */
	async setSharingPaused(isPaused: boolean): Promise<void> {
		const { owner } = this;
		if (!owner || this.#isChangingAccount) throw new ServerError("signedOut");
		if (this.isChangingPause) return;
		const show = (isSharingPaused: boolean) => {
			if (this.store.owner === owner && this.profile) this.profile = { ...this.profile, isSharingPaused };
		};
		this.#pauseChanges++;
		this.changed();
		try {
			await this.#server.saveSharingPaused(owner, isPaused);
			show(isPaused);
		} catch (error) {
			const actual = await this.#server.profile(owner).then((profile) => profile?.isSharingPaused, () => undefined);
			show(actual ?? false);
			if (actual !== isPaused) throw error;
		} finally {
			this.#pauseChanges++;
			this.changed();
		}
	}

	// Backup

	/** Starts a backup, or adds another round to the one that is running. Never blocks logging. */
	sync(downloading = false): void {
		if (this.phase !== "signedIn" || this.#isChangingAccount || !this.store.owner) return;
		this.#needsSync = true;
		this.#needsDownload ||= downloading;
		if (this.#syncing) return;
		const [owner, stop] = [this.store.owner, new AbortController()];
		this.#stop = stop;
		// Also while it waits for another tab.
		this.backup = { kind: "running" };
		this.changed();
		this.#syncing = this.#syncLock(stop, (isAlive) => this.#runSync(owner, stop.signal, isAlive)).then((hasEnded) => {
			this.#syncing = null;
			this.changed();
			// Another account can sign in while this one still ends.
			if (this.#needsSync || !hasEnded) this.sync();
		});
	}

	/** Returns false if logs from another device, or from a newer version of the app, may be missing here. */
	async downloadWholeLog(): Promise<boolean> {
		this.sync(true);
		await this.#syncing;
		return this.phase === "signedIn" && !this.#needsDownload && this.#couldReadWholeBackup;
	}

	/** Waits until nothing is running. For tests. */
	async waitForSync(): Promise<void> { await this.#syncing; }

	/** A request can still be on its way. Its answer then changes nothing, and the next backup starts after it. */
	#stopSync(): void {
		this.#stop.abort();
		this.#needsSync = false;
		this.#needsDownload = false;
	}

	async #runSync(owner: string, signal: AbortSignal, isAlive: () => void): Promise<void> {
		const goOn = () => {
			if (signal.aborted) throw new Stopped();
			isAlive();
		};
		const sync: Sync = { owner, store: this.store, server: this.#server, goOn };
		try {
			let refused = 0;
			while (this.#needsSync) {
				this.#needsSync = false;
				const [pauseChange, nameChange] = [this.#pauseChanges, this.#nameChanges];
				const answer = await this.#server.profile(owner);
				goOn();
				if (!answer) {
					this.accountDisappeared = true;
					return await this.#forgetAccount();
				}
				// This answer can be older than a change that finished in the meantime.
				this.profile = {
					...answer,
					isSharingPaused: pauseChange !== this.#pauseChanges && this.profile ? this.profile.isSharingPaused : answer.isSharingPaused,
					name: nameChange !== this.#nameChanges && this.profile ? this.profile.name : answer.name,
				};
				this.#settings.deletionAsked = null;
				this.changed();
				await this.#updateTimeZone(owner, signal);
				refused = await upload(sync);
				goOn();
				if (this.#needsDownload) {
					this.#couldReadWholeBackup = await download(sync);
					this.#needsDownload = false;
				}
			}
			this.backup = refused === 0 ? { kind: "done", at: Date.now() } : { kind: "failed" };
		} catch (error) {
			// Another person can be signed in by now.
			if (signal.aborted) return;
			const problem = problemOf(error);
			if (problem === "signedOut") {
				this.phase = "signedOut";
				this.profile = null;
			} else {
				this.backup = { kind: problem === "noConnection" ? "waitingForConnection" : "failed" };
			}
		}
		// Not after a deleted account, because another account can sign in while that one still signs out.
		this.#needsSync = false;
	}

	/** Decides what "today" means for friends. A failure must not stop the backup. */
	async #updateTimeZone(owner: string, signal: AbortSignal): Promise<void> {
		const timeZone = currentTimeZone();
		if (!this.profile || this.profile.timeZone === timeZone) return;
		try {
			await this.#server.saveTimeZone(owner, timeZone);
			if (!signal.aborted) this.profile = { ...this.profile, timeZone };
		} catch { /* the next backup tries again */ }
	}
}
