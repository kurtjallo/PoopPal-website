import type { ComponentChildren } from "preact";
import { useFocus } from "./hooks.ts";
import { Icon } from "./icons.tsx";

/** A page that opens from a tab. It keeps the color of that tab. */
export function Page({ title, color, back, children }: { title: string; color: "blue" | "yellow" | "teal"; back: string; children: ComponentChildren }) {
	const heading = useFocus<HTMLHeadingElement>();
	return (
		<div class={`page ${color}`}>
			<header class="page-bar">
				<a class="icon-button" href={`#${back}`} aria-label="Back"><Icon name="left" /></a>
				<h1 class="heading" ref={heading} tabIndex={-1}>{title}</h1>
			</header>
			<div class="column cards">{children}</div>
		</div>
	);
}
