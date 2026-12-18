#!/usr/bin/env node
/**
 * 文档哈希与版本一致性：CREDITS / USAGE 里写死的 sha256、字节数、版本号，必须等于磁盘实物。
 *
 * 为什么要有：这类声明**不会自己失效报错**，只会慢慢变成谎话。
 * 本轮实测：5 行 CREDITS 里 4 行的 sha 与磁盘不符，其中一行还在声明「逐字节相同（上游）」，
 * 而那个文件已经被我们改过两次 —— 谁按这张表做完整性校验，校验的是一份不存在的文件。
 *
 * 判据：
 *   1 CREDITS 表格里每个 `bundle/...` 行的 sha256 必须等于磁盘文件 sha256
 *   2 USAGE 头部的版本号 / revision 必须等于 package.json version / index.js 的 REVISION
 *   3 USAGE 头部引用的提示词字节数与 sha256 必须等于磁盘 prompts/N2.md
 *
 * 用法：node test/docs.mjs [public 目录]
 */

import { readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.argv[2] || fileURLToPath(new URL("..", import.meta.url));
const sha = (rel) => createHash("sha256").update(readFileSync(join(ROOT, rel))).digest("hex");
const sizeOf = (rel) => statSync(join(ROOT, rel)).size;

const problems = [];
const rows = [];

/* 1. CREDITS 表格 */
const credits = readFileSync(join(ROOT, "CREDITS.md"), "utf8");
for (const line of credits.split("\n")) {
  const m = line.match(/^\|\s*`(bundle\/[^`]+)`\s*\|[^|]*\|\s*`([0-9a-f]{64})`\s*\|/);
  if (!m) continue;
  const [, rel, declared] = m;
  const actual = sha(rel);
  const ok = declared === actual;
  if (!ok) problems.push("CREDITS 声明 " + rel + " 的 sha 与磁盘不符（声明 " + declared.slice(0, 12) + "… / 实际 " + actual.slice(0, 12) + "…）");

  // 同一行写了字节数（`本版 86571 B` / `（40,325 B）`）也必须等于磁盘实物。
  // v3.11.2 就出现过「sha 同步了、字节数还是旧的」——旧判据只看 sha，没红。
  const sizeText = line.match(/本版\s*([\d,]+)\s*B/);
  if (sizeText) {
    const declaredSize = Number(sizeText[1].replace(/,/g, ""));
    const actualSize = sizeOf(rel);
    if (declaredSize !== actualSize) {
      problems.push("CREDITS 声明 " + rel + " 的字节数 " + declaredSize + " ≠ 磁盘 " + actualSize);
    }
  }

  rows.push({ rel, ok });
}

/* 2. USAGE 版本与 revision */
const usage = readFileSync(join(ROOT, "docs/USAGE.md"), "utf8");
const pkgVersion = JSON.parse(readFileSync(join(ROOT, "bundle/package.json"), "utf8")).version;
const revision = (readFileSync(join(ROOT, "bundle/index.js"), "utf8").match(/const REVISION = "([^"]+)"/) || [])[1];
const usageHead = usage.split("\n").slice(0, 8).join("\n");

const declaredVersion = (usageHead.match(/插件 `([0-9]+\.[0-9]+\.[0-9]+)`/) || [])[1];
if (declaredVersion !== pkgVersion) {
  problems.push("USAGE 版本号 " + declaredVersion + " ≠ package.json " + pkgVersion);
}
const declaredRev = (usageHead.match(/revision `([^`]+)`/) || [])[1];
if (declaredRev !== revision) {
  problems.push("USAGE revision " + declaredRev + " ≠ index.js " + revision);
}

/* 3. USAGE 引用的 N2 字节数与 sha */
const n2Size = sizeOf("bundle/prompts/N2.md");
const n2Sha = sha("bundle/prompts/N2.md");
const declaredSize = Number((usageHead.match(/N2（([\d,]+) B/) || [])[1]?.replace(/,/g, ""));
if (declaredSize !== n2Size) problems.push("USAGE 写 N2 = " + declaredSize + " B，磁盘 " + n2Size + " B");
const declaredN2 = (usageHead.match(/sha256 `([0-9a-f]{64})`/) || [])[1];
if (declaredN2 !== n2Sha) {
  problems.push("USAGE 写 N2 sha " + String(declaredN2).slice(0, 12) + "… ≠ 磁盘 " + n2Sha.slice(0, 12) + "…");
}

/* 4. README 首部「当前版本 / revision」必须同步 —— 第 35 轮才发现它从 3.8.0 起就没动过，
 *    漂了 9 个版本而 docs.mjs 一直绿：因为只查了 CREDITS 与 USAGE，没查 README。 */
const readme = readFileSync(join(ROOT, "README.md"), "utf8");
const readmeHead = readme.split("\n").slice(0, 20).join("\n");
const readmeVersion = (readmeHead.match(/当前版本 \*\*([0-9]+\.[0-9]+\.[0-9]+)\*\*/) || [])[1];
const readmeRev = (readmeHead.match(/revision `([^`]+)`/) || [])[1];
if (readmeVersion !== pkgVersion) {
  problems.push("README 当前版本 " + readmeVersion + " ≠ package.json " + pkgVersion);
}
if (readmeRev !== revision) {
  problems.push("README revision " + readmeRev + " ≠ index.js " + revision);
}

console.log("docs :: CREDITS " + rows.length + " 行哈希 · USAGE/README 头部版本/revision · USAGE N2\n");
console.log("  CREDITS 哈希   " + rows.filter((r) => r.ok).length + "/" + rows.length + " 与磁盘一致");
console.log("  USAGE 版本     " + declaredVersion + "（package.json " + pkgVersion + "）");
console.log("  USAGE revision " + declaredRev);
console.log("  USAGE N2       " + (declaredSize || "?") + " B · " + String(declaredN2 || "?").slice(0, 12) + "…（磁盘 " + n2Size + " B）");
console.log("  README 版本    " + readmeVersion + "（package.json " + pkgVersion + "）");

if (problems.length) {
  console.log("\n违反项：");
  for (const p of problems) console.log("  - " + p);
  console.log("\nDOCS-FAIL " + problems.length + " 项");
  process.exit(1);
}
console.log("\nDOCS-OK（文档里的哈希与版本全部等于磁盘实物）");
