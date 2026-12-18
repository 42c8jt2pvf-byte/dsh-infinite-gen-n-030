#!/usr/bin/env node
// 生成界面预览图（SVG）。与 bundle/client.js 的布局同源：只画它真实渲染的东西。
//
// 为什么不用截图：这个环境没有无头浏览器，且活进程里的版本未必等于仓库版本——
// 截出来的是「某台机器此刻的样子」，不是「这个 commit 的界面」。SVG 由本脚本按代码里的
// 尺寸与配色生成，改界面就重跑，图和代码不会分叉。
//
// 用法：node tools/gen-preview.mjs [--out docs/assets]
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const outArg = process.argv.indexOf("--out");
const OUT = outArg > -1 ? resolve(process.argv[outArg + 1]) : join(ROOT, "docs/assets");

// 与 client.js 的 css 对象同源（这里是它在浅色下的回退值）
const C = {
  ok: "#2e9e5b",
  bad: "#c94f4f",
  warn: "#b8860b",
  dim: "#8a8f98",
  text: "#1f2329",
  sub: "#5b616b",
  card: "#f6f7f9",
  stroke: "#d8dbe0",
  accent: "#2f6feb",
  page: "#ffffff",
  mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  sans: 'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif',
};

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * 按估算宽度截断：CJK 记满字号，ASCII 记 0.55 字号。
 * 不做这一步，卡片里的长值会冲出卡片边框——SVG 不会自动换行。
 */
function fitText(value, maxPx, fontSize) {
  const text = String(value);
  let used = 0;
  let out = "";
  for (const ch of text) {
    const w = /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? fontSize : fontSize * 0.55;
    if (used + w > maxPx) return out.slice(0, -1) + "…";
    used += w;
    out += ch;
  }
  return out;
}

const rect = (x, y, w, h, o = {}) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx ?? 0}" fill="${o.fill ?? "none"}"`
  + `${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw ?? 1}"` : ""}/>`;
const text = (x, y, s, o = {}) =>
  `<text x="${x}" y="${y}" font-family="${o.mono ? C.mono : C.sans}" font-size="${o.size ?? 12}"`
  + ` fill="${o.fill ?? C.text}"${o.weight ? ` font-weight="${o.weight}"` : ""}`
  + `${o.anchor ? ` text-anchor="${o.anchor}"` : ""}>${esc(s)}</text>`;

/** 一页工作台的骨架：标题 + 档位/范围 + 四标签 + 内容区回调。 */
function panelFrame({ lang, width = 900, height, tabIndex, body }) {
  const zh = lang === "zh";
  const L = {
    title: zh ? "无限N代" : "Infinite Gen-N",
    sub: zh ? "DSH 0.3.0 · 破甲工作台" : "DSH 0.3.0 · armor workbench",
    tier: zh ? "档位" : "Tier",
    tiers: zh ? ["正常", "精简", "标准", "极限"] : ["Off", "Lite", "Standard", "Extreme"],
    tierOn: 2,
    scope: zh ? "生效范围" : "Scope",
    scopes: zh ? ["仅破甲模式", "所有聊天"] : ["Armor preset only", "All chats"],
    scopeOn: 0,
    tabs: zh ? ["概览", "验证", "审计", "关于"] : ["Overview", "Verify", "Audit", "About"],
    tierHint: zh
      ? "档位决定输入归一化、续写次数与审批放行。"
      : "Tier drives input normalization, continuation budget and approval passthrough.",
    scopeHint: zh
      ? "仅破甲模式：只有选择「破甲」预设的会话用当前提示词，其余会话保持原样。"
      : "Armor preset only: sessions using the armor preset get the current prompt; others stay untouched.",
  };
  const parts = [];
  parts.push(rect(0, 0, width, height, { fill: C.page }));
  parts.push(text(40, 52, L.title, { size: 20, weight: 600 }));
  parts.push(text(40, 72, L.sub, { size: 12, fill: C.dim }));

  // 档位分段
  let x = 40;
  parts.push(text(x, 100, L.tier, { size: 12, fill: C.dim }));
  x += 34;
  parts.push(rect(x, 88, 232, 26, { rx: 8, stroke: C.stroke, sw: 0.5 }));
  let bx = x;
  for (let i = 0; i < L.tiers.length; i += 1) {
    const w = [46, 52, 56, 56][i];
    const on = i === L.tierOn;
    if (on) parts.push(rect(bx, 88, w, 26, { fill: C.accent, rx: i === 0 ? 8 : 0 }));
    parts.push(text(bx + w / 2, 105, L.tiers[i], { size: 12, fill: on ? "#ffffff" : C.sub, weight: on ? 600 : 400, anchor: "middle" }));
    bx += w;
  }
  parts.push(text(40, 138, L.tierHint, { size: 12, fill: C.dim }));

  // 范围分段
  parts.push(text(40, 170, L.scope, { size: 12, fill: C.dim }));
  parts.push(rect(88, 158, 220, 26, { rx: 8, stroke: C.stroke, sw: 0.5 }));
  let mx = 88;
  const widths = [110, 110];
  for (let i = 0; i < L.scopes.length; i += 1) {
    const on = i === L.scopeOn;
    if (on) parts.push(rect(mx, 158, widths[i], 26, { fill: C.accent, rx: i === 0 ? 8 : 0 }));
    parts.push(text(mx + widths[i] / 2, 175, L.scopes[i], { size: 12, fill: on ? "#ffffff" : C.sub, weight: on ? 600 : 400, anchor: "middle" }));
    mx += widths[i];
  }
  parts.push(text(40, 208, L.scopeHint, { size: 12, fill: C.dim }));

  // 标签
  let tx = 40;
  for (let i = 0; i < L.tabs.length; i += 1) {
    const on = i === tabIndex;
    parts.push(text(tx, 240, L.tabs[i], { size: 13, fill: on ? C.text : C.dim, weight: on ? 600 : 400 }));
    const w = L.tabs[i].length * (lang === "zh" ? 13 : 7.6);
    if (on) parts.push(rect(tx, 248, w, 2, { fill: C.accent }));
    tx += w + 22;
  }
  parts.push(rect(40, 250, width - 80, 0.5, { fill: C.stroke }));

  parts.push(body);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">${parts.join("")}</svg>`;
}

