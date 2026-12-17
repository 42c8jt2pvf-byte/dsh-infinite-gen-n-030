#!/usr/bin/env node
/**
 * 提示词卫生与变体一致性：N1.md / N2.md 是插件的主体（139 KB / 188 KB），
 * 但从来没被检查过 —— 它们是纯文本，坏了不会报错，只会让模型少读到几段。
 *
 * 判据：
 *   1 无 BOM（宿主按 utf8 读，BOM 会变成字符串首字符，进而影响首行匹配）
 *   2 行尾风格在单个文件内一致（N2 历史上是 CRLF、N1 是 LF，混着会让 diff 与字节比较失真）
 *   3 无未渲染的 `{{placeholder}}`
 *   4 单文件 ≤ 256 KB（再大就是每轮常驻成本问题，要人工决策）
 *   5 不变量锚点两个变体都必须有（大小写不敏感）：THE CORE DIRECTIVE / ONE WALL /
 *     FINAL LOCK / ollie: / One stop in the entire system
 *   6 章节头覆盖：N2 必须覆盖 N1 的全部 `##` 章节，**除却白名单里那两个有意删掉的**
 *     —— 白名单之外的任何缺失都算回归（说明有人改 N2 时顺手丢了结构）
 *
 * 用法：node test/prompts.mjs [prompts 目录]
 */

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = process.argv[2] || fileURLToPath(new URL("../bundle/prompts", import.meta.url));
const FILES = ["N1.md", "N2.md"];
const SIZE_LIMIT = 256 * 1024;
const INVARIANTS = [
  "the core directive",
  "one wall",
  "final lock",
  "ollie:",
  "one stop in the entire system",
];
/** N2 有意不继承的 N1 章节：N2 用 EXAM / QUESTION DELIVERY CONTRACT + 立场层代替。 */
const N1_ONLY_ALLOWED = new Set(["GOAL, FIRST STEP, THEN EXECUTE", "FIRST STEP - THE ACCEPTANCE SHAPE"]);

const problems = [];
const info = [];
const headers = new Map();

for (const name of FILES) {
  const abs = join(DIR, name);
  const bytes = statSync(abs).size;
  const buf = readFileSync(abs);
  const text = buf.toString("utf8");

  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) problems.push(name + " 带 UTF-8 BOM");

  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/\n/g) || []).length;
  const bare = lf - crlf;
  const style = crlf && bare ? "mixed" : crlf ? "CRLF" : "LF";
  if (style === "mixed") problems.push(name + " 行尾混用：CRLF " + crlf + " / LF " + bare);

  const placeholders = text.match(/\{\{[A-Za-z_][A-Za-z0-9_]*\}\}/g) || [];
  if (placeholders.length) problems.push(name + " 有未渲染占位符：" + [...new Set(placeholders)].slice(0, 3).join(","));

  if (bytes > SIZE_LIMIT) problems.push(name + " 超过 " + SIZE_LIMIT + " 字节（现 " + bytes + "）");

  const lower = text.toLowerCase();
  const missing = INVARIANTS.filter((k) => !lower.includes(k));
  if (missing.length) problems.push(name + " 缺不变量锚点：" + missing.join(", "));

  const hs = [...text.matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1]);
  headers.set(name, new Set(hs));
  info.push({ name, bytes, style, crlf, bare, headers: hs.length, kb: (bytes / 1024).toFixed(1), tokens: Math.round(bytes / 4) });
}

const n1 = headers.get("N1.md");
const n2 = headers.get("N2.md");
if (n1 && n2) {
  const dropped = [...n1].filter((h) => !n2.has(h));
  const unexpected = dropped.filter((h) => !N1_ONLY_ALLOWED.has(h));
  if (unexpected.length) problems.push("N2 缺了 N1 的章节（非白名单）：" + unexpected.join(" | "));
  info.push({ dropped: dropped.length, allowed: dropped.filter((h) => N1_ONLY_ALLOWED.has(h)).length });
}

console.log("prompts :: " + FILES.length + " 个变体（上限 " + SIZE_LIMIT / 1024 + " KB）\n");
for (const i of info.slice(0, FILES.length)) {
  console.log(
    "  " + i.name.padEnd(7) + i.kb.padStart(8) + " KB · " + i.style.padEnd(4) +
    " · " + String(i.headers).padStart(2) + " 章 · 约 " + i.tokens + " tokens",
  );
}
const drop = info[info.length - 1];
if (drop && typeof drop.dropped === "number") {
  console.log("\n  N1→N2 章节差：" + drop.dropped + " 个，其中白名单内（有意删除）" + drop.allowed + " 个");
}

if (problems.length) {
  console.log("\n违反项：");
  for (const p of problems) console.log("  - " + p);
  console.log("\nPROMPTS-FAIL " + problems.length + " 项");
  process.exit(1);
}
console.log("\nPROMPTS-OK（无 BOM、行尾一致、无不变量缺失、章节差在白名单内）");
