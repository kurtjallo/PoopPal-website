// Everything that accounts, backup, and friends need from the server. Mirrors AccountServer.swift, FriendServer.swift, and Login.swift.
import type { Friend, ShareLevel } from "../friends/friend.ts";
import type { LogEntry } from "../model/logEntry.ts";
import type { LoginKind } from "../storage/settings.ts";

export type Problem =
	| "noConnection"
	/** The login is missing or expired. The person must sign in again. */
	| "signedOut"
	/** The server does not accept this data, now or later. Other data can still work. */
	| "refused"
	/** The name holds a word that the server does not allow. */
	| "nameNotAllowed"
	/** The server does not say which of the two is wrong, or if the account exists. */
	| "wrongEmailOrPassword"
	| "emailNotConfirmed"
	/** This is not an email address, or the server cannot send to it. */
	| "badEmail"
	/** The code is wrong, used, or too old. */
	| "wrongCode"
	| "weakPassword"
	/** The code was right, but the server did not confirm the new password. The account can then have no password. */
	| "passwordNotSaved"
	/** Cloudflare did not confirm that this is a person, or the token was used or too old. */
	| "robotCheckFailed"
	| "tooManyTries"
	/** A problem on the server. The same call can work later. */
	| "unavailable";

/** Holds only the kind of the problem, because the text of an error can quote what the person typed. */
export class ServerError extends Error {
	readonly problem: Problem;
	constructor(problem: Problem) {
		super(problem);
		this.problem = problem;
	}
}

export const problemOf = (error: unknown): Problem | null => error instanceof ServerError ? error.problem : null;

export type CodePurpose = "newAccount" | "forgottenPassword";

/** Everything that the server needs to sign one person in. `robotToken` is from the check for robots, if there is one. */
export type Login =
	/** What Google signs for the app. It is used once and never saved. */
	| { readonly kind: "google"; readonly idToken: string; readonly nonce: string; readonly name: string }
	| { readonly kind: "email"; readonly email: string; readonly password: string; readonly robotToken?: string }
	/** The password is saved only after the code proved whose email it is. */
	| { readonly kind: "email"; readonly email: string; readonly code: string; readonly newPassword: string; readonly purpose: CodePurpose };

export interface Profile {
	readonly name: string;
	readonly timeZone: string;
	readonly isSharingPaused: boolean;
}

export interface DownloadedEntry {
	readonly id: string;
	/** Null if a newer version of the app saved something that this version does not know. */
	readonly entry: LogEntry | null;
}

/** Every call that takes an owner fails with `signedOut` if a different person is signed in. */
export interface Server {
	/** The saved login in this browser. Reads no network, and the login may have expired. */
	signedInUser(): string | null;
	/** With a code, this also saves the new password. If that fails, a login can be left, and the caller must sign out. */
	signIn(login: Login): Promise<string>;
	/**
	 * Sends a code by email. The account does not work before `signIn` gets the code.
	 * If the email already has an account, nothing is sent, and this does not say so. The answer of the login service itself
	 * is different, and nothing can hide that. The check for robots stops a script from asking about many addresses.
	 */
	signUp(email: string, password: string, robotToken?: string): Promise<void>;
	/**
	 * Sends a new code. Like `signUp`, it does not say if the email has an account.
	 * So it also says nothing if the last email to this address was sent less than a minute ago. That code still works.
	 */
	sendCode(email: string, purpose: CodePurpose, robotToken?: string): Promise<void>;
	/** Removes the login from this browser at once, before it returns. The promise ends when the server knows, or cannot be reached. */
	signOut(): Promise<void>;

	/** Null means that the account does not exist, or that sign-up never finished. */
	profile(owner: string): Promise<Profile | null>;
	/** Creates the profile, or changes the name and time zone of the one that exists. */
	saveProfile(owner: string, name: string, timeZone: string): Promise<void>;
	/** Fails with `nameNotAllowed` if the name holds an offensive word. `saveProfile` does too. */
	saveName(owner: string, name: string): Promise<void>;
	saveTimeZone(owner: string, timeZone: string): Promise<void>;
	saveSharingPaused(owner: string, isPaused: boolean): Promise<void>;

	upload(owner: string, entry: LogEntry): Promise<void>;
	deleteEntry(owner: string, id: string): Promise<void>;
	/** Tells friends about new poops. A failure is not worth reporting, because the log is already safe. */
	notifyFriends(): Promise<void>;
	/** One page in ID order. An empty page means the end. */
	entries(owner: string, after: string | null): Promise<DownloadedEntry[]>;
	deletedEntries(owner: string, after: string | null): Promise<string[]>;

	/** Every way in which the signed-in person can sign in. Empty if the server does not answer. */
	loginKinds(): Promise<LoginKind[]>;
	/** The tab can close before the answer, so the login leaves this browser first. It comes back only if the deletion was not confirmed. */
	deleteAccount(owner: string): Promise<void>;

	friends(owner: string): Promise<Friend[]>;
	setLevel(owner: string, friend: string, level: ShareLevel): Promise<void>;
	removeFriend(owner: string, friend: string): Promise<void>;
	block(owner: string, person: string): Promise<void>;
	unblock(owner: string, person: string): Promise<void>;
	/** IDs only. The server does not tell the names. */
	blockedPeople(owner: string): Promise<string[]>;
	/** `refused` means too many reports today. */
	report(owner: string, person: string, reason: string): Promise<void>;
	/** Returns the code. `refused` means too many open invites. */
	createInvite(owner: string): Promise<string>;
	/** `refused` means that the code does not work. The server does not say why. */
	acceptInvite(owner: string, code: string): Promise<void>;
}
