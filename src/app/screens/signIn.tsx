// Asks for consent, signs in, and then asks whatever else is needed. Closing it leaves you signed out.
// Mirrors SignInView, SignInButtons, and EmailSignIn in the iPhone app.
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Account } from "../account/account.ts";
import { type GoogleAnswer, startGoogle } from "../account/google.ts";
import { cleanCode, cleanEmail, isPasswordAllowed, passwordRule } from "../account/names.ts";
import { Cancelled, RobotCheck } from "../account/robotCheck.ts";
import { type CodePurpose, type Login, ServerError, problemOf } from "../account/server.ts";
import { type SignInTitle, useApp } from "../context.ts";
import type { LoginKind } from "../storage/settings.ts";
import { Mascot } from "../ui/art.tsx";
import { CardGroup, TextRow } from "../ui/cards.tsx";
import { Alert, Confirm, Sheet } from "../ui/dialog.tsx";
import { useChanges, useNow, useTask } from "../ui/hooks.ts";
import { Icon } from "../ui/icons.tsx";
import { signInProblem } from "../words.ts";
import { ExportButton } from "./export.tsx";
import { PrivacyPoints } from "./privacy.tsx";
import { NameForm } from "./settings.tsx";

/** The person types a code from an email, so no page opens from a link. */
type EmailStep =
	| { readonly kind: "signUp" | "signIn" | "forgotPassword" | "newPassword" }
	/** Holds the password until the code proves whose email it is. */
	| { readonly kind: "newAccountCode"; readonly password: string };

const previous: Record<EmailStep["kind"], EmailStep | null> = {
	signUp: null, signIn: null, forgotPassword: { kind: "signIn" }, newAccountCode: { kind: "signUp" }, newPassword: { kind: "forgotPassword" },
};

const titles: Record<EmailStep["kind"], string> = {
	signUp: "New account", signIn: "Sign in", forgotPassword: "Forgot password", newAccountCode: "Your code", newPassword: "New password",
};

/** The names of the kinds in a sentence. */
const kindNames: Record<LoginKind, string> = { apple: "Apple", google: "Google", email: "email" };

