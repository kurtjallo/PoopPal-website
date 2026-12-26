import { useState } from "preact/hooks";
import { useApp } from "../context.ts";
import { csvOf } from "../log/export.ts";
import { dayOf } from "../model/localDay.ts";
import { TileButton } from "../ui/cards.tsx";
import { Alert } from "../ui/dialog.tsx";

/** Gives the whole log as a file: to the share sheet of a phone, or to the downloads of a computer. */
export function ExportButton() {
	const { store, timeZone } = useApp();
	const [hasFailed, setFailed] = useState(false);
	async function save() {
		const name = `PoopPal log ${dayOf(Date.now(), timeZone)}.csv`;
		const file = new File([csvOf(store.entries, timeZone)], name, { type: "text/csv" });
		if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
			try {
				return await navigator.share({ files: [file] });
			} catch (error) {
				// The person closed the share sheet. After any other problem, a download still works.
				if ((error as Error).name === "AbortError") return;
			}
		}
		const link = document.createElement("a");
		link.href = URL.createObjectURL(file);
		link.download = name;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
	}
	return (
		<>
			<TileButton title="Export your log" icon="share" color="action-fill" disabled={store.entries.length === 0} onClick={() => { save().catch(() => setFailed(true)); }} opensPage />
			{hasFailed && <Alert title="That did not work" text="The file was not made. Try again." onClose={() => setFailed(false)} />}
		</>
	);
}
