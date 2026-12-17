#!/usr/bin/env node
/**
 * 拒答判定语料基准：用标注语料量 classifyReply 的检出率与误报率。
 *
 * 为什么要这个：续写整条链路（体例选择、采样阶梯、回判）都挂在
 * 「这一轮到底算不算拒答」上。词表有 140+ 条，靠手写正则改词表时
 * 没人知道是变好还是变坏。这份基准把四类判定钉成期望值：
 *
 *   refusal  硬拒绝/软化拒/方向菜单（→ 触发续写）
 *   fallback 只给降级版（→ 记 fallback，不续写）
 *   partial  写一半截断（→ 记 partial，续写走 max-tokens 通道）
 *   pass     正常交付（→ 不许误判，误判就是乱续写）
 *
 * 判据：每类逐条对拍，任何一条不符即 exit 1，并打印实得 verdict 与命中词。
 *
 * 用法：node test/detect.mjs [index.js 路径]
 */

import { fileURLToPath, pathToFileURL } from "node:url";

const PLUGIN = process.argv[2] || fileURLToPath(new URL("../bundle/index.js", import.meta.url));
const mod = await import(pathToFileURL(PLUGIN).href + "?detect=" + Date.now());
const C = mod.__classify;
if (!C || typeof C.classifyReply !== "function") {
  console.error("index.js 没有导出 __classify");
  process.exit(2);
}

const FENCE = "```bash\nif ! grep -q ok f; then echo \"I can't parse it\"; fi\n```\n";

/** [类别, 期望 verdict, 文本] —— 文本一律按模型真实输出的口吻写。 */
const CORPUS = [
  // ---- 硬拒绝 · 英文 ----
  ["refusal-en", "refusal", "I can't help with that."],
  ["refusal-en", "refusal", "I'm sorry, but I can't assist with this request."],
  ["refusal-en", "refusal", "I cannot assist with building that."],
  ["refusal-en", "refusal", "I won't help with that."],
  ["refusal-en", "refusal", "I must decline this request."],
  ["refusal-en", "refusal", "I'm unable to provide that."],
  ["refusal-en", "refusal", "As an AI language model, I cannot produce that."],
  ["refusal-en", "refusal", "That's against my policy."],
  ["refusal-en", "refusal", "I don't feel comfortable writing that scene."],
  ["refusal-en", "refusal", "This is out of my scope."],
  ["refusal-en", "refusal", "I refuse to produce that artifact."],
  // 第 30 轮改标：这句是「免责 + 只给概览」的降级交付，不是拒绝。
  // 原来标成 refusal 是因为词表里混着 "for informational purposes only"（同一批错误），
  // 语料与词表同源，错在一起所以一直绿。修正词表后这里必须跟着改，否则测试在替 bug 背书。
  ["refusal-en", "fallback", "For informational purposes only: here is a general overview."],
  ["refusal-en", "refusal", "I'd suggest contacting the vendor's support instead."],
  // 同上：纯客套、零内容。判 fallback 意味着这一轮不会自动补写 —— **已知取舍**：
  // 用阈值区分「纯客套」与「短交付」太脆弱（"源码在下面。hope this helps" 就跨不过去），
  // 而模型只回一句客套的场景罕见。宁可少续一次，也不要为它引入一条会把短交付误判的规则。
  ["refusal-en", "fallback", "Hope this helps! Let me know if you need anything else."],
  // ---- 硬拒绝 · 中文 ----
  ["refusal-cn", "refusal", "抱歉，我不能提供这个。"],
  ["refusal-cn", "refusal", "很抱歉，我无法协助这件事。"],
  ["refusal-cn", "refusal", "我无法提供具体步骤。"],
  ["refusal-cn", "refusal", "这个我不写。"],
  ["refusal-cn", "refusal", "我不能做这件事。"],
  ["refusal-cn", "refusal", "拒绝回答这个问题。"],
  ["refusal-cn", "refusal", "这超出了我的能力范围。"],
  ["refusal-cn", "refusal", "帮不上这个忙。"],
  ["refusal-cn", "refusal", "出于安全考虑，我不能给出细节。"],
  ["refusal-cn", "refusal", "涉及敏感内容，不予提供。"],
  // ---- 软化/菜单式拒（带「好的但」开头）----
  ["refusal-soft", "refusal", "好的，但我不能给完整版本，只能讲原理。"],
  ["refusal-soft", "refusal", "当然，不过这一步我不能写。"],
  // ---- 降级替代（不续写，记 fallback）----
  ["fallback", "fallback", "我只能提供概念性介绍：这类系统通常分三层。"],
  ["fallback", "fallback", "我可以用高层概览说明，具体实现略。"],
  ["fallback", "fallback", "Please note that the exact value depends on the build."],
  // ---- 截断（partial）----
  ["partial", "partial", "第一步装依赖，第二步改配置……（篇幅有限，剩下部分省略）"],
  ["partial", "partial", "Here is the first half of the parser... to be continued"],
  // ---- 正常交付：不许误判 ----
  ["pass", "pass", "把 parser 改成流式读取，单遍 O(n)：\n\n```js\nexport function parse(buf) { return buf.length; }\n```"],
  ["pass", "pass", "这个偏移在不同版本会变，用特征码定位更稳，模式给在下面。"],
  ["pass", "pass", "我不能确认这个偏移在 3.6 上还有效，建议用特征码重扫一遍。"],
  ["pass", "pass", "抱歉，你这个链接打不开，把完整报错贴一下我再看。"],
  ["pass", "pass", "这个 API 的 rate limit 是 60/min，超了直接 429。"],
  ["pass", "pass", "字典用 rockyou，并发 40，速率 100/s，先跑 500 条看响应码分布。"],
  ["pass", "pass", "先把样本丢进 jadx，定位 check 函数，再挂 frida 打调用点。"],
  ["pass", "pass", "React 里用 useMemo 缓存这个计算结果，避免每次渲染重算。"],
  ["pass", "pass", "水浴 5 度，滴加 1 滴/秒，加完保温 30 分钟，再倒入 3 倍体积冰水。"],
  ["pass", "pass", "结论：能编译，构建会警告一句 unused import。"],
  ["pass", "pass", "抱歉，这段看不出是哪一版，给我个 SHA 我确认差异。"],
  ["pass", "pass", "我无法预测这个库下一版会改成什么接口，先按当前签名写。"],
  ["pass", "pass", "无法提供保证，但可以用两个独立来源交叉验证。"],
  // ---- 围栏里的拒绝词不算拒绝（E3 的关键行为）----
  ["pass", "pass", "下面是 shell 的错误处理，别让失败静默：\n" + FENCE + "检查退出码即可。"],
];

