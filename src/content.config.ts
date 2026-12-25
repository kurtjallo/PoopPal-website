import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

// Each file in src/content/guides is one page. Its name is the address: add-a-friend.md is /guides/add-a-friend/.
const guides = defineCollection({
	loader: glob({ pattern: "**/*.md", base: "./src/content/guides" }),
	schema: z.object({
		title: z.string().max(60),
		description: z.string().max(160),
		/** Lower numbers come first in the list. */
		order: z.number().default(100),
	}),
});

export const collections = { guides };
