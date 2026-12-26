import { Mascot } from "../ui/art.tsx";

/** Mirrors Storage/StorageErrorView.swift. */
export const StorageError = ({ retry }: { retry: () => void }) => (
	<main class="page calm no-tabs">
		<div class="column storage-error">
			<Mascot mood="oops" />
			<h1 class="screen-title">Your log did not open</h1>
			<p class="muted">Nothing was deleted. Try again, or restart your browser. Do not clear the data of the browser, because that deletes your log.</p>
			<button type="button" class="btn main" onClick={retry}>Try again</button>
		</div>
	</main>
);
