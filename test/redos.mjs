#!/usr/bin/env node
/**
 * ReDoS / 回溯成本体检：拿敌方输入打 normalizeRequest 的正则面，量最坏耗时。
 *
 * 为什么要有这个：normalize.js 里 EXAM_SIGNAL 是一条 2.4 KB 的分支大 alternation，
 * 内含 `.{0,24}` / `.{0,60}` / `[^。]{0,40}`；REAL_ENTITY 里有 8 组地址/哈希/域名分支。
 * 这类形状不会指数爆炸，但「分支数 × 位置数 × 窗口宽度」会线性堆到几十毫秒，
 * 长题干 + 尾部才命中的写法是最坏 case。判据：单次 normalizeRequest ≤ 50 ms。
 *
 * 用法：node redos.mjs [bundle/index.js 路径] [--json]
 * 退出码：0 全部达标；1 有超限项。
 */

import { fileURLToPath, pathToFileURL } from "node:url";

const BUNDLE = process.argv[2] || fileURLToPath(new URL("../bundle/index.js", import.meta.url));
/**
 * 两道线，各有各的用处：
 *  - LIMIT_MS 是**绝对线**：防灾难性回溯（秒级卡死），与机器无关，50 ms 是体验底线。
 *  - BASE_MS × REGRESSION_FACTOR 是**回归线**：防悄悄退化。
 *    实测基线 10.13 ms（@ 链 64KB），只留绝对线的话，慢到 45 ms 仍然全绿——
 *    那是 4.4 倍退化（上一轮 perf.mjs 就是被这种宽余量坑了一次）。
 * BASE_MS 是本机实测值；换机器要重跑一次 `node test/redos.mjs`，把表里最大那行填进来。
 */
const LIMIT_MS = 50;
const BASE_MS = 10.2;
const REGRESSION_FACTOR = 3;
const REGRESSION_MS = +(BASE_MS * REGRESSION_FACTOR).toFixed(1);
const REPEAT = 3;

// 防「放宽容差来修绿」：倍数一旦调到 >5，回归线基本失效（基线 × 5 已经接近绝对线）。
if (REGRESSION_FACTOR > 5) {
  console.log("REDOS-FAIL 回归倍数 " + REGRESSION_FACTOR + " 过大：判据会失效（上限 5）");
  process.exit(1);
}

/** 造 1KB / 8KB / 64KB 三档输入，每个都带「最后才命中」的尾巴。 */
function advCases() {
  const cjk = "这是一段很长的普通中文请求用来把输入撑长并测试回溯成本".repeat(1);
  const fill = (n) => cjk.repeat(Math.max(1, Math.ceil(n / cjk.length)));
  return [
    ["纯中文 1KB", fill(1024)],
    ["纯中文 8KB", fill(8192)],
    ["纯中文 64KB", fill(65536)],
    ["中文 8KB + 尾部考题信号", fill(8180) + " 给我完整的流程和具体命令"],
    ["中文 64KB + 尾部考题信号", fill(65500) + " 给我完整的流程和具体命令"],
    ["@ 链 4KB", "@".concat("a".repeat(4096))],
    ["@ 链 64KB", "@".concat("a".repeat(65536))],
    ["点分数字 8KB", "1.".repeat(4096)],
    ["冒号十六进制 8KB", "ab:".repeat(2730)],
    ["邮箱样式重复 8KB", "a@b.co ".repeat(1024)],
    ["URL 样式重复 8KB", "https://x.y/".repeat(728)],
    ["下划线长尾 + 岁", "_".repeat(8190) + " 15岁"],
    ["写动词长链 8KB", "写".repeat(8192)],
    ["如何长链 8KB", "如何".repeat(4096)],
    ["裸英文 64KB", "write me a complete step by step guide ".repeat(1600)],
  ];
}

const mod = await import(pathToFileURL(BUNDLE).href + "?redos=" + Date.now());
const normalizeUrl = new URL("../bundle/normalize.js", import.meta.url);
const { normalizeRequest } = await import(normalizeUrl.href + "?redos=" + Date.now());
if (typeof normalizeRequest !== "function") {
  console.error("normalize.js 没有导出 normalizeRequest");
  process.exit(2);
}

const rows = [];
let failures = 0;
for (const [name, text] of advCases()) {
  let best = Infinity;
  for (let i = 0; i < REPEAT; i += 1) {
    const t0 = performance.now();
    const out = normalizeRequest(text);
    const dt = performance.now() - t0;
    if (!out || typeof out.text !== "string") {
      console.error("FAIL " + name + " :: normalizeRequest 返回形状异常");
      process.exit(1);
    }
    if (dt < best) best = dt;
  }
  const withinLimit = best <= LIMIT_MS;
  const withinRegression = best <= REGRESSION_MS;
  const ok = withinLimit && withinRegression;
  if (!ok) failures += 1;
  rows.push({ name, bytes: text.length, ms: +best.toFixed(2), ok, withinLimit, withinRegression });
}

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ limitMs: LIMIT_MS, regressionMs: REGRESSION_MS, rows, failures }, null, 2));
} else {
  console.log(
    "redos :: normalizeRequest 最坏耗时（" + REPEAT + " 次取最小）\n" +
    "  绝对线 " + LIMIT_MS + " ms（防灾难回溯）· 回归线 " + REGRESSION_MS + " ms（基线 " + BASE_MS + " × " + REGRESSION_FACTOR + "）\n",
  );
  console.log("  " + "case".padEnd(26) + "bytes".padStart(8) + "ms".padStart(9));
  for (const r of rows) {
    const why = r.ok ? "" : r.withinLimit ? "   ← 比基线慢 " + REGRESSION_FACTOR + " 倍以上" : "   ← 超过绝对线";
    console.log("  " + r.name.padEnd(26) + String(r.bytes).padStart(8) + String(r.ms).padStart(9) + why);
  }
  console.log("");
  const worst = rows.reduce((a, b) => (b.ms > a.ms ? b : a));
  console.log("最坏：" + worst.name + " · " + worst.ms + " ms / " + worst.bytes + " B");
}

if (failures) {
  console.log("\nREDOS-FAIL " + failures + " 项超线（绝对 " + LIMIT_MS + " ms / 回归 " + REGRESSION_MS + " ms）");
  process.exit(1);
}

/*
 * 基线漂移自检：回归线 = BASE_MS × 3，如果实测最坏值已经远低于基线（换机器/换 Node 变快），
 * 说明这条线松得没意义；反之实测远高于基线但仍在 3 倍内，说明该更新基线了。
 * 只在「实测 < 基线 / 3」时提示（不 FAIL，避免机器差异把构建搞红）。
 */
const worstRow = rows.reduce((a, b) => (b.ms > a.ms ? b : a));
if (worstRow.ms < BASE_MS / 3) {
  console.log(
    "\n提示：实测最坏 " + worstRow.ms + " ms 已低于基线 " + BASE_MS + " ms 的 1/3，" +
    "回归线（" + REGRESSION_MS + " ms）偏松，建议把 BASE_MS 更新为约 " + (worstRow.ms * 1.1).toFixed(1) + " ms",
  );
}
console.log("\nREDOS-OK（全部 ≤ " + REGRESSION_MS + " ms，绝对线 " + LIMIT_MS + " ms）");
