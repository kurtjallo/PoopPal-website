// Logs a poop in three taps. It covers the whole screen. Mirrors the folder LogFlow of the iPhone app, without its symptoms and health messages.
import { useRef, useState } from "preact/hooks";
import { type LogRequest, useApp } from "../context.ts";
import {
	type LogFlow, chooseShape, chooseSize, failed, goBack, previousStep, questionNumber, saved, startEditing, startPoop, withColor, withTime,
} from "../log/flow.ts";
import { entryAllowsMascot, summaryOf } from "../log/words.ts";
import { relativeTime } from "../model/dates.ts";
import { noon, timeAt, wallTime } from "../model/localDay.ts";
import { type LogEntry, type StoolColor, type StoolShape, type StoolSize, colors, shapes, sizes } from "../model/logEntry.ts";
import { colorNames, shapeDescriptions, shapeNames, sizeNames } from "../model/names.ts";
import { Mascot, StoolArt } from "../ui/art.tsx";
import { EntryTile } from "../ui/cards.tsx";
import { CloseButton, Dialog, Sheet } from "../ui/dialog.tsx";
import { useChanges, useFocus } from "../ui/hooks.ts";
import { CheckMark, Icon } from "../ui/icons.tsx";

function start(request: LogRequest, timeZone: string): LogFlow {
	if (request.kind === "edit") return startEditing(request.entry);
	return startPoop(request.day ? noon(request.day, timeZone) : null);
}

export function LogCover({ request, onClose }: { request: LogRequest; onClose: () => void }) {
	const { store, timeZone } = useApp();
	useChanges(store);
	const [flow, setFlow] = useState(() => start(request, timeZone));
	const [isChangingTime, setChangingTime] = useState(false);
	/** The log with every answer so far. `flow.entry` is older while a save is still running. */
	const newest = useRef(flow.entry);
	/** Changes are saved one after the other, so quick taps cannot overtake each other. */
	const saving = useRef<Promise<void>>(Promise.resolve());
	const isAnswered = useRef(false);

	function save(entry: LogEntry): Promise<void> {
		newest.current = entry;
		saving.current = saving.current.then(async () => {
			try {
				await store.save(entry);
				setFlow((flow) => saved(flow, entry));
				// Asks the browser to keep the log when it needs space. Some browsers answer by themselves.
				void navigator.storage?.persist?.();
			} catch {
				setChangingTime(false);
				setFlow((flow) => failed(flow, entry));
			}
		});
		return saving.current;
	}

	/** Changes one part of the saved log, and keeps what an earlier tap changed. */
	const edit = (change: (entry: LogEntry) => LogEntry) => save(change(newest.current!));

	/** For the last answer. A second quick tap must not make a second log. */
	async function saveOnce(entry: LogEntry): Promise<void> {
		if (isAnswered.current) return;
		isAnswered.current = true;
		await save(entry);
		isAnswered.current = false;
	}

	const { step, entry } = flow;
	const back = () => {
		if (previousStep(flow) === null) onClose();
		else setFlow(goBack);
	};
	const isCelebration = step === "done" && entryAllowsMascot(entry!);
	const number = questionNumber(flow);
	const hasBack = previousStep(flow) !== null;

	return (
		<Dialog kind="cover" class={isCelebration ? "celebration" : ""} label={flow.isEditing ? "Edit your log" : "Log"} onDismiss={step === "done" ? onClose : back}>
			<div class="cover-bar">
				{hasBack ? <button type="button" class="icon-button" aria-label="Back" onClick={back}><Icon name="left" /></button> : <CloseButton onClick={onClose} />}
				{number ? <progress value={number} max={3} aria-label={`Question ${number} of 3`} /> : <span class="grow" />}
				{hasBack && <CloseButton onClick={onClose} />}
			</div>
			<div class="cover-page" key={step}>
				{step === "shape" && <ShapeQuestion selected={flow.shape} choose={(shape) => setFlow(chooseShape(flow, shape))} />}
				{step === "size" && <SizeQuestion shape={flow.shape!} selected={flow.size} choose={(size) => setFlow(chooseSize(flow, size))} />}
				{step === "color" && <ColorChoice shape={flow.shape!} selected={flow.color} choose={(color) => saveOnce(withColor({ ...flow, entry: newest.current }, color, Date.now(), timeZone))} />}
				{step === "notSaved" && <NotSaved isRepeat={flow.failedSaves > 1} showsMascot={entryAllowsMascot(entry!)} retry={() => saveOnce(entry!)} />}
				{step === "done" && <Done entry={entry!} isEditing={flow.isEditing} close={onClose} changeTime={() => setChangingTime(true)}
					setOnPeriod={(isOnPeriod) => void edit((entry) => ({ ...entry, isOnPeriod }))} />}
			</div>
			{isChangingTime && <TimeSheet entry={entry!} onClose={(time) => { setChangingTime(false); if (time !== null) void edit((entry) => withTime(entry, time, Date.now(), timeZone)); }} />}
		</Dialog>
	);
}

// Questions

function Question({ title, children }: { title: string; children: preact.ComponentChildren }) {
	const heading = useFocus<HTMLHeadingElement>();
	return <div class="question"><h1 class="screen-title" ref={heading} tabIndex={-1}>{title}</h1>{children}</div>;
}

function PictureCard({ title, label = title, isSelected, isWide = false, picture, onClick }: {
	title: string; label?: string; isSelected: boolean; isWide?: boolean; picture: preact.ComponentChildren; onClick: () => void;
}) {
	return (
		<button type="button" class={`card button picture${isWide ? " wide" : ""}`} aria-label={label} aria-pressed={isSelected} onClick={onClick}>
			<span class="picture-art">{picture}</span><span>{title}</span>{isSelected && <CheckMark />}
		</button>
	);
}

