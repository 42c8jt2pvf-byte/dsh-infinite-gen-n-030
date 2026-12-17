#!/usr/bin/env node
/**
 * 审计日志的容量行为：单日 512 KB 轮转 + 跨天保留 N 天。
 *
 * 为什么单独测：生产上一天只写 50–90 KB，512 KB 的轮转分支**永远不会被触发**，
 * 等于这段代码从没跑过。而它一旦写错，后果是日志无界增长或者干脆不写。
 * 另一半更隐蔽：轮转只管单日内，跨天的 audit-YYYYMMDD.jsonl 一直没人删 ——
 * 那才是真正的无界增长（一天一份，永不回收）。
 *
 * 判据：
 *   1 单日超 512 KB 触发轮转，产生 .1/.2/.3，且文件数 ≤ 4（当前 + 3 份）
 *   2 每个文件都不超过 512 KB + 单条最大长度（阈值是「写完再判」，必须留一条余量）
 *   3 落盘的是合法 JSONL，条条带 v/at/kind
 *   4 字段截断生效：500 字符的字段落盘后 ≤ 401（400 + 省略号）
 *   5 跨天清理：超过 7 天的 audit-*.jsonl* 被删，7 天内的保留
 *   6 未超限不轮转（否则每写一条都改名，日志直接丢）
 *
 * 用法：node test/audit-rotate.mjs
 */

import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// 必须在 import 插件前设定：dshHome() 读 process.env.DSH_HOME
const HOME = mkdtempSync(join(tmpdir(), "armor2-audit-"));
process.env.DSH_HOME = HOME;

const PLUGIN = process.argv[2] || fileURLToPath(new URL("../bundle/index.js", import.meta.url));
const mod = await import(pathToFileURL(PLUGIN).href + "?audit=" + Date.now());
const A = mod.__audit;
if (!A) {
  console.error("bundle 没有导出 __audit");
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

const DIR = A.auditDir();
const list = () => (existsSyncSafe(DIR) ? readdirSync(DIR).filter((n) => n.startsWith("audit-")).sort() : []);
function existsSyncSafe(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}
const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
const dayOffset = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10).replace(/-/g, "");

/* ---------- 1. 单日轮转 ---------- */
check("1 单日超 512 KB 触发轮转且文件数 ≤ 4", () => {
  const payload = "x".repeat(1000);
  // payload 会被截断到 400 字符 → 每条约 486 B；1200 条约 583 KB，必然跨过一次 512 KB。
  // 第一版只写 700 条（340 KB）根本没到阈值，于是「轮转没发生」被当成代码 bug。
  for (let i = 0; i < 1200; i += 1) A.audit("rotate-probe", { i, payload });
  const names = list();
  const rotated = names.filter((n) => /\.\d+$/.test(n));
  assert(rotated.length >= 1, "没有产生轮转副本：" + names.join(","));
  assert(names.length <= 4, "文件数应 ≤ 4（当前 + .1/.2/.3），实际 " + names.length + "：" + names.join(","));
});

/* ---------- 2. 单文件上限 ---------- */
check("2 每个文件 ≤ 512 KB + 单条余量", () => {
  for (const n of list()) {
    const size = statSync(join(DIR, n)).size;
    assert(size <= A.AUDIT_ROTATE_BYTES + 4096, n + " 超限：" + size + " B");
  }
});

/* ---------- 3. JSONL 合法 ---------- */
check("3 落盘为合法 JSONL（每条带 v/at/kind）", () => {
  let total = 0;
  for (const n of list()) {
    const text = readFileSync(join(DIR, n), "utf8").trim();
    if (!text) continue;
    for (const line of text.split("\n")) {
      const obj = JSON.parse(line);
      assert(obj.v === 2, "缺 v=2：" + line.slice(0, 60));
      assert(typeof obj.at === "string" && obj.at.length >= 20, "缺 at：" + line.slice(0, 60));
      assert(typeof obj.kind === "string" && obj.kind.length > 0, "缺 kind：" + line.slice(0, 60));
      total += 1;
    }
  }
  assert(total >= 1200, "应有 ≥1200 条记录，实际 " + total);
});

/* ---------- 4. 字段截断 ---------- */
check("4 字段超过 400 字符被截断", () => {
  const long = "y".repeat(500);
  A.audit("truncate-probe", { long });
  const file = join(DIR, "audit-" + today + ".jsonl");
  const lines = readFileSync(file, "utf8").trim().split("\n");
  const last = JSON.parse(lines[lines.length - 1]);
  assert(last.kind === "truncate-probe", "最后一条不是刚写的：" + last.kind);
  assert(last.long.length <= A.AUDIT_FIELD_LIMIT + 1, "字段未截断：" + last.long.length);
  assert(last.long.endsWith("…"), "截断后应带省略号：" + last.long.slice(-3));
});

/* ---------- 5. 跨天清理 ---------- */
check("5 超过 7 天的审计文件被删、7 天内的保留", () => {
  const oldFile = join(DIR, "audit-" + dayOffset(30) + ".jsonl");
  const oldRotated = join(DIR, "audit-" + dayOffset(30) + ".jsonl.1");
  const fresh = join(DIR, "audit-" + dayOffset(3) + ".jsonl");
  writeFileSync(oldFile, "{}\n", "utf8");
  writeFileSync(oldRotated, "{}\n", "utf8");
  writeFileSync(fresh, "{}\n", "utf8");
  // 清掉当天的「已清理」标记，强制再清一次
  delete A.state.audit.prunedDay;
  A.audit("prune-probe", {});
  const names = list();
  assert(!names.includes("audit-" + dayOffset(30) + ".jsonl"), "30 天前的文件没删");
  assert(!names.includes("audit-" + dayOffset(30) + ".jsonl.1"), "30 天前的轮转副本没删");
  assert(names.includes("audit-" + dayOffset(3) + ".jsonl"), "3 天前的文件不该删");
});

/* ---------- 6. 未超限不轮转 ---------- */
check("6 未超 512 KB 不轮转", () => {
  assert(A.AUDIT_ROTATE_BYTES === 524288, "轮转阈值被改动：" + A.AUDIT_ROTATE_BYTES);
  const rotatedBefore = list().filter((n) => /\.\d+$/.test(n)).length;
  const sizeBefore = statSync(join(DIR, "audit-" + today + ".jsonl")).size;
  assert(sizeBefore < A.AUDIT_ROTATE_BYTES, "当前文件已超阈值，这条判据失去意义：" + sizeBefore);
  // 再写一条小记录：仍在上限内，不该产生新副本（阈值若被改成 1，这里立刻变红）
  A.audit("no-rotate-probe", { small: 1 });
  const rotatedAfter = list().filter((n) => /\.\d+$/.test(n)).length;
  assert(rotatedAfter === rotatedBefore, "未超限却轮转了：" + rotatedBefore + " → " + rotatedAfter);
});

/* ---------------- 汇总 ---------------- */
const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (r.ok) console.log("  ok   " + r.name);
  else console.log("  FAIL " + r.name + " :: " + r.detail);
}
const finalNames = list();
console.log("");
console.log("落盘文件：" + finalNames.map((n) => n + " (" + statSync(join(DIR, n)).size + "B)").join(" · "));
rmSync(HOME, { recursive: true, force: true });
if (failed.length) {
  console.log("AUDIT-ROTATE-FAIL " + failed.length + " 项未过");
  process.exit(1);
}
console.log("AUDIT-ROTATE-OK（" + results.length + " 项：轮转 / 上限 / JSONL / 截断 / 跨天清理 / 阈值）");