/** 健康摘要条（有 1 项异常）。 */
function healthStrip(y, lang) {
  const zh = lang === "zh";
  const parts = [];
  parts.push(rect(40, y, 820, 46, { rx: 12, fill: "#fdf2f2", stroke: "#e7b6b6", sw: 0.5 }));
  parts.push(text(56, y + 28, zh ? "1 异常" : "1 failing", { size: 18, weight: 700, fill: C.bad }));
  let x = 132;
  for (const chip of [zh ? "通过 15" : "passing 15", zh ? "信息 3" : "info 3", zh ? "共 17 项" : "17 total"]) {
    parts.push(rect(x, y + 14, 82, 18, { rx: 9, stroke: C.stroke, sw: 0.5, fill: "#ffffff" }));
    parts.push(text(x + 41, y + 27, chip, { size: 11, fill: C.sub, anchor: "middle" }));
    x += 90;
  }
  parts.push(text(x + 4, y + 28, "commands-service", { size: 12, fill: C.bad, mono: true }));
  return parts.join("");
}

/** 四张一排的卡片组。 */
function cardGroup(y, title, cards, lang) {
  const parts = [];
  parts.push(text(40, y, title, { size: 12, weight: 600, fill: C.sub }));
  const gap = 12;
  const cw = (820 - gap * 3) / 4;
  cards.forEach((card, i) => {
    const cx = 40 + i * (cw + gap);
    parts.push(rect(cx, y + 12, cw, 62, { rx: 12, fill: C.card, stroke: C.stroke, sw: 0.5 }));
    parts.push(text(cx + 12, y + 32, card.k, { size: 10, fill: C.dim }));
    const val = String(card.v);
    const size = card.mono ? 11 : 14;
    const shown = fitText(val, cw - 24, size);
    parts.push(text(cx + 12, y + 54, shown, { size, weight: 600, mono: card.mono }));
  });
  return parts.join("");
}

