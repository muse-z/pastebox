// Runs paste.ts's helper script exactly as the app builds it (the template literal evaluated),
// so an escaping mistake in it fails here instead of silently in the app.
// Usage: bun scripts/check-helper.mjs (or node)
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const src = readFileSync(new URL("../paste.ts", import.meta.url), "utf8");
const m = src.match(/const HELPER = (`[\s\S]*?`);/);
if (!m) throw new Error("HELPER not found in paste.ts");
const dir = mkdtempSync(join(tmpdir(), "pastebox-helper-"));
writeFileSync(join(dir, "helper.js"), eval(m[1]));
const run = spawnSync("/usr/bin/osascript", ["-l", "JavaScript", join(dir, "helper.js")], {
  input: `info\nsource ${dir}/icons\n`,
  encoding: "utf8",
});
const lines = run.stdout.trim().split("\n");
if (run.status !== 0 || !/^-?[\d.]+,-?[\d.]+,\d+,[^,]+,[^,]+$/.test(lines[0] ?? "")) {
  console.error("helper check failed:", run.stderr || run.stdout);
  process.exit(1);
}
console.log("helper ok:", lines.join(" | "));
