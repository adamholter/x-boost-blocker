import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

const manifest = JSON.parse(await readFile("manifest.json", "utf8"));

assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.name, "X Boost Blocker");
assert.deepEqual(manifest.permissions ?? [], []);
assert.deepEqual(manifest.host_permissions ?? [], []);

const [contentScript] = manifest.content_scripts;
assert.ok(contentScript.matches.includes("https://x.com/*"));
assert.ok(contentScript.matches.includes("https://twitter.com/*"));
assert.deepEqual(contentScript.js, ["dist/content.js"]);

await access("dist/content.js");

console.log("extension manifest and bundled content script look valid");
