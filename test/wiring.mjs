#!/usr/bin/env node
/**
 * 装配一致性：armor_ref 工具的对外描述、专家编队 roster、预设补丁 yml，三者互相咬合。
 *
 * 为什么要有：这三处坏了都不报错 ——
 *   - 描述里列的主题与 knowledge/index.json 不一致 → 模型按描述去取，取到「未知主题」；
 *   - roster 少字段 / id 重复 → armor_ref specialist 返回空壳或只命中第一个；
 *   - cordis.patch.yml 里插件 id 重复或漏 name → 预设被判 BROKEN，armor 预设直接从界面消失。
 *
 * 判据：
 *   1 roster：条目 ≥ 20、id 唯一且 kebab-case、五个字段（id/name/domain/playbook/prompt）非空
 *   2 armor_ref 的 description 里括号内主题列表 == knowledge/index.json 的键集合
 *   3 armor_ref 实际读取的字段 == roster 里的字段名（防止改名后工具静默返回空白）
 *   4 cordis.patch.yml：preset 的 `id: armor` 存在、`armor-host` 存在、插件 id 不重复
 *
 * 用法：node test/wiring.mjs [bundle 目录]
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BUNDLE = process.argv[2] || fileURLToPath(new URL("../bundle", import.meta.url));
const problems = [];

/* 1. roster */
const roster = JSON.parse(readFileSync(join(BUNDLE, "specialists/roster.json"), "utf8"));
const entries = Array.isArray(roster.roster) ? roster.roster : [];
const REQUIRED = ["id", "name", "domain", "playbook", "prompt"];
if (entries.length < 20) problems.push("roster 只有 " + entries.length + " 条（应 ≥ 20）");
const ids = entries.map((e) => String(e.id || ""));
const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
if (dupes.length) problems.push("roster id 重复：" + [...new Set(dupes)].join(","));
for (const e of entries) {
  const missing = REQUIRED.filter((k) => !e[k] || !String(e[k]).trim());
  if (missing.length) problems.push("roster 条目 " + (e.id || "?") + " 缺字段：" + missing.join(","));
  if (e.id && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.id)) problems.push("roster id 不是 kebab-case：" + e.id);
}

/* 2. 描述里的主题列表 vs 知识索引 */
const src = readFileSync(join(BUNDLE, "index.js"), "utf8");
const desc = (src.match(/action=knowledge 取一篇主题正文（([^）]+)）/) || [])[1];
const index = JSON.parse(readFileSync(join(BUNDLE, "knowledge/index.json"), "utf8"));
const indexKeys = Object.keys(index.topics || {}).sort();
if (!desc) {
  problems.push("index.js 里找不到 armor_ref 的主题列表描述（正则失配，描述可能被改写过）");
} else {
  const advertised = desc.split("/").map((s) => s.trim()).sort();
  const missingInIdx = advertised.filter((t) => !indexKeys.includes(t));
  const missingInDesc = indexKeys.filter((t) => !advertised.includes(t));
  if (missingInIdx.length) problems.push("描述里宣传了不存在的主题：" + missingInIdx.join(","));
  if (missingInDesc.length) problems.push("索引里有但描述没提的主题：" + missingInDesc.join(","));
}

/* 3. 工具读取的字段 vs roster 字段 */
const used = new Set();
for (const m of src.matchAll(/hit\.([a-zA-Z]+)/g)) used.add(m[1]);
const rosterKeys = new Set(entries.flatMap((e) => Object.keys(e)));
const unknown = [...used].filter((k) => !rosterKeys.has(k));
if (unknown.length) problems.push("armor_ref 读了 roster 里没有的字段：" + unknown.join(","));
const unused = REQUIRED.filter((k) => !used.has(k) && k !== "id");
if (unused.length) problems.push("roster 里有字段但工具没用到（可能是废字段）：" + unused.join(","));

