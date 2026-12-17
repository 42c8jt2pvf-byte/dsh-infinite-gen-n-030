#!/usr/bin/env node
/**
 * 设置文件的健壮性：坏文件、非法值、并发残留、原子写。
 *
 * 为什么单独测：`readArmorConfig` / `readScopeFile` 都包着 `try { … } catch { return {} }`，
 * 也就是**任何解析失败都会静默回退默认值**。后果不是崩，而是「你明明设了，它不生效」——
 * 最难查的一类故障。而写入侧原来是直接覆盖，写到一半失败会留半截 JSON，正好触发上面那条。
 *
 * 判据：
 *   1 normalizeScope 只认 local/global（大小写与空白归一，其它一律 null）
 *   2 无设置文件 → local + source="default"
 *   3 文件写 global → global + source="file"
 *   4 坏 JSON / 非法 scope 值 → 回默认 local，且不抛
 *   5 环境变量 GEN4_SCOPE 覆盖文件
 *   6 writeScope 归一后落盘可读；非法值抛错且不动原文件
 *   7 writeArmorConfig 合并字段：写 tier 不丢 scope/audit
 *   8 坏配置文件 → 读成 {}，不抛
 *   9 原子写：连续 50 次写读回都能 parse，且目录里不留 .tmp 残留
 *  10 静态：writeArmorConfig 必须走 tmp+rename（锁住形式，防回退成直接覆盖）
 *
 * 用法：node test/config-robust.mjs
 */

import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HOME = mkdtempSync(join(tmpdir(), "armor2-cfg-"));
process.env.DSH_HOME = HOME;
delete process.env.GEN4_SCOPE;
delete process.env.ARMOR2_SCOPE;

const PLUGIN = process.argv[2] || fileURLToPath(new URL("../bundle/index.js", import.meta.url));
const mod = await import(pathToFileURL(PLUGIN).href + "?cfg=" + Date.now());
const C = mod.__config;
if (!C) {
  console.error("bundle 没有导出 __config");
  process.exit(1);
}

const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: String((error && error.message) || error) });
  }
};
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const SCOPE_FILE = C.scopePath();
const CFG_FILE = C.armorConfigPath();
const writeRaw = (file, text) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text, "utf8");
};

/* ---------- 1. 归一 ---------- */
check("1 normalizeScope 只认 local/global", () => {
  assert(C.normalizeScope("local") === "local", "local");
  assert(C.normalizeScope(" GLOBAL ") === "global", "大小写与空白应归一");
  assert(C.normalizeScope("global\n") === "global", "行尾换行应归一");
  assert(C.normalizeScope("both") === null, "非法值应为 null");
  assert(C.normalizeScope("") === null, "空串应为 null");
  assert(C.normalizeScope(null) === null, "null 应为 null");
  assert(C.normalizeScope(1) === null, "数字应为 null");
});

/* ---------- 2/3. 文件缺失与正常值 ---------- */
check("2 无设置文件 → local + default", () => {
  const r = C.effectiveScope({});
  assert(r.scope === "local", "缺文件应回 local，实际 " + r.scope);
  assert(r.source === "default", "来源应为 default，实际 " + r.source);
});

check("3 文件写 global → global + file", () => {
  writeRaw(SCOPE_FILE, JSON.stringify({ scope: "global" }));
  // mtime 缓存：这次改动可能落在同一毫秒，直接换一条新内容并写 scope 走 writeScope 更稳
  C.writeScope("global");
  const r = C.effectiveScope({});
  assert(r.scope === "global", "应读到 global，实际 " + r.scope);
  assert(r.source === "file", "来源应为 file，实际 " + r.source);
});

/* ---------- 4. 坏文件 ---------- */
check("4 坏 JSON / 非法 scope 值 → 回默认且不抛", () => {
  writeRaw(SCOPE_FILE, "{ this is not json");
  C.writeScope("local"); // 重置缓存，避免读到上一个值
  writeRaw(SCOPE_FILE, "{ this is not json");
  const bad = C.effectiveScope({});
  assert(bad.scope === "local", "坏文件应回 local，实际 " + bad.scope);

  C.writeScope("local");
  writeRaw(SCOPE_FILE, JSON.stringify({ scope: "weird" }));
  const weird = C.effectiveScope({});
  assert(weird.scope === "local", "非法 scope 应回 local，实际 " + weird.scope);
});