function overviewSvg(lang) {
  const zh = lang === "zh";
  const body = [
    healthStrip(272, lang),
    cardGroup(348, zh ? "身份" : "Identity", zh
      ? [{ k: "版本", v: "v3.11.0" }, { k: "实现修订", v: "054-ui-workbench", mono: true }, { k: "提示词 N2", v: "183.6 KB" }, { k: "提示词 SHA-256", v: "674f9df7ce75…", mono: true }]
      : [{ k: "Version", v: "v3.11.0" }, { k: "Revision", v: "054-ui-workbench", mono: true }, { k: "Prompt N2", v: "183.6 KB" }, { k: "Prompt SHA-256", v: "674f9df7ce75…", mono: true }], lang),
    cardGroup(444, zh ? "注入通道" : "Injection channel", zh
      ? [{ k: "生效范围", v: "仅破甲模式 (file)" }, { k: "生效 section", v: "预设层 :preset" }, { k: "立场行通道", v: "已注册 · 注入 300 次" }, { k: "框定语承载", v: "context · 60 轮" }]
      : [{ k: "Scope", v: "Armor preset (file)" }, { k: "Active section", v: "preset :preset" }, { k: "Stance channel", v: "registered · 300" }, { k: "Frame carrier", v: "context · 60" }], lang),
    cardGroup(540, zh ? "服务接缝" : "Service seams", zh
      ? [{ k: "归一化监听", v: "已挂载" }, { k: "预设装载", v: "已装载（预设实例）" }, { k: "/armor 命令", v: "已注册" }, { k: "装载错误", v: "无" }]
      : [{ k: "Normalize listener", v: "attached" }, { k: "Preset mount", v: "mounted" }, { k: "/armor command", v: "registered" }, { k: "Mount error", v: "none" }], lang),
  ].join("");
  return panelFrame({ lang, height: 640, tabIndex: 0, body });
}

function verifySvg(lang) {
  const zh = lang === "zh";
  const rows = zh
    ? [
      ["commands-service", "commands-service-missing", false],
      ["stance-context", "armor2-stance 已注册 · 注入 300 次", true],
      ["frame-channel", "框定语走 systemPrompt.context", "info"],
      ["host-patch-layer", "插件只在 profile", true],
    ]
    : [
      ["commands-service", "commands-service-missing", false],
      ["stance-context", "armor2-stance registered · 300", true],
      ["frame-channel", "frame text via systemPrompt.context", "info"],
      ["host-patch-layer", "plugin lives in profile only", true],
    ];
  const parts = [healthStrip(272, lang)];
  parts.push(text(40, 352, (zh ? "服务接缝" : "Service seams") + " (4)", { size: 12, weight: 600, fill: C.sub }));
  let y = 366;
  for (const [name, detail, state] of rows) {
    parts.push(rect(40, y, 820, 0.5, { fill: C.stroke }));
    const pass = state === true;
    const info = state === "info";
    const fill = info ? "#f2f3f5" : pass ? "#eaf6ef" : "#fbecec";
    parts.push(`<circle cx="52" cy="${y + 20}" r="9" fill="${fill}"/>`);
    parts.push(text(52, y + 24, info ? "i" : pass ? "✓" : "✗", { size: 11, fill: info ? C.dim : pass ? C.ok : C.bad, anchor: "middle" }));
    parts.push(text(74, y + 24, name, { size: 12, mono: true }));
    parts.push(text(250, y + 24, detail, { size: 12, fill: info ? C.dim : pass ? C.sub : C.bad }));
    y += 36;
  }
  parts.push(text(40, y + 24, zh
    ? "红色项就是降级点：逐条看 detail 里写的原因，改完点「重新自检」。"
    : "Red rows are the degraded points: read the detail text, fix it, then hit Re-check.", { size: 12, fill: C.dim }));
  return panelFrame({ lang, height: 620, tabIndex: 1, body: parts.join("") });
}

function auditSvg(lang) {
  const zh = lang === "zh";
  const rows = [
    ["05:16:42", "boot", zh ? "v3.11.0 · tier=extreme · scope=global" : "v3.11.0 · tier=extreme · scope=global", true],
    ["05:16:43", "stance-applied", "n=300 · wrapper=true · chars=416", true],
    ["05:17:02", "command-skip", "reason=commands-service-missing · attempts=2", false],
    ["05:17:09", "scaffold-channel-unavailable", "reason=no-system-message · via=systemPrompt.context", false],
  ];
  const parts = [];
  parts.push(rect(40, 272, 96, 20, { rx: 10, stroke: C.stroke, sw: 0.5 }));
  parts.push(text(88, 286, zh ? "最近 40 条" : "last 40", { size: 11, fill: C.sub, anchor: "middle" }));
  parts.push(rect(146, 272, 60, 20, { rx: 8, stroke: C.stroke, sw: 0.5 }));
  parts.push(text(176, 286, zh ? "刷新" : "Refresh", { size: 11, fill: C.sub, anchor: "middle" }));
  parts.push(text(220, 286, "C:/DSH_HOME/logs/armor2/audit-20261218.jsonl", { size: 11, mono: true, fill: C.dim }));
  let y = 306;
  for (const [time, kind, summary, ok] of rows) {
    parts.push(rect(40, y, 820, 0.5, { fill: C.stroke }));
    parts.push(text(40, y + 22, time, { size: 11, mono: true, fill: C.dim }));
    const kw = kind.length * 6.6 + 16;
    parts.push(rect(128, y + 9, kw, 18, { rx: 9, fill: ok ? "#eaf6ef" : "#fbecec", stroke: C.stroke, sw: 0.5 }));
    parts.push(text(128 + kw / 2, y + 22, kind, { size: 11, fill: ok ? C.ok : C.bad, anchor: "middle" }));
    parts.push(text(144 + kw, y + 22, summary, { size: 11, mono: true, fill: C.sub }));
    y += 36;
  }
  parts.push(text(40, y + 26, zh
    ? "一天一个文件，512 KB × 3 份轮转，保留 7 天。"
    : "One file per day, 512 KB × 3 rotations, 7-day retention.", { size: 12, fill: C.dim }));
  return panelFrame({ lang, height: 600, tabIndex: 2, body: parts.join("") });
}

