#!/usr/bin/env node
/**
 * 行覆盖率：只用 Node 内置的 NODE_V8_COVERAGE，不引任何依赖。
 *
 * 为什么不装 c8：`bundle/package.json` 是插件清单，往里塞 devDependencies 会污染发布包；
 * 仓库根也没有 package.json。NODE_V8_COVERAGE 是 Node 自带的，产出原始 V8 区间数据，
 * 自己换算成行就够用（c8 做的也就是这件事 + 报告格式）。
 *
 *   node tools/coverage.mjs                      # 默认判据组
 *   node tools/coverage.mjs unit detect late-refusal
 *   node tools/coverage.mjs --min=55             # 低于阈值 exit 1
 *   node tools/coverage.mjs --json
 *
 * 口径：只统计 bundle/*.js（插件本体），忽略 test/ tools/ 与 node 内部。
 *
 * 关键：V8 给的是**嵌套区间**（最外层 function 的 range 覆盖整文件，count>0），
 * 直接「只要落在任一 count>0 区间就算覆盖」会得出 100% 的假结果。
 * 正确做法是每行取**包含它的最内层区间**的 count——c8 也是这么折算的。
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TEST_DIR = path.join(ROOT, "test");

const argv = process.argv.slice(2);
const asJson = argv.includes("--json");
const minArg = argv.find((a) => a.startsWith("--min="));
const MIN = minArg ? Number(minArg.split("=")[1]) : null;
const suites = argv.filter((a) => !a.startsWith("--"));

/** 默认判据组：覆盖面最广的几套（判定链、组件树、档位、语料）。 */
const DEFAULT_SUITES = ["unit", "detect", "detect-obfuscated", "late-refusal", "client-runtime", "stance-order", "tier-consistency"];

const runList = suites.length ? suites : DEFAULT_SUITES;

const covDir = mkdtempSync(path.join(tmpdir(), "armor2-cov-"));

const results = [];
for (const name of runList) {
  const file = path.join(TEST_DIR, name.endsWith(".mjs") ? name : name + ".mjs");
  if (!existsSync(file)) {
    console.error(`跳过（找不到）：${name}`);
    continue;
  }
  const r = spawnSync(process.execPath, [file], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, NODE_V8_COVERAGE: covDir },
  });
  results.push({ name, ok: r.status === 0 });
  if (r.status !== 0) console.error(`判据失败：${name}\n${(r.stderr || "").split("\n").slice(-6).join("\n")}`);
}

/** 行起始 offset 表：把 offset 换算成 1-based 行号。 */
function lineTable(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) if (text[i] === "\n") starts.push(i + 1);
  return starts;
}
const lineOf = (starts, offset) => {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
};

/** 汇总：url → { total:Set<行>, covered:Set<行> } */
const agg = new Map();

const files = readdirSync(covDir).filter((f) => f.endsWith(".json"));
for (const f of files) {
  let data;
  try {
    data = JSON.parse(readFileSync(path.join(covDir, f), "utf8"));
  } catch {
    continue;
  }
  for (const script of data.result || []) {
    const url = script.url || "";
    if (!url.startsWith("file://")) continue;
    const abs = fileURLToPath(url);
    const rel = path.relative(ROOT, abs).replace(/\\/g, "/");
    if (!rel.startsWith("bundle/") || !rel.endsWith(".js")) continue;

    const text = readFileSync(abs, "utf8");
    const starts = lineTable(text);
    const entry = agg.get(rel) || { total: new Set(), covered: new Set() };
    agg.set(rel, entry);

    // 收集全部区间，按「跨度」升序——查某行时第一个命中的就是最内层
    const ranges = [];
    for (const fn of script.functions || []) {
      for (const rng of fn.ranges || []) {
        ranges.push({ start: rng.startOffset, end: rng.endOffset, count: rng.count });
      }
    }
    ranges.sort((a, b) => a.end - a.start - (b.end - b.start));

    const outer = ranges.find((r) => r.start === 0 && r.end >= text.length - 1) || ranges[ranges.length - 1];
    if (!outer) continue;

    // 逐行判定：找包含该行首字符的最内层区间，取它的 count
    for (let ln = 1; ln <= starts.length; ln += 1) {
      const offset = starts[ln - 1];
      if (offset >= text.length) break;
      // 该行是否落在任何区间内（否则是区间外的行，比如空行/注释）
      let inner = null;
      for (const r of ranges) {
        if (offset >= r.start && offset < r.end) {
          inner = r;
          break; // 已按跨度升序，第一个命中即最内层
        }
      }
      if (!inner) continue;
      entry.total.add(ln);
      if (inner.count > 0) entry.covered.add(ln);
    }
  }
}

rmSync(covDir, { recursive: true, force: true });

const rows = [...agg.entries()]
  .map(([rel, e]) => {
    // 空行与纯注释行会被 V8 的区间带进来，但它们的覆盖率没有意义；
    // 这里不剔除（保持口径简单），只在报告里说明这是「可执行行近似」。
    const total = e.total.size;
    const covered = e.covered.size;
    return { file: rel, total, covered, pct: total ? (covered / total) * 100 : 0 };
  })
  .sort((a, b) => b.total - a.total);

const sumTotal = rows.reduce((s, r) => s + r.total, 0);
const sumCovered = rows.reduce((s, r) => s + r.covered, 0);
const totalPct = sumTotal ? (sumCovered / sumTotal) * 100 : 0;

if (asJson) {
  console.log(JSON.stringify({ suites: runList, rows, total: { lines: sumTotal, covered: sumCovered, pct: Number(totalPct.toFixed(1)) }, min: MIN }, null, 2));
} else {
  console.log(`判据：${runList.join(", ")}`);
  console.log(`覆盖文件：${rows.length} 个（bundle/*.js）\n`);
  for (const r of rows) {
    const bar = "█".repeat(Math.round(r.pct / 5)).padEnd(20, "·");
    console.log(`  ${r.file.padEnd(22)} ${String(r.covered).padStart(6)}/${String(r.total).padEnd(6)} ${r.pct.toFixed(1).padStart(5)}%  ${bar}`);
  }
  console.log(`\n  合计 ${sumCovered}/${sumTotal} 行  ${totalPct.toFixed(1)}%`);
  if (MIN !== null) console.log(`  阈值 ${MIN}%  → ${totalPct >= MIN ? "通过" : "未达标"}`);
}

const failedSuites = results.filter((r) => !r.ok);
if (failedSuites.length) {
  console.error(`\nCOVERAGE-FAIL（判据本身失败：${failedSuites.map((r) => r.name).join(", ")}）`);
  process.exit(1);
}
if (MIN !== null && totalPct < MIN) {
  console.error(`\nCOVERAGE-FAIL（${totalPct.toFixed(1)}% < 阈值 ${MIN}%）`);
  process.exit(1);
}
if (!asJson) console.log("\nCOVERAGE-OK");