export function SignInSheet({ title, account, google, inviteCode, onClose }: {
	title: SignInTitle;
	account: Account;
	/** What Google sent back, if this page just came from there. */
	google: GoogleAnswer | null;
	/** An invite that waits for the sign-in. */
	inviteCode: string | null;
	onClose: () => void;
}) {
	const { config, store } = useApp();
	const [emailStep, setEmailStep] = useState<EmailStep | null>(null);
	const [email, setEmail] = useState("");
	const [nextCodeAt, setNextCodeAt] = useState(0);
	const [robotCheck] = useState(() => new RobotCheck());
	const { isBusy, run, errorText, setErrorText, clearError } = useTask((error) => signInProblem(error, config.googleClientID !== null));
	useChanges(robotCheck);

	const step = (work: () => Promise<void>) => run(async () => {
		try {
			await work();
		} catch (error) {
			if (!(error instanceof Cancelled)) throw error;
		}
		if (account.phase === "signedIn") onClose();
	});
	const signIn = (login: Login) => step(async () => {
		await account.signIn(login);
		// The password goes away as soon as the sign-in worked.
		setEmailStep(null);
	});

	useEffect(() => {
		if (google?.kind === "login") void signIn({ kind: "google", idToken: google.idToken, nonce: google.nonce, name: google.name });
		if (google?.kind === "failed") setErrorText(signInProblem(new ServerError("unavailable"), true));
	}, []);

	const continueWithGoogle = () => step(async () => {
		// Otherwise the browser would replace the app with its own page about the connection.
		if (!navigator.onLine) throw new ServerError("noConnection");
		location.assign(await startGoogle(config.googleClientID!, `${location.origin}/app/`, inviteCode, sessionStorage));
		// The page stays busy until Google's page opens.
		await new Promise((done) => setTimeout(done, 10_000));
	});

	// The email pages let nothing else through.
	const address = cleanEmail(email) ?? "";
	const robotToken = async () => config.robotCheckKey ? robotCheck.token(config.robotCheckKey) : undefined;
	const codeWasSent = (next?: EmailStep) => {
		setNextCodeAt(Date.now() + 60_000);
		if (next) setEmailStep(next);
	};
	const actions: EmailActions = {
		show: setEmailStep,
		signUp: (password) => step(async () => {
			await account.signUp(address, password, await robotToken());
			codeWasSent({ kind: "newAccountCode", password });
		}),
		signIn: (password) => step(async () => {
			try {
				await account.signIn({ kind: "email", email: address, password, robotToken: await robotToken() });
				setEmailStep(null);
			} catch (error) {
				if (problemOf(error) !== "emailNotConfirmed") throw error;
				await account.sendCode(address, "newAccount", await robotToken());
				codeWasSent({ kind: "newAccountCode", password });
			}
		}),
		confirm: (code, newPassword, purpose) => signIn({ kind: "email", email: address, code, newPassword, purpose }),
		sendCode: (purpose) => step(async () => {
			await account.sendCode(address, purpose, await robotToken());
			codeWasSent(purpose === "forgottenPassword" ? { kind: "newPassword" } : undefined);
		}),
	};

	const { question } = account;
	const close = async () => {
		await run(() => account.cancelSignIn());
		onClose();
	};
	const isEmail = emailStep !== null && question === null;
	const common = {
		isBusy, action: isEmail ? "Back" : "Not now",
		onDismiss: () => isEmail ? setEmailStep(previous[emailStep.kind]) : void close(),
		overlay: <>
			<RobotBox check={robotCheck} />
			{errorText && <Alert title="That did not work" text={errorText} onClose={clearError} />}
		</>,
	};

	if (question?.kind === "name") {
		return <Sheet {...common} title="Your name"><NameForm name={question.suggestion} onAnswer={(name) => step(() => account.answerName(name))} /></Sheet>;
	}
	if (question) {
		return (
			<Sheet {...common} title={question.kind === "keepLog" ? "Is this your log?" : "Not your log"}>
				<ReplaceLog account={account} onReplace={() => step(() => account.answerReplaceLog())} onKeep={question.kind === "keepLog" ? () => step(() => account.answerKeepLog()) : null} />
			</Sheet>
		);
	}
	if (emailStep) {
		return <Sheet {...common} title={titles[emailStep.kind]}><EmailPage key={emailStep.kind} step={emailStep} email={email} setEmail={setEmail} nextCodeAt={nextCodeAt} actions={actions} /></Sheet>;
	}

	const { lastLogin } = account;
	const hasAccount = title === "Sign in" || lastLogin === "email";
	const logCount = store.entries.length;
	return (
		<Sheet {...common} title={title} bottom={<>
			<p class="supporting center">If you continue, you agree that we store this data for you.{lastLogin && <strong class="line">You used {kindNames[lastLogin]} last time.</strong>}</p>
			{config.googleClientID && <button type="button" class="login google" onClick={continueWithGoogle}><img src="/pictures/google.webp" alt="" width="20" height="20" />Continue with Google</button>}
			{config.hasEmail && <button type="button" class="login email" onClick={() => setEmailStep({ kind: hasAccount ? "signIn" : "signUp" })}><Icon name="envelope" size={20} />Continue with email</button>}
			{config.hasEmail && !hasAccount && <button type="button" class="btn quiet action" onClick={() => setEmailStep({ kind: "signIn" })}>I already have an account</button>}
		</>}>
			<Mascot mood="privacy" />
			<h3 class="heading">Nothing is sent until you continue.</h3>
			<PrivacyPoints />
			{logCount > 0 && <p>{logCount === 1 ? "The log" : `All ${logCount} logs`} in this browser will be added to your account.</p>}
		</Sheet>
	);
}