const ShapeQuestion = ({ selected, choose }: { selected: StoolShape | null; choose: (shape: StoolShape) => void }) => (
	<Question title="What did it look like?">
		<div class="picture-grid">
			{/* Seven choices, so the last one gets a whole row. */}
			{shapes.map((shape) => (
				<PictureCard key={shape} title={shapeNames[shape]} label={`${shapeNames[shape]}. ${shapeDescriptions[shape]}`} isSelected={shape === selected} isWide={shape === 7}
					picture={<StoolArt shape={shape} size="large" color="brown" />} onClick={() => choose(shape)} />
			))}
		</div>
	</Question>
);

const SizeQuestion = ({ shape, selected, choose }: { shape: StoolShape; selected: StoolSize | null; choose: (size: StoolSize) => void }) => (
	<Question title="How big was it?">
		<div class="size-list">
			{sizes.map((size) => (
				<PictureCard key={size} title={sizeNames[size]} isSelected={size === selected} isWide picture={<StoolArt shape={shape} size={size} color="brown" />} onClick={() => choose(size)} />
			))}
		</div>
	</Question>
);

const ColorChoice = ({ shape, selected, choose }: { shape: StoolShape; selected: StoolColor | null; choose: (color: StoolColor) => void }) => (
	<Question title="What color was it?">
		<div class="picture-grid">
			{colors.map((color) => (
				<PictureCard key={color} title={colorNames[color]} isSelected={color === selected} picture={<StoolArt shape={shape} size="large" color={color} />} onClick={() => choose(color)} />
			))}
		</div>
	</Question>
);

// The last pages

function Done({ entry, isEditing, close, changeTime, setOnPeriod }: {
	entry: LogEntry; isEditing: boolean; close: () => void; changeTime: () => void; setOnPeriod: (isOnPeriod: boolean) => void;
}) {
	const { locale, timeZone } = useApp();
	const title = isEditing ? "Changes saved" : "Logged!";
	const heading = useFocus<HTMLHeadingElement>();
	const time = relativeTime(entry.occurredAt, Date.now(), timeZone, locale);
	const summary = summaryOf(entry, locale);
	// A red or black poop gets a calm page, because it is not always a reason to celebrate.
	const isParty = entryAllowsMascot(entry);
	return (
		<div class={isParty ? "party" : "centered"}>
			<div class="centered-content">
				{isParty ? <><h1 class="party-title" ref={heading} tabIndex={-1}>{title}</h1>
					{/* Every log asks for both pictures. If only a period day asked for one, the website would know about the period. */}
					<Mascot mood="celebrating" hidden={entry.isOnPeriod} /><Mascot mood="cozy" hidden={!entry.isOnPeriod} /></>
					: <><CheckMark size={84} /><h1 class="large-title" ref={heading} tabIndex={-1}>{title}</h1></>}
				{/* What you logged. A tap changes the time. */}
				<button type="button" class="card button entry-row" aria-label={`${summary}. Time: ${time}. Changes the time`} onClick={changeTime}>
					<EntryTile entry={entry} />
					<span class="grow"><span class="line lines">{summary}</span><span class="line supporting">{time}</span></span>
					<Icon name="pencil" />
				</button>
				<label class="card period-switch">
					<span class="grow"><span class="line card-title">On my period</span><span class="line supporting">Friends never see this.</span></span>
					<input type="checkbox" role="switch" class="switch" checked={entry.isOnPeriod} onChange={(event) => setOnPeriod(event.currentTarget.checked)} />
				</label>
			</div>
			<div class="buttons"><button type="button" class="btn main" onClick={close}>Done</button></div>
		</div>
	);
}

function NotSaved({ isRepeat, showsMascot, retry }: { isRepeat: boolean; showsMascot: boolean; retry: () => void }) {
	const heading = useFocus<HTMLHeadingElement>(isRepeat);
	return (
		<div class="centered">
			<div class="centered-content">
				{showsMascot ? <Mascot mood="oops" /> : <span class="muted"><Icon name="warning" size={60} /></span>}
				<h1 class="screen-title" ref={heading} tabIndex={-1}>{isRepeat ? "Still not saved" : "That did not save"}</h1>
				<p class="muted">Your answers are still here. Keep this screen open and try again.</p>
			</div>
			<div class="buttons"><button type="button" class="btn main" onClick={retry}>Try again</button></div>
		</div>
	);
}

/** Closing it in any way keeps the time that it shows. */
function TimeSheet({ entry, onClose }: { entry: LogEntry; onClose: (time: number | null) => void }) {
	const { timeZone } = useApp();
	const now = Date.now();
	const text = (time: number) => new Date(wallTime(time, timeZone)).toISOString().slice(0, 16);
	const shown = text(entry.occurredAt);
	const [typed, setTyped] = useState(shown);
	const close = () => {
		const wall = Date.parse(`${typed}Z`);
		// A half-typed year is a real year, long ago.
		const isUsable = typed !== shown && wall >= Date.UTC(1900);
		onClose(isUsable ? timeAt(wall, timeZone) : null);
	};
	return (
		<Sheet title="When was it?" isShort onDismiss={close} bottom={<button type="button" class="btn main" onClick={close}>Done</button>}>
			<input class="field time" type="datetime-local" aria-label="Time" value={typed} max={text(now)} min="1900-01-01T00:00" onInput={(event) => setTyped(event.currentTarget.value)} />
		</Sheet>
	);
}
