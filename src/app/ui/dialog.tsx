// Everything that opens on top of a page. The browser's own <dialog> keeps the focus inside and hides the rest from screen readers.
import type { ComponentChildren } from "preact";
import { useId, useLayoutEffect, useRef } from "preact/hooks";
import { onPurpose } from "./clicks.ts";
import { useBackButton } from "./history.ts";
import { Icon } from "./icons.tsx";

interface DialogProps {
	/** `cover` fills the screen, `sheet` is a page on top of the page, and `alert` is a short question. */
	kind: "cover" | "sheet" | "alert";
	class?: string;
	labelledBy?: string;
	label?: string;
	/** Runs for Escape, for the Back button of the browser, and for a click next to it. It may keep the dialog open. */
	onDismiss: () => void;
	children: ComponentChildren;
}

export function Dialog({ kind, class: name = "", labelledBy, label, onDismiss, children }: DialogProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	useBackButton(onDismiss);
	useLayoutEffect(() => {
		const element = dialog.current!;
		const opener = document.activeElement;
		element.showModal();
		// The browser would choose the first button. A screen reader must start with the title.
		element.querySelector<HTMLElement>("[tabindex='-1']")?.focus({ preventScroll: true });
		return () => {
			element.close();
			if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
		};
	}, []);
	return (
		<dialog
			ref={dialog} class={`${kind} ${name}`} aria-label={label} aria-labelledby={labelledBy}
			// Browsers close it at the second Escape in a row, whatever the page says. They tell it with both events, and it counts once.
			onCancel={(event) => {
				if (!event.cancelable) return;
				event.preventDefault();
				onDismiss();
			}}
			onClose={() => { if (dialog.current?.isConnected) { dialog.current.showModal(); onDismiss(); } }}
			onClick={(event) => { if (event.target === dialog.current && kind !== "cover") onDismiss(); }}
		>
			<div class="dialog-body">{children}</div>
		</dialog>
	);
}

/** A page on top of the page, with its own bar. */
export function Sheet({ title, action, isBusy = false, isShort = false, onDismiss, bottom, overlay, children }: {
	title?: string;
	/** The words of the button at the top left. It does the same as Escape. */
	action?: string;
	isBusy?: boolean;
	/** Only as high as its content. */
	isShort?: boolean;
	onDismiss: () => void;
	/** Buttons that stay at the bottom while the page scrolls. */
	bottom?: ComponentChildren;
	/** Works also while the sheet is busy. */
	overlay?: ComponentChildren;
	children: ComponentChildren;
}) {
	const id = useId();
	const heading = useRef<HTMLHeadingElement>(null);
	// Each step of a sheet has its own title. This happens before the step is visible, as in useFocus.
	useLayoutEffect(() => heading.current?.focus(), [title]);
	const dismiss = () => { if (!isBusy) onDismiss(); };
	return (
		<Dialog kind="sheet" class={isShort ? "short" : ""} labelledBy={title ? id : undefined} label={title ? undefined : action} onDismiss={dismiss}>
			<header class="sheet-bar">
				{action && <button type="button" class="bar-button" disabled={isBusy} onClick={dismiss}>{action}</button>}
				{title && <h2 id={id} class="heading" ref={heading} tabIndex={-1}>{title}</h2>}
			</header>
			<div class="sheet-page" aria-busy={isBusy}>
				<fieldset disabled={isBusy}>{children}</fieldset>
			</div>
			{bottom && <div class="bottom-bar"><fieldset disabled={isBusy}>{bottom}</fieldset></div>}
			{isBusy && <Spinner />}
			{overlay}
		</Dialog>
	);
}

export const Spinner = ({ label = "Loading" }: { label?: string }) => <div class="spinner" role="status" aria-label={label} />;

/** A short message with one button. */
export function Alert({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
	const id = useId();
	return (
		<Dialog kind="alert" labelledBy={id} onDismiss={onClose}>
			<h2 id={id} class="heading">{title}</h2>
			<p>{text}</p>
			<button type="button" class="btn main" onClick={onClose}>OK</button>
		</Dialog>
	);
}

export interface Choice { readonly title: string; readonly isDestructive?: boolean; readonly run: () => void }

/** A question before something that cannot be undone. */
export function Confirm({ title, text, choices, onCancel }: { title: string; text: string; choices: readonly Choice[]; onCancel: () => void }) {
	const id = useId();
	return (
		<Dialog kind="alert" labelledBy={id} onDismiss={onCancel}>
			<h2 id={id} class="heading">{title}</h2>
			<p class="lines">{text}</p>
			{choices.map(({ title, isDestructive, run }) => {
				const choose = () => { onCancel(); run(); };
				return <button key={title} type="button" class={`btn outline${isDestructive ? " danger" : ""}`} onClick={isDestructive ? onPurpose(choose) : choose}>{title}</button>;
			})}
			<button type="button" class="btn quiet" onClick={onCancel}>Cancel</button>
		</Dialog>
	);
}

export const CloseButton = ({ onClick }: { onClick: () => void }) =>
	<button type="button" class="icon-button" aria-label="Close" onClick={onClick}><Icon name="close" /></button>;