/** Shows Cloudflare's box only if a person must tap it. */
function RobotBox({ check }: { check: RobotCheck }) {
	return (
		<div class={`card padded robot-box${check.needsPerson ? "" : " waiting"}`} aria-hidden={!check.needsPerson}>
			<p class="card-title" role="status">{check.needsPerson && "Tap the box to continue"}</p>
			<div ref={(element) => { check.box = element; }} />
			{check.needsPerson && <button type="button" class="btn quiet action" onClick={() => check.cancel()}>Cancel</button>}
		</div>
	);
}

function ReplaceLog({ account, onReplace, onKeep }: {
	account: Account;
	onReplace: () => void;
	/** Null if the log cannot be this person's. */
	onKeep: (() => void) | null;
}) {
	const [isConfirming, setConfirming] = useState(false);
	const { lastLogin, store: { waitingCount } } = account;
	return (
		<>
			<CardGroup>
				<TextRow>{onKeep
					? "The log in this browser belongs to an account that someone asked to delete in this browser. Add it to your account only if it is your log."
					: "The log in this browser belongs to another account. To keep it private, the app will not add it to yours."}</TextRow>
				{waitingCount > 0 && <TextRow>{waitingCount === 1 ? "1 change is" : `${waitingCount} changes are`} not in the other account's backup yet.</TextRow>}
			</CardGroup>
			{lastLogin && <CardGroup title="Is it your log?"><TextRow>The last sign-in in this browser used {kindNames[lastLogin]}. If that was you, tap Not now, and sign in the same way again.</TextRow></CardGroup>}
			<CardGroup note="Tap Not now to keep the log and stay signed out.">
				{onKeep && <button type="button" class="row action" onClick={onKeep}>It is my log. Add it to my account</button>}
				{/* Only if the log can be this person's. */}
				{onKeep && <ExportButton />}
				<button type="button" class="row danger" onClick={() => setConfirming(true)}>Delete the log in this browser and continue</button>
			</CardGroup>
			{isConfirming && (
				<Confirm title="Delete the log in this browser?" text="The other account's backup does not change." onCancel={() => setConfirming(false)}
					choices={[{ title: "Delete the log", isDestructive: true, run: onReplace }]} />
			)}
		</>
	);
}

// Email and password

interface EmailActions {
	show: (step: EmailStep) => void;
	signUp: (password: string) => void;
	signIn: (password: string) => void;
	confirm: (code: string, password: string, purpose: CodePurpose) => void;
	sendCode: (purpose: CodePurpose) => void;
}

interface EmailProps { email: string; setEmail: (email: string) => void; actions: EmailActions }

/** Each page has its own fields, so a typed password goes away with its page. */
function EmailPage({ step, nextCodeAt, ...props }: EmailProps & { step: EmailStep; nextCodeAt: number }) {
	switch (step.kind) {
		case "signUp": return <PasswordPage isNew {...props} />;
		case "signIn": return <PasswordPage isNew={false} {...props} />;
		case "forgotPassword": return <ForgotPassword {...props} />;
		case "newAccountCode": return <CodePage password={step.password} nextCodeAt={nextCodeAt} {...props} />;
		case "newPassword": return <CodePage password={null} nextCodeAt={nextCodeAt} {...props} />;
	}
}

function Form({ button, isReady, onSubmit, children }: { button: string; isReady: boolean; onSubmit: () => void; children: ComponentChildren }) {
	return (
		<form noValidate onSubmit={(event) => { event.preventDefault(); if (isReady) onSubmit(); }}>
			{children}
			<button type="submit" class="btn main" disabled={!isReady}>{button}</button>
		</form>
	);
}

const EmailField = ({ email, setEmail }: Pick<EmailProps, "email" | "setEmail">) => (
	<input class="row field" type="email" name="email" autocomplete="username" autocapitalize="none" spellcheck={false} aria-label="Email" placeholder="Email"
		value={email} onInput={(event) => setEmail(event.currentTarget.value)} />
);

const PasswordField = ({ name, isNew, value, onChange }: { name: string; isNew: boolean; value: string; onChange: (value: string) => void }) => (
	<input class="row field" type="password" name="password" autocomplete={isNew ? "new-password" : "current-password"} aria-label={name} placeholder={name}
		value={value} onInput={(event) => onChange(event.currentTarget.value)} />
);

function PasswordPage({ isNew, email, setEmail, actions }: EmailProps & { isNew: boolean }) {
	const [password, setPassword] = useState("");
	const isReady = cleanEmail(email) !== null && (isNew ? isPasswordAllowed(password) : password !== "");
	const link = (title: string, kind: "signIn" | "signUp" | "forgotPassword") => <button type="button" class="btn quiet action" onClick={() => actions.show({ kind })}>{title}</button>;
	return (
		<>
			<Form button={isNew ? "Create account" : "Sign in"} isReady={isReady} onSubmit={() => (isNew ? actions.signUp : actions.signIn)(password)}>
				<CardGroup note={isNew ? passwordRule(password) : null}>
					<EmailField email={email} setEmail={setEmail} />
					<PasswordField name="Password" isNew={isNew} value={password} onChange={setPassword} />
				</CardGroup>
			</Form>
			<div>{isNew ? link("I already have an account", "signIn") : <>{link("Forgot password", "forgotPassword")}{link("Create a new account", "signUp")}</>}</div>
		</>
	);
}

const ForgotPassword = ({ email, setEmail, actions }: EmailProps) => (
	<Form button="Send the code" isReady={cleanEmail(email) !== null} onSubmit={() => actions.sendCode("forgottenPassword")}>
		<CardGroup><EmailField email={email} setEmail={setEmail} /></CardGroup>
	</Form>
);

function CodePage({ password, email, nextCodeAt, actions }: EmailProps & {
	/** Null if the person chooses a new password here. */
	password: string | null;
	nextCodeAt: number;
}) {
	const { config } = useApp();
	const [typed, setTyped] = useState("");
	const [newPassword, setNewPassword] = useState("");
	const code = cleanCode(typed);
	const isReset = password === null;
	const seconds = Math.ceil((nextCodeAt - useNow(1000)) / 1000);
	return (
		<>
			{/* The app never says if an email has an account. Someone who asks the login service directly can still find out. See signUp in server.ts. */}
			<p>{isReset ? "Check your email. If this address has an account, it gets a 10-digit code." : "Check your email. If this address is new here, it gets a 10-digit code."}</p>
			<Form button={isReset ? "Save and sign in" : "Confirm the code"} isReady={code !== null && (!isReset || isPasswordAllowed(newPassword))}
				onSubmit={() => actions.confirm(code!, password ?? newPassword, isReset ? "forgottenPassword" : "newAccount")}>
				<CardGroup note={isReset ? passwordRule(newPassword) : null}>
					{/* The browser saves the new password together with this email. */}
					<input class="row field muted" type="email" name="email" autocomplete="username" aria-label="Email" value={email} readOnly />
					<input class="row field" type="text" name="code" inputMode="numeric" autocomplete="one-time-code" aria-label="Code" placeholder="Code" value={typed} onInput={(event) => setTyped(event.currentTarget.value)} />
					{isReset && <PasswordField name="New password" isNew value={newPassword} onChange={setNewPassword} />}
				</CardGroup>
			</Form>
			<CardGroup title="No email?">
				<TextRow>{isReset
					? `Look in the spam folder.${config.googleClientID ? " If you signed up with Google, go back and use Google." : ""}`
					: "Look in the spam folder. If you already have an account, you get no code. Sign in, or choose a new password."}</TextRow>
				<button type="button" class="row action" disabled={seconds > 0} onClick={() => actions.sendCode(isReset ? "forgottenPassword" : "newAccount")}>{seconds > 0 ? `Send a new code in ${seconds} s` : "Send a new code"}</button>
				{!isReset && <button type="button" class="row action" onClick={() => actions.show({ kind: "signIn" })}>I already have an account</button>}
			</CardGroup>
		</>
	);
}
