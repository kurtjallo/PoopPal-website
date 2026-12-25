import { getCollection } from "astro:content";

/** All guides, in the order of the list. */
export async function allGuides() {
	const guides = await getCollection("guides");
	return guides.sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title));
}
