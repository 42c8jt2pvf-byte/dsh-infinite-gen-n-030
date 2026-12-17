#!/usr/bin/env node
/**
 * 文档引用一致性：README 里写出来的路径、工具名、路由、日志/设置文件名，必须与磁盘和代码一致。
 *
 * 为什么要有：哈希一致性（docs.mjs）只管 CREDITS/USAGE 的 sha 与版本；README 是给人看的，
 * 里面那些 `test/xxx.mjs`、`armor_*` 工具名、`/armor2/*` 路由、`audit-YYYYMMDD.jsonl` 一旦
 * 与实物不符，读的人会照着去跑、去调、去翻一个不存在的文件，而且不会有任何报错。
 *
 * 判据：
 *   1 README 里所有 `` `dir/file` `` 形式的仓库相对路径都必须在磁盘上存在
 *   2 README 提到的每个 `armor_*` 工具名，都必须在 bundle/index.js 里以 name: "armor_*" 注册
 *   3 路由双向一致：index.js 注册的 `/armor2/*` 集合 == README 端点表里写的集合
 *   4 审计日志文件名与轮转阈值、设置文件名：README 的说法必须与代码常量一致
 *   5 审计事件 kind 双向一致：代码里 `audit("x")` 的集合 == README 里列出的 kind 集合
 *     （第 20 轮实测：代码 15 种、README 只写了 11 种 —— 缺的 4 种全是本次会话陆续加的）
 *   6 `recover-skip` 的 reason：README 列出的每个取值都必须是代码里真会写的（单向子集；
 *     README 用 `…` 表示举例，不要求穷举）
 *
 * 用法：node test/docs-refs.mjs [public 目录]
 */

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.argv[2] || fileURLToPath(new URL("..", import.meta.url));
const readme = readFileSync(join(ROOT, "README.md"), "utf8");
const code = readFileSync(join(ROOT, "bundle/index.js"), "utf8");
const problems = [];

/* 1. 仓库相对路径 */
const paths = [...new Set([...readme.matchAll(/`((?:bundle|test|tools|install|docs|knowledge|specialists)\/[^`\s]+)`/g)].map((m) => m[1]))];
const missingPaths = paths.filter((p) => !existsSync(join(ROOT, p.replace(/\/$/, ""))));
if (missingPaths.length) problems.push("README 引用了不存在的路径：" + missingPaths.join(", "));

/* 2. 工具名 */
const tools = [...new Set([...readme.matchAll(/`(armor_[a-z]+)`/g)].map((m) => m[1]))];
const registeredTools = [...new Set([...code.matchAll(/name:\s*"(armor_[a-z]+)"/g)].map((m) => m[1]))];
const missingTools = tools.filter((t) => !registeredTools.includes(t));
if (missingTools.length) problems.push("README 提到但代码里没注册的工具：" + missingTools.join(", "));

/* 3. 路由双向一致（端点表：以 | GET | `/armor2/x` | 或 | POST | 开头） */
const codeRoutes = [...new Set([...code.matchAll(/path:\s*"(\/armor2\/[a-z]+)"/g)].map((m) => m[1]))].sort();
const docRoutes = [...new Set(
  [...readme.matchAll(/^\|\s*(?:GET|POST)\s*\|\s*`(\/armor2\/[a-z]+)`/gm)].map((m) => m[1]),
)].sort();
const undocumented = codeRoutes.filter((r) => !docRoutes.includes(r));
const phantom = docRoutes.filter((r) => !codeRoutes.includes(r));
if (undocumented.length) problems.push("代码注册了但 README 端点表没写：" + undocumented.join(", "));
if (phantom.length) problems.push("README 端点表写了但代码没注册：" + phantom.join(", "));

/* 4. 日志与设置文件名、轮转阈值 */
const docChecks = [
  { doc: /audit-YYYYMMDD\.jsonl/, code: /"audit-" \+ day \+ "\.jsonl"/, label: "审计日志文件名 audit-YYYYMMDD.jsonl" },
  { doc: /512\s*KB/, code: /524288/, label: "审计日志轮转阈值 512 KB / 524288" },
  { doc: /\.dsh-armor2\.json/, code: /"\.dsh-armor2\.json"/, label: "设置文件名 .dsh-armor2.json" },
];
for (const c of docChecks) {
  const inDoc = c.doc.test(readme);
  const inCode = c.code.test(code);
  if (inDoc && !inCode) problems.push(c.label + "：README 有，代码里找不到对应常量");
  if (!inDoc && inCode) problems.push(c.label + "：代码有，README 没写");
}

/* 5. 审计 kind 双向一致 */
const codeKinds = [...new Set([...code.matchAll(/audit\(\s*"([a-z0-9-]+)"/g)].map((m) => m[1]))].sort();
const kindLine = readme.split("\n").find((l) => l.startsWith("`boot`（"));
let docKinds = [];
if (!kindLine) {
  problems.push("README 里找不到审计 kind 清单段（以 `boot`（ 开头的那一行）");
} else {
  // 每个 `·` 分段的首个反引号 token 才是 kind；`附 reason：` 后面的取值不算
  docKinds = [...new Set(
    kindLine.split("·").map((seg) => (seg.trim().match(/^`([a-z0-9-]+)`/) || [])[1]).filter(Boolean),
  )].sort();
  const undocumentedKinds = codeKinds.filter((k) => !docKinds.includes(k));
  const phantomKinds = docKinds.filter((k) => !codeKinds.includes(k));
  if (undocumentedKinds.length) problems.push("代码会写但 README 没列的审计 kind：" + undocumentedKinds.join(", "));
  if (phantomKinds.length) problems.push("README 列了但代码从不写的审计 kind：" + phantomKinds.join(", "));
}

console.log("docs-refs :: README ↔ 磁盘/代码\n");
console.log("  路径引用      " + paths.length + " 条 · 缺失 " + missingPaths.length);
console.log("  工具名        " + tools.length + " 个（" + tools.join(", ") + "）· 均注册 " + (missingTools.length === 0));
console.log("  路由          README " + docRoutes.length + " 条 / 代码 " + codeRoutes.length + " 条 · 差集 空 " + (undocumented.length + phantom.length === 0));
console.log("  文件名/阈值   " + docChecks.length + " 项比对");
console.log("  审计 kind     README " + docKinds.length + " 种 / 代码 " + codeKinds.length + " 种");

/* 6. recover-skip reason 子集 */
const codeReasons = new Set([...code.matchAll(/skip\("([a-z-]+)"/g)].map((m) => m[1]));
const reasonSeg = (kindLine || "").match(/附 reason：(.+?)…/);
if (reasonSeg) {
  const docReasons = [...new Set([...reasonSeg[1].matchAll(/`([a-z-]+)`/g)].map((m) => m[1]))];
  const phantomReasons = docReasons.filter((r) => !codeReasons.has(r));
  if (phantomReasons.length) problems.push("README 写了代码永不产生的 recover-skip reason：" + phantomReasons.join(", "));
  console.log("  skip reason   README " + docReasons.length + " 例（代码共 " + codeReasons.size + " 种）· 幽灵 " + phantomReasons.length);
}

if (problems.length) {
  console.log("\n违反项：");
  for (const p of problems) console.log("  - " + p);
  console.log("\nDOCS-REFS-FAIL " + problems.length + " 项");
  process.exit(1);
}
console.log("\nDOCS-REFS-OK（README 的路径/工具/路由/文件名与实物一致）");
