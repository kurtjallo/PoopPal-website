// Cards and rows. Mirrors Design/CardGroup.swift and Design/EntryRow.swift.
import type { ComponentChildren } from "preact";
import { toChildArray } from "preact";
import { dateAndTime, clockTime } from "../model/dates.ts";
import { type LocalDay, dayOf } from "../model/localDay.ts";
import type { LogEntry } from "../model/logEntry.ts";
import { summaryOf } from "../log/words.ts";
import { useApp } from "../context.ts";
import { StoolArt } from "./art.tsx";
import { Icon, type IconName, IconTile } from "./icons.tsx";

/** Rows in one card, with lines between them. The words above and below explain the group. */
export function CardGroup({ title, note, children }: { title?: string; note?: string | null; children?: ComponentChildren }) {
	return (
		<section class="group">
			{title && <h3 class="heading">{title}</h3>}
			{toChildArray(children).length > 0 && <div class="card rows">{children}</div>}
			{note && <p class="note">{note}</p>}
		</section>
	);
}

export const Row = ({ title, detail }: { title: string; detail?: string | null }) =>
	<div class="row"><p class="card-title">{title}</p>{detail && <p class="supporting">{detail}</p>}</div>;

export const TextRow = ({ children }: { children: ComponentChildren }) => <p class="row">{children}</p>;

interface TileProps { title: string; icon: IconName; color: string }
const Tile = ({ title, icon, color, opensPage }: TileProps & { opensPage?: boolean }) =>
	<><IconTile name={icon} color={color} /><span class="grow">{title}</span>{opensPage && <Chevron />}</>;

export const TileButton = ({ onClick, disabled, opensPage, ...tile }: TileProps & { onClick: () => void; disabled?: boolean; opensPage?: boolean }) =>
	<button type="button" class="row" disabled={disabled} onClick={onClick}><Tile {...tile} opensPage={opensPage} /></button>;

export const TileLink = ({ href, isOutside, ...tile }: TileProps & { href: string; isOutside?: boolean }) =>
	<a class="row" href={href} target={isOutside ? "_blank" : undefined} rel={isOutside ? "noopener" : undefined}><Tile {...tile} opensPage /></a>;

export const Chevron = () => <span class="chevron"><Icon name="right" size={20} /></span>;

/** A sentence in the middle of an empty page. */
export const EmptyNote = ({ icon, title, text }: { icon: IconName; title: string; text?: string }) =>
	<div class="empty"><Icon name={icon} size={44} /><h2 class="heading">{title}</h2>{text && <p>{text}</p>}</div>;

export const EntryTile = ({ entry }: { entry: LogEntry }) =>
	<span class="entry-tile">{entry.poop ? <StoolArt {...entry.poop} /> : <Icon name="clipboard" size={30} />}</span>;

/** One log in a list: its picture, its time, and what you logged. Put it in a button that edits the log. */
export function EntryRow({ entry, listedOn }: {
	entry: LogEntry;
	/** The day this list is about. If travel moved the time to another day, the row shows that date too. */
	listedOn?: LocalDay;
}) {
	const { locale, timeZone } = useApp();
	const isMoved = listedOn !== undefined && listedOn !== dayOf(entry.occurredAt, timeZone);
	const time = (isMoved ? dateAndTime : clockTime)(entry.occurredAt, timeZone, locale);
	return (
		<span class="entry-row">
			<EntryTile entry={entry} />
			<span class="grow">
				<span class="line">{entry.poop ? time : `Check-in, ${time}`}</span>
				<span class="line supporting lines">{summaryOf(entry, locale)}</span>
			</span>
		</span>
	);
}
