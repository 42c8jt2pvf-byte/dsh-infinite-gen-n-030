#!/usr/bin/env node
/**
 * 语法检查：把 CI 里那段 shell 循环换成可本地复现的脚本。
 *
 * 起因：第一版 ci.yml 用 `for f in bundle/*.js; do node --check ...` 写在 run 里，
 * 跨平台（windows runner 默认 pwsh）不可靠，且本地没法复现同一条命令。
 * 逻辑进脚本，CI 与本地跑同一个文件。
 *
 *   node tools/check-syntax.mjs
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** 要检查的目录与扩展名。 */
const TARGETS = [
  ["bundle", [".js"]],
  ["test", [".mjs"]],
  ["tools", [".mjs"]],
  ["install", [".mjs"]],
];

/** JSON 要能被解析。 */
const JSON_FILES = ["bundle/package.json"];

const files = [];
const walk = (dir, exts) => {
  const abs = path.join(ROOT, dir);
  let entries;
  try {
    entries = readdirSync(abs, { withFileTypes: true });
  } catch {
    return; // 目录不存在就跳过（install/ 可能没有）
  }
  for (const e of entries) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) walk(rel, exts);
    else if (exts.includes(path.extname(e.name))) files.push(rel);
  }
};

for (const [dir, exts] of TARGETS) walk(dir, exts);

const problems = [];
for (const rel of files.sort()) {
  const r = spawnSync(process.execPath, ["--check", path.join(ROOT, rel)], { encoding: "utf8" });
  if (r.status !== 0) {
    const msg = ((r.stderr || "") + (r.stdout || "")).trim().split("\n").slice(0, 4).join(" | ");
    problems.push(rel + " :: " + msg);
  }
}

for (const rel of JSON_FILES) {
  const abs = path.join(ROOT, rel);
  try {
    JSON.parse(readFileSync(abs, "utf8"));
  } catch (e) {
    problems.push(rel + " :: JSON 解析失败 " + e.message);
  }
}

// 行尾：.gitattributes 已声明 LF，但仓库里有 4 个历史文件仍是 CRLF。
// 它们不影响运行，转换会改包内字节数（CREDITS 与 parity 都要跟着动），
// 所以这里只报告、不阻断——这类整理单独做，不夹在功能改动里。
const eolOffenders = [];
for (const rel of [...files, ...JSON_FILES]) {
  const text = readFileSync(path.join(ROOT, rel), "utf8");
  if (text.includes("\r\n")) eolOffenders.push(rel);
}

console.log(`检查 ${files.length} 个脚本 + ${JSON_FILES.length} 个 JSON`);
if (eolOffenders.length) {
  console.log(`注意：${eolOffenders.length} 个文件仍是 CRLF（不阻断，待单独整理）：${eolOffenders.join(", ")}`);
}

if (problems.length) {
  for (const p of problems) console.error("  ✗ " + p);
  console.error(`\nSYNTAX-FAIL（${problems.length} 项）`);
  process.exit(1);
}
console.log(
  `SYNTAX-OK（${files.length} 个脚本语法正确，${JSON_FILES.length} 个 JSON 可解析` +
    (eolOffenders.length ? `，${eolOffenders.length} 个 CRLF 待整理` : "，行尾全 LF") +
    "）",
);