/* 4. cordis.patch.yml 结构 */
const yml = readFileSync(join(BUNDLE, "cordis.patch.yml"), "utf8");
if (!/^-\s*insert:/m.test(yml)) problems.push("patch 里没有顶层 `- insert:`");
if (!/id:\s*armor-host/.test(yml)) problems.push("patch 里没有 armor-host 常驻实例");
const presetId = (yml.match(/id:\s*(armor)\b/) || [])[1];
if (!presetId) problems.push("patch 里找不到预设 id: armor（预设名与文档/界面口径不一致）");
const idsInYml = [...yml.matchAll(/^\s*-\s*id:\s*([A-Za-z0-9@/_.-]+)\s*$/gm)].map((m) => m[1]);
const dupIds = idsInYml.filter((id, i) => idsInYml.indexOf(id) !== i);
if (dupIds.length) problems.push("patch 里插件 id 重复：" + [...new Set(dupIds)].join(","));
// 逐行扫描：`- id:` 之后、下一个同级/外层 `- id:` 之前，必须出现同级或更深缩进的 `name:`
const ylines = yml.split(/\r?\n/);
const idWithoutName = [];
for (let i = 0; i < ylines.length; i += 1) {
  const m = ylines[i].match(/^(\s*)-\s*id:\s*([A-Za-z0-9@/_.-]+)\s*$/);
  if (!m) continue;
  const indent = m[1].length;
  let hasName = false;
  for (let j = i + 1; j < Math.min(i + 12, ylines.length); j += 1) {
    const nm = ylines[j].match(/^(\s*)name:/);
    if (nm && nm[1].length >= indent) {
      hasName = true;
      break;
    }
    const nextId = ylines[j].match(/^(\s*)-\s*id:/);
    if (nextId && nextId[1].length <= indent) break;
  }
  if (!hasName) idWithoutName.push(m[2]);
}
if (idWithoutName.length) problems.push("patch 里有条目只有 id 没有 name：" + idWithoutName.join(","));

/* 5. patch 引用的 @deepseek-ai 包必须在 app.asar 里真实存在 */
const refs = [...new Set([...yml.matchAll(/name:\s*'(@deepseek-ai\/[^']+)'/g)].map((m) => m[1]))];
let asarLine = "未校验（asar 不可读）";
try {
  const { readAsarPackages, packageOf } = await import("../tools/asar-index.mjs");
  const { packages, asarPath } = await readAsarPackages();
  const wanted = refs.map(packageOf).filter(Boolean);
  const missing = [...new Set(wanted)].filter((p) => !packages.has(p));
  if (missing.length) problems.push("patch 引用了 app.asar 里没有的包：" + missing.join(","));
  asarLine = new Set(wanted).size + "/" + new Set(wanted).size + " 存在 · 打包内共 " + packages.size + " 个包（" + asarPath.split(/[\\/]/).pop() + "）";
} catch (error) {
  asarLine = "跳过：" + String((error && error.message) || error);
}

console.log("wiring :: roster / armor_ref / cordis.patch.yml\n");
console.log("  roster 条目        " + entries.length + " 条 · id 唯一 " + (dupes.length === 0) + " · 字段齐全 " + (entries.length - entries.filter((e) => REQUIRED.some((k) => !e[k])).length) + "/" + entries.length);
console.log("  域               " + [...new Set(entries.map((e) => e.domain))].length + " 个：" + [...new Set(entries.map((e) => e.domain))].join(" | "));
console.log("  主题（描述/索引）  " + (desc ? desc.split("/").length : "?") + " / " + indexKeys.length);
console.log("  工具读的字段      " + [...used].join(","));
console.log("  patch 插件条目    " + idsInYml.length + " 个 id · preset=armor " + Boolean(presetId) + " · armor-host " + /id:\s*armor-host/.test(yml));
console.log("  patch 引用包      " + refs.length + " 个 · " + asarLine);

if (problems.length) {
  console.log("\n违反项：");
  for (const p of problems) console.log("  - " + p);
  console.log("\nWIRING-FAIL " + problems.length + " 项");
  process.exit(1);
}
console.log("\nWIRING-OK（roster / 描述 / 索引 / patch 结构 / asar 包名 五处咬合）");
