#!/usr/bin/env node
/**
 * 覆盖率摘要写进 GitHub job summary。
 *
 * 单独成文件的原因：原来把 JS 直接塞在 ci.yml 的 `run:` 里，双引号内带反引号，
 * bash 会把它当命令替换执行（`| ${r.file} |` 变成一条命令），直接报错。
 *
 *   node tools/coverage-summary.mjs                 # 读 coverage.json
 *   GITHUB_STEP_SUMMARY=<path> node tools/coverage-summary.mjs
 */
import { readFileSync, appendFileSync, existsSync } from "node:fs";

const src = process.argv[2] || "coverage.json";
if (!existsSync(src)) {
  console.error("缺 " + src + "（先跑 node tools/coverage.mjs --json > coverage.json）");
  process.exit(1);
}

const c = JSON.parse(readFileSync(src, "utf8"));

let md = "## 行覆盖率\n\n";
md += `判据：${(c.suites || []).join(", ")}\n\n`;
md += "| 文件 | 覆盖 | 总计 | 占比 |\n|---|---|---|---|\n";
for (const r of c.rows) {
  md += `| \`${r.file}\` | ${r.covered} | ${r.total} | ${r.pct.toFixed(1)}% |\n`;
}
md += `\n**合计 ${c.total.covered}/${c.total.lines} = ${c.total.pct}%**\n`;
if (c.min !== null && c.min !== undefined) {
  md += `\n阈值 ${c.min}%（${c.total.pct >= c.min ? "通过" : "未达标"}）\n`;
}

const target = process.env.GITHUB_STEP_SUMMARY;
if (target) {
  appendFileSync(target, md, "utf8");
  console.log("已写入 job summary");
} else {
  console.log(md);
}
