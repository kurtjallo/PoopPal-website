// One set of icons, drawn on a grid of 24. A screen reader skips them, so put the words next to them.

const icons = {
	left: "M15 5l-7 7 7 7",
	right: "M9 5l7 7-7 7",
	close: "M6 6l12 12M18 6L6 18",
	check: "M6 12.5l4 4 8-9",
	info: "M12 11v6M12 7v.1",
	calendar: "M5 6h14v13H5zM5 10.5h14M9 3.5v4M15 3.5v4",
	stethoscope: "M6 4v5a4 4 0 0 0 8 0V4M10 13v2a5 5 0 0 0 9 0v-2M19 9.5v.1",
	phone: "M8 4H5c0 8 7 15 15 15v-3l-4-2-2 2c-2-1-4-3-5-5l2-2z",
	trash: "M5 7h14M10 4h4M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5",
	pencil: "M5 19l1-4L16 5l3 3L9 18zM14 7l3 3",
	clipboard: "M7 5H5.5v15h13V5H17M9 3.5h6v3H9zM9 11h6M9 15h4",
	refresh: "M19 12a7 7 0 1 1-2-5M19 3.5V8h-4.5",
	leave: "M13 5H6v14h7M11 12h9M16.5 8l4 4-4 4",
	hand: "M7 12V7M10.3 11V4.5M13.7 11V4.5M17 13V7M7 12l-2.5-1.5M7 11c0 6 2 9 5.5 9s4.5-3 4.5-7",
	pause: "M9 6v12M15 6v12",
	lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
	page: "M7 3.5h7l4 4v13H7zM10 12h5M10 16h5",
	question: "M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 17.5v.1",
	share: "M12 15V4M8 7.5L12 3.5l4 4M6 12v8h12v-8",
	copy: "M9 9h10v11H9zM15 9V4H5v11h4",
	personMinus: "M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M4 20c0-4 2.5-6 6-6s6 2 6 6M16.5 10H21",
	report: "M5 4h14v12h-7l-4 4v-4H5zM12 7v3.5M12 13v.1",
	warning: "M12 4l9 16H3zM12 10v4M12 17v.1",
	offline: "M4 9c5-4 11-4 16 0M7 13c3-2.5 7-2.5 10 0M12 18v.1M4 4l16 16",
	envelope: "M4 6h16v12H4zM4 7l8 6 8-6",
	chart: "M6 19v-6M12 19V5M18 19v-9",
	person: "M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M5 20c0-4 3-6 7-6s7 2 7 6",
} as const;

export type IconName = keyof typeof icons;

export const Icon = ({ name, size = 24 }: { name: IconName; size?: number }) =>
	<svg class="icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={icons[name]} /></svg>;

/** The mark of a chosen card. The blue alone does not show the choice to everyone. */
export const CheckMark = ({ size = 26 }: { size?: number }) =>
	<svg class="check-mark" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><circle cx="12" cy="12" r="11" /><path d="M7 12.5l3.5 3.5 6.5-7.5" /></svg>;

export const IconTile = ({ name, color }: { name: IconName; color: string }) => <span class={`icon-tile ${color}`}><Icon name={name} /></span>;