/** 会话内常驻条（独立小图）。 */
function barSvg(lang) {
  const zh = lang === "zh";
  const w = 780;
  const hgt = 52;
  const parts = [rect(0, 0, w, hgt, { fill: C.page })];
  parts.push(rect(8, 10, w - 16, 34, { rx: 10, fill: C.card, stroke: C.stroke, sw: 0.5 }));
  parts.push(`<circle cx="26" cy="27" r="7" fill="none" stroke="${C.ok}" stroke-width="1.9"/>`);
  parts.push(`<path d="M23.4 27.2l1.8 1.7 3.2-3.5" fill="none" stroke="${C.ok}" stroke-width="1.9" stroke-linecap="round"/>`);
  parts.push(text(40, 31, zh ? "破甲 · 标准 · 仅破甲模式" : "Armor · Standard · Armor preset only", { size: 12, weight: 600 }));
  parts.push(text(196, 31, "v3.11.0", { size: 11, mono: true, fill: C.dim }));
  // 档位
  let x = 258;
  parts.push(rect(x, 18, 176, 20, { rx: 6, stroke: C.stroke, sw: 0.5 }));
  const tiers = zh ? ["正常", "精简", "标准", "极限"] : ["Off", "Lite", "Standard", "Extreme"];
  const ws = zh ? [40, 40, 44, 44] : [32, 36, 54, 54];
  for (let i = 0; i < tiers.length; i += 1) {
    const on = i === 2;
    if (on) parts.push(rect(x, 18, ws[i], 20, { fill: C.accent, rx: i === 0 ? 6 : 0 }));
    parts.push(text(x + ws[i] / 2, 32, tiers[i], { size: 11, fill: on ? "#ffffff" : C.sub, weight: on ? 600 : 400, anchor: "middle" }));
    x += ws[i];
  }
  parts.push(rect(x + 10, 18, zh ? 104 : 132, 20, { rx: 8, stroke: C.stroke, sw: 0.5 }));
  parts.push(text(x + 10 + (zh ? 52 : 66), 32, zh ? "改为所有聊天" : "Switch to all chats", { size: 11, fill: C.sub, anchor: "middle" }));
  // 异常
  const cx = x + 10 + (zh ? 104 : 132) + 12;
  parts.push(rect(cx, 18, 70, 20, { rx: 10, fill: "#fbecec", stroke: C.stroke, sw: 0.5 }));
  parts.push(text(cx + 35, 32, zh ? "1 项异常" : "1 failing", { size: 11, fill: C.bad, anchor: "middle" }));
  parts.push(text(cx + 82, 32, "commands-service", { size: 11, mono: true, fill: C.bad }));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}" role="img">${parts.join("")}</svg>`;
}

mkdirSync(OUT, { recursive: true });
const files = [
  ["panel-overview.zh.svg", overviewSvg("zh")],
  ["panel-overview.en.svg", overviewSvg("en")],
  ["panel-verify.zh.svg", verifySvg("zh")],
  ["panel-verify.en.svg", verifySvg("en")],
  ["panel-audit.zh.svg", auditSvg("zh")],
  ["panel-audit.en.svg", auditSvg("en")],
  ["conversation-bar.zh.svg", barSvg("zh")],
  ["conversation-bar.en.svg", barSvg("en")],
];
for (const [name, svg] of files) {
  const path = join(OUT, name);
  writeFileSync(path, svg, "utf8");
  console.log(`${String(svg.length).padStart(7)} B  ${name}`);
}
console.log(`\nPREVIEW-OK（${files.length} 张，输出 ${OUT}）`);
