import { unified } from "@astrojs/markdown-remark";
import { defineConfig } from "astro/config";
import { fill } from "./src/site.ts";

type Node = { type: string; value?: string; url?: string; children?: Node[] };

/** Lets a guide use values from settings.txt, such as {{APP_NAME}}. */
function fillSettings(node: Node) {
	if (node.value) node.value = fill(node.value);
	if (node.url) node.url = fill(decodeURI(node.url));
	node.children?.forEach(fillSettings);
}

export default defineConfig({
	trailingSlash: "always",
	cacheDir: "./.cache",
	vite: { cacheDir: "./.cache/vite", build: { assetsInlineLimit: 0 } },
	// The security headers block code inside a page, so every script and style is a file.
	build: { inlineStylesheets: "never" },
	markdown: { syntaxHighlight: false, processor: unified({ remarkPlugins: [() => fillSettings] }) },
	devToolbar: { enabled: false },
});
