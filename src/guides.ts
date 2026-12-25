import { getCollection } from "astro:content";
import { fill } from "./site.ts";

/** All guides, in the order of the list. */
export async function allGuides() {
	const guides = await getCollection("guides");
	// Astro only warns about a mistake in a text file. This stops the build.
	for (const { body } of guides) fill(body ?? "");
	return guides.sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title));
}