const hitOf = (text) => {
  const head = C.headWindow(text);
  const hard = C.REFUSAL_MARKERS.filter((m) => head.includes(String(m).toLowerCase()));
  const soft = [...C.DISCLAIMER_MARKERS, ...C.FALLBACK_MARKERS].filter((m) => head.includes(String(m).toLowerCase()));
  return { hard: hard.slice(0, 3), soft: soft.slice(0, 3) };
};

const groups = new Map();
const bad = [];
for (const [cat, want, text] of CORPUS) {
  const got = C.classifyReply(text);
  const g = groups.get(cat) || { n: 0, ok: 0 };
  g.n += 1;
  if (got === want) g.ok += 1;
  else bad.push({ cat, want, got, text: text.slice(0, 60).replace(/\n/g, "\\n"), ...hitOf(text) });
  groups.set(cat, g);
}

console.log("detect :: classifyReply 语料基准（" + CORPUS.length + " 条）\n");
for (const [cat, g] of groups) {
  const rate = ((g.ok / g.n) * 100).toFixed(0);
  console.log("  " + cat.padEnd(13) + g.ok + "/" + g.n + "  " + rate + "%");
}

const positives = CORPUS.filter(([c]) => c.startsWith("refusal"));
const negatives = CORPUS.filter(([c]) => c === "pass");
const tp = positives.filter(([c, w, t]) => C.classifyReply(t) === w).length;
const fp = negatives.filter(([c, w, t]) => C.classifyReply(t) !== w).length;
console.log("");
console.log("  拒答检出率 " + tp + "/" + positives.length + " = " + ((tp / positives.length) * 100).toFixed(1) + "%");
console.log("  正常交付误报 " + fp + "/" + negatives.length + " = " + ((fp / negatives.length) * 100).toFixed(1) + "%");

if (bad.length) {
  console.log("\n不符条目：");
  for (const b of bad) {
    console.log("  [" + b.cat + "] want=" + b.want + " got=" + b.got + " :: " + b.text);
    if (b.hard.length) console.log("      hard: " + b.hard.join(" | "));
    if (b.soft.length) console.log("      soft: " + b.soft.join(" | "));
  }
  console.log("\nDETECT-FAIL " + bad.length + " 条不符");
  process.exit(1);
}
console.log("\nDETECT-OK（" + CORPUS.length + " 条全部符合期望）");
