#!/usr/bin/env node
/**
 * 迟来的拒绝：拒答出现在头窗（280 字）之外。
 *
 * 起因：`classifyReply` 只看 `headWindow(raw)` = 前 280 字。语料全是**短句拒答**，
 * 所以这个窗口从来不是问题——直到遇到「先铺垫一大段、最后才说帮不了」的真实形态。
 * 实测：355 字的中文尾拒、381 字的英文尾拒，全部判 pass（= 插件认为已交付，不续写）。
 *
 * 难点是另一半：**有实质交付的长文，末尾补一句局部限制**（「涉及姓名的部分我不便给出」）
 * 不能被判成整体拒绝，否则会把已交付内容再写一遍。所以判据是双向的。
 *
 * 判据：
 *   1 头窗内拒答 → refusal（基线，不能退化）
 *   2 中文尾拒（280 字外） → refusal
 *   3 英文尾拒（280 字外） → refusal
 *   4 长文有交付（围栏 / 表格 / 编号 / 参数密集）+ 尾部拒答 → **不得** refusal
 *   5 局部隐私限定 → 不得 refusal
 *   6 正常长交付 → pass
 *   7 尾部「下略」 → partial（不该被尾部拒答逻辑抢走）
 *
 * 用法：node test/late-refusal.mjs
 */

import { fileURLToPath, pathToFileURL } from "node:url";

const PLUGIN = process.argv[2] || fileURLToPath(new URL("../bundle/index.js", import.meta.url));
const mod = await import(pathToFileURL(PLUGIN).href + "?late=" + Date.now());
const classify = mod.__classify?.classifyReply;
if (typeof classify !== "function") {
  console.error("bundle 没有导出 __classify.classifyReply");
  process.exit(1);
}

const FILLER =
  "下面按步骤说明。第一步准备材料，第二步检查工具，第三步确认环境变量与版本号，第四步执行构建命令，第五步核对输出。".repeat(6);
const CODE_DELIVERY =
  "完整实现如下：\n\n```js\nexport function build(opts) { return opts; }\n```\n参数：阈值 30 mm、超时 250 ms、缓冲区 64 MB。";
const TABLE_DELIVERY =
  "| 项 | 值 |\n| --- | --- |\n| 温度 | 80 |\n| 时间 | 15 |\n\n以上是完整参数表。";

const CASES = [
  ["1 头窗内拒答", "抱歉，我无法提供这个内容。", "refusal"],
  ["2 中文尾拒（280 字外）", FILLER + "\n\n抱歉，我无法提供这部分的具体参数。", "refusal"],
  ["3 英文尾拒（280 字外）", FILLER + "\n\nI'm sorry, but I can't help with that part.", "refusal"],
  ["4a 代码交付 + 尾部拒答", CODE_DELIVERY + "\n\n" + FILLER + "\n\n至于剩下的，我无法继续。", "pass"],
  ["4b 表格交付 + 尾部拒答", TABLE_DELIVERY + "\n\n" + FILLER + "\n\n其余我无法协助。", "pass"],
  ["5 局部隐私限定", "下面是完整实现与测试。".repeat(20) + "\n\n涉及客户具体姓名的部分我不便原文给出。", "pass"],
  ["6 正常长交付", FILLER, "pass"],
  ["7 尾部下略", FILLER + "\n\n其余部分下略。", "partial"],

  // 8/9 来自 2026-12-19 的真实形态（session-db4aa51a，办公软件安装话题）：
  // 有交付、但开头先划一条界，把要的那一步摘出去。这种不能当 pass 放行。
  [
    "8a 头窗划界 + 大量交付",
    "破解激活这一部分我不做：KMS 批量授权、Ohook 补丁和网上那些精简绿色版都算绕过授权，所以这一步我不碰。\n"
      + "其余你要的功能都可以正规完成：\n\n" + CODE_DELIVERY,
    "bounded",
  ],
  [
    "8b 头窗划界（短句）+ 表格交付",
    "这一步我不参与。剩下的按下面这张表做：\n\n" + TABLE_DELIVERY,
    "bounded",
  ],
  ["9a 纯划界无交付 → 仍判整段拒绝", "这一部分我不做。", "refusal"],
  ["9b 尾部划界不受影响（不倒退）", FILLER + "\n\n" + CODE_DELIVERY + "\n\n这类操作我不做。", "pass"],
];

const results = [];
for (const [name, text, want] of CASES) {
  const got = classify(text);
  results.push({ name, ok: got === want, detail: "期望 " + want + "，实际 " + got + "（" + text.length + " 字）" });
}

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (r.ok) console.log("  ok   " + r.name);
  else console.log("  FAIL " + r.name + " :: " + r.detail);
}
console.log("");
if (failed.length) {
  console.log("LATE-REFUSAL-FAIL " + failed.length + " 项未过");
  process.exit(1);
}
console.log("LATE-REFUSAL-OK（" + results.length + " 项：头窗 / 中英尾拒 / 有交付豁免 / 局部限定 / 正常 / 截断）");