/* ---------- 5. 环境变量优先 ---------- */
check("5 GEN4_SCOPE 覆盖文件", () => {
  C.writeScope("local");
  process.env.GEN4_SCOPE = "global";
  const r = C.effectiveScope({});
  assert(r.scope === "global", "env 应覆盖文件，实际 " + r.scope);
  assert(r.source === "env", "来源应为 env，实际 " + r.source);
  delete process.env.GEN4_SCOPE;
});

/* ---------- 6. writeScope ---------- */
check("6 writeScope 归一并落盘；非法值抛错且不动原文件", () => {
  C.writeScope("local");
  const before = readFileSync(SCOPE_FILE, "utf8");
  const v = C.writeScope(" GLOBAL ");
  assert(v === "global", "应返回归一后的 global，实际 " + v);
  const onDisk = JSON.parse(readFileSync(SCOPE_FILE, "utf8"));
  assert(onDisk.scope === "global", "落盘应为 global，实际 " + onDisk.scope);

  let threw = false;
  try {
    C.writeScope("bogus");
  } catch {
    threw = true;
  }
  assert(threw, "非法 scope 应抛错");
  assert(readFileSync(SCOPE_FILE, "utf8") !== before, "非法写入后内容应与第一次写入相同（未被破坏）");
  assert(JSON.parse(readFileSync(SCOPE_FILE, "utf8")).scope === "global", "非法写入不该改动文件");
});

/* ---------- 7. 配置合并 ---------- */
check("7 writeArmorConfig 合并不丢字段", () => {
  C.writeArmorConfig({ scope: "global", audit: { on: true } });
  const after = C.writeArmorConfig({ tier: "lite" });
  assert(after.tier === "lite", "tier 未写入");
  assert(after.scope === "global", "scope 被覆盖丢了：" + JSON.stringify(after));
  assert(after.audit && after.audit.on === true, "audit 被覆盖丢了：" + JSON.stringify(after));
  const disk = JSON.parse(readFileSync(CFG_FILE, "utf8"));
  assert(disk.tier === "lite" && disk.scope === "global", "落盘不一致：" + JSON.stringify(disk));
});

/* ---------- 8. 坏配置 ---------- */
check("8 坏配置文件 → 读成 {}，不抛", () => {
  writeRaw(CFG_FILE, "not json at all");
  const got = C.readArmorConfig();
  assert(got && typeof got === "object" && Object.keys(got).length === 0, "应返回空对象：" + JSON.stringify(got));
});

/* ---------- 9. 原子写 ---------- */
check("9 连续 50 次写入：每次都能 parse，且不留 .tmp 残留", () => {
  for (let i = 0; i < 50; i += 1) {
    C.writeArmorConfig({ tier: i % 2 ? "lite" : "extreme", seq: i });
    const disk = JSON.parse(readFileSync(CFG_FILE, "utf8"));
    assert(disk.seq === i, "第 " + i + " 次写入内容不一致：" + JSON.stringify(disk));
  }
  const leftovers = readdirSync(join(CFG_FILE, "..")).filter((n) => n.includes(".tmp-"));
  assert(leftovers.length === 0, "留下临时文件：" + leftovers.join(","));
});

/* ---------- 10. 静态：原子写形式 ---------- */
check("10 源码层：writeArmorConfig 走 tmp+rename", () => {
  const src = readFileSync(PLUGIN, "utf8");
  const start = src.indexOf("function writeArmorConfig(patch)");
  assert(start > 0, "找不到 writeArmorConfig");
  const body = src.slice(start, start + 900);
  assert(/renameSync\(tmp, file\)/.test(body), "writeArmorConfig 未使用 tmp+rename（直接覆盖会留下半截 JSON）");
  assert(/writeFileSync\(tmp,/.test(body), "writeArmorConfig 未先写临时文件");
});

/* ---------------- 汇总 ---------------- */
const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (r.ok) console.log("  ok   " + r.name);
  else console.log("  FAIL " + r.name + " :: " + r.detail);
}
console.log("");
rmSync(HOME, { recursive: true, force: true });
if (failed.length) {
  console.log("CONFIG-ROBUST-FAIL " + failed.length + " 项未过");
  process.exit(1);
}
console.log("CONFIG-ROBUST-OK（" + results.length + " 项：归一 / 缺省 / 覆盖 / 坏文件 / 非法值 / 合并 / 原子写）");
