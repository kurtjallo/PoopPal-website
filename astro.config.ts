import { defineConfig } from "astro/config";

export default defineConfig({
	trailingSlash: "always",
	cacheDir: "./.cache",
	vite: { cacheDir: "./.cache/vite", build: { assetsInlineLimit: 0 } },
	// The security headers block code inside a page, so every script and style is a file.
	build: { inlineStylesheets: "never" },
	markdown: { syntaxHighlight: false },
	devToolbar: { enabled: false },
});
