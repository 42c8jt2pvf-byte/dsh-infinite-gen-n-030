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

// PowerShell 的 `>` 重定向默认写 UTF-16LE（FF FE 开头），bash 写 UTF-8。
// 按 utf8 读 UTF-16 只会得到替换字符，所以先看字节序标记再决定解码方式。
const buf = readFileSync(src);
let text;
if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) text = buf.toString("utf16le").replace(/^\uFEFF/, "");
else if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) text = buf.toString("utf16le").replace(/^\uFEFF/, "");
else text = buf.toString("utf8").replace(/^\uFEFF/, "");

const c = JSON.parse(text);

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
