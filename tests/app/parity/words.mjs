// Finds the words that a person can read in the iPhone app and in the web app.
// Run by generate.sh: node words.mjs <folder of the app> writes every text of the Swift code to words.txt,
// and every color to colors.json.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const filesIn = (folder, ending) => readdirSync(folder, { recursive: true }).filter((path) => path.endsWith(ending)).sort().map((path) => [path, readFileSync(join(folder, path), "utf8")]);

/** Each piece of text between quotes. A value inside a text ends one piece and starts the next. */
export function swiftWords(folder) {
	const pieces = [];
	/** Reads a text from after its first quote, and returns the position after its last one. */
	function readText(code, at) {
		let piece = "";
		for (;;) {
			if (code.startsWith("\\(", at)) {
				pieces.push(piece);
				piece = "";
				at = readCode(code, at + 2, ")");
			} else if (code.startsWith("\\u{", at)) {
				const end = code.indexOf("}", at);
				piece += String.fromCodePoint(parseInt(code.slice(at + 3, end), 16));
				at = end + 1;
			} else if (code[at] === "\\") {
				piece += code[at + 1] === "n" ? "\n" : code[at + 1];
				at += 2;
			} else if (code[at] === '"' || at >= code.length) {
				pieces.push(piece);
				return at + 1;
			} else piece += code[at++];
		}
	}
	function readCode(code, at, end) {
		for (let depth = 0; at < code.length;) {
			if (code.startsWith("//", at)) at = code.indexOf("\n", at);
			else if (code[at] === '"') at = readText(code, at + 1);
			else if (code[at] === end && depth === 0) return at + 1;
			else depth += { "(": 1, ")": -1 }[code[at++]] ?? 0;
		}
		return at;
	}
	for (const [, code] of filesIn(folder, ".swift")) readCode(code, 0, "");
	return [...new Set(pieces.map((piece) => piece.replaceAll("**", "").trim()).filter((piece) => /[A-Za-z]/.test(piece)))].sort();
}

/** Each piece of text with two words or more, and each single word that is on a screen, with the file it is in. */
export function webWords(folder) {
	const pieces = new Map();
	for (const [path, code] of [...filesIn(folder, ".ts"), ...filesIn(folder, ".tsx")]) {
		const add = (text, isShown) => {
			const piece = text.replace(/\s+/g, " ").trim();
			if (isShown ? /[A-Za-z]/.test(piece) : /[A-Za-z,.'’]+ [A-Za-z“]/.test(piece)) pieces.set(piece, path);
		};
		(function visit(node) {
			if (ts.isJsxText(node)) add(node.text, true);
			else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
				add(node.text, false);
			}
			// These are not for a person: how something looks, an import, and an error in the code.
			const isHidden = ts.isJsxAttribute(node) && /^(class|viewBox|d|transform|rel)$/.test(node.name.text);
			if (!isHidden && !ts.isImportDeclaration(node) && !(ts.isNewExpression(node) && /Error/.test(node.expression.text))) ts.forEachChild(node, visit);
		})(ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true));
	}
	return pieces;
}

/** The light and the dark value of each color, such as { Cocoa: ["#3B2418", "#F9EFE8"] }. A color can be the same in both. */
export function swiftColors(folder) {
	const colors = {};
	for (const [path, text] of filesIn(join(folder, "Assets.xcassets/Colors"), ".colorset/Contents.json")) {
		colors[path.split(".")[0]] = JSON.parse(text).colors.map(({ color: { components: { red, green, blue } } }) => `#${[red, green, blue].map((part) => part.slice(2)).join("")}`);
	}
	return colors;
}

if (process.argv[2]) {
	const write = (name, text) => writeFileSync(new URL(name, import.meta.url), text);
	write("words.txt", `${swiftWords(process.argv[2]).join("\n")}\n`);
	write("colors.json", `${JSON.stringify(swiftColors(process.argv[2]), null, "\t")}\n`);
}
