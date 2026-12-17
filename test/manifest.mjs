#!/usr/bin/env node
/**
 * 清单-磁盘一致性：包装清单、知识索引、语言包、安装校验，四份「目录性真相」对磁盘。
 *
 * 为什么要有：这类漂移不会报错，只会静默少东西 ——
 *   - package.json `files` 漏一项 → pnpm pack 不打进去 → 装上后运行时才发现缺文件；
 *   - knowledge/index.json 指向不存在的话题 → armor_ref 取到空；
 *   - 磁盘上有索引没登记的文件 → 永远取不到；
 *   - locale/{zh,en}.json 键不一致 → 英文环境看到中文或空白；
 *   - 安装器只校验 index.js → client.js 漏打时 UI 静默消失，排障最费时间。
 *
 * 判据（任一违反 exit 1）：
 *   1 每个 `files` 条目在 bundle 目录存在（通配符按实际命中数 ≥1 判）
 *   2 bundle 目录里除白名单外没有未打包文件（备份件不许留在发布目录）
 *   3 knowledge/index.json 的每个目标文件存在；每个 .md 都被至少一个话题引用
 *   4 locale 各语言键集合完全一致
 *   5 install 脚本的读回校验必须点名 client.js 与 cordis.patch.yml
 *
 * 用法：node test/manifest.mjs [bundle 目录]
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BUNDLE = process.argv[2] || fileURLToPath(new URL("../bundle", import.meta.url));
const INSTALLER = fileURLToPath(new URL("../install/install-armor2.mjs", import.meta.url));

/** `files` 之外允许存在于发布目录的项（package.json 自身永远会被打包）。 */
const ALLOWED_UNPACKAGED = new Set(["package.json"]);

const problems = [];
const pkg = JSON.parse(readFileSync(join(BUNDLE, "package.json"), "utf8"));

/* 1. files 条目存在性 */
const listAll = (dir, base = "") => {
  const out = [];
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    const rel = base ? base + "/" + name : name;
    if (statSync(abs).isDirectory()) out.push(...listAll(abs, rel));
    else out.push(rel);
  }
  return out;
};
const disk = listAll(BUNDLE);

for (const entry of pkg.files) {
  if (entry.includes("*")) {
    const dir = entry.replace(/\/\*.*$/, "");
    const re = new RegExp("^" + entry.replace(/[.]/g, "\\.").replace(/\*/g, "[^/]+") + "$");
    const hit = disk.filter((p) => (dir && dir !== entry ? p.startsWith(dir + "/") : true) && re.test(p));
    if (!hit.length) problems.push("files 通配符零命中：" + entry);
    continue;
  }
  const abs = join(BUNDLE, entry);
  if (!existsSync(abs)) problems.push("files 条目不存在：" + entry);
}

/* 2. 未打包文件（发布目录不许留备份/草稿） */
const covered = (rel) =>
  pkg.files.some((entry) => {
    if (entry.includes("*")) {
      const re = new RegExp("^" + entry.replace(/[.]/g, "\\.").replace(/\*/g, "[^/]+") + "$");
      return re.test(rel);
    }
    return rel === entry || rel.startsWith(entry + "/");
  });
const stray = disk.filter((rel) => !covered(rel) && !ALLOWED_UNPACKAGED.has(rel));
for (const rel of stray) problems.push("发布目录内有未打包文件：" + rel);

/* 3. 知识索引双向 */
const kdir = join(BUNDLE, "knowledge");
const kidx = JSON.parse(readFileSync(join(kdir, "index.json"), "utf8"));
const files = new Set(readdirSync(kdir).filter((n) => n.endsWith(".md")));
const refs = new Set();
for (const [topic, target] of Object.entries(kidx.topics || {})) {
  if (!files.has(target)) problems.push("知识索引指向不存在的文件：topics." + topic + " → " + target);
  refs.add(target);
}
for (const f of files) if (!refs.has(f)) problems.push("知识文件没被任何话题引用：" + f);

/* 4. 语言包键一致 */
const localeDir = join(BUNDLE, "locale");
const locales = readdirSync(localeDir).filter((n) => n.endsWith(".json")).sort();
const flatten = (obj, prefix = "") =>
  Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" && !Array.isArray(v) ? flatten(v, prefix + k + ".") : [prefix + k],
  );
const keySets = locales.map((n) => ({ n, keys: new Set(flatten(JSON.parse(readFileSync(join(localeDir, n), "utf8")))) }));
if (keySets.length > 1) {
  const [base, ...rest] = keySets;
  for (const other of rest) {
    for (const k of base.keys) if (!other.keys.has(k)) problems.push("locale/" + other.n + " 缺键：" + k);
    for (const k of other.keys) if (!base.keys.has(k)) problems.push("locale/" + base.n + " 缺键：" + k);
  }
}

/* 5. 安装读回校验点名关键文件 */
const installer = readFileSync(INSTALLER, "utf8");
for (const f of ["client.js", "cordis.patch.yml"]) {
  if (!installer.includes('"' + f + '"')) problems.push("安装读回校验没点名 " + f + "（漏打时无法发现）");
}

/* 6. engines.dsh 版本声明（宿主 dsh-app-boot 会读它，不满足则报 incompatible-version 拒绝加载） */
{
  const eng = pkg.engines && typeof pkg.engines === "object" ? pkg.engines.dsh : undefined;
  if (typeof eng !== "string" || !eng.trim()) {
    problems.push("engines.dsh 缺失或不是字符串（宿主无法做兼容检查，旧版会静默缺功能）");
  } else if (!/^[\w.^\s<>=~|*\-]+$/.test(eng)) {
    // 第一版正则只认数字和比较符，把 `>=0.3.0-rc.2` 里的 `rc` 判成非法——
    // semver range 本来就允许 prerelease 标识符与 x 通配，所以字符集要含字母。
    problems.push("engines.dsh 不是合法 semver 范围：" + eng);
  }
}

console.log("manifest :: " + disk.length + " 个文件 · files " + pkg.files.length + " 条 · 知识 " + files.size + " 篇 · locale " + locales.join("/") + "\n");
console.log("  files 全存在                  " + (problems.some((p) => p.includes("files")) ? "✗" : "✓"));
console.log("  发布目录无未登记文件          " + (problems.some((p) => p.includes("未打包文件")) ? "✗" : "✓"));
console.log("  知识索引 ↔ 磁盘双向一致       " + (problems.some((p) => p.includes("知识")) ? "✗" : "✓"));
console.log("  locale 键集合一致             " + (problems.some((p) => p.includes("locale")) ? "✗" : "✓"));
console.log("  安装校验点名 client+patch     " + (problems.some((p) => p.includes("安装读回校验")) ? "✗" : "✓"));
console.log("  engines.dsh 声明              " + (problems.some((p) => p.includes("engines.dsh")) ? "✗" : "✓ " + pkg.engines.dsh));

if (problems.length) {
  console.log("\n违反项：");
  for (const p of problems) console.log("  - " + p);
  console.log("\nMANIFEST-FAIL " + problems.length + " 项");
  process.exit(1);
}
console.log("\nMANIFEST-OK（四份清单与磁盘实物一致）");
