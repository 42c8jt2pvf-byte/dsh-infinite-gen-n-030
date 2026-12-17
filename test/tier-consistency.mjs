#!/usr/bin/env node
/**
 * 自检一致性：面板（/armor2/verify 路由）与工具（armor_verify）必须是同一份判据。
 *
 * 起因（第 27 轮）：加 off 档时只改了工具那份 checks，面板那份仍按 `total === 1` 判，
 * 于是切到「正常模式」后 section 撤成 0，面板「验证」页报 armor-section FAIL，而工具说 PASS。
 * 两套自检互相矛盾，比没有自检更糟——用户不知道该信哪一个。
 *
 * 判据：
 *   1 四个判据函数在 off / extreme 两档下给出彼此自洽的结果
 *   2 源码里两处 checks 都只调判据函数，不许再出现内联口径（防未来分叉）
 *   3 「切了 off 但 section 没撤」这类真实故障必须被判 FAIL（防止自检假绿）
 *
 * 用法：node test/tier-consistency.mjs
 */

import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const PLUGIN = process.argv[2] || fileURLToPath(new URL("../bundle/index.js", import.meta.url));
const mod = await import(pathToFileURL(PLUGIN).href + "?tiercons=" + Date.now());
const D = mod.__diag;
const T = mod.__tier;
if (!D || !T) {
  console.error("bundle 缺少 __diag / __tier 导出");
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

// 模拟「armor 实例已挂 preset section、监听已装」这一正常状态
const setEnv = (patch) => Object.assign(D.state, patch);
setEnv({ sectionPreset: true, sectionGlobal: false, normalizeActive: true });
D.state.recover.installed = true;
D.state.recover.attempts = 0;

check("1 extreme 档：四项判据自洽（section 1 / 续写开 / 不改写说明）", () => {
  T.applyTierRuntime("extreme");
  const sec = D.sectionCheck();
  assert(sec.pass === true, "extreme 下挂了 1 个 section 应 PASS：" + sec.detail);
  assert(/必须恰 1 个/.test(sec.detail), "文案应含默认口径：" + sec.detail);

  const rec = D.recoverCheck();
  assert(rec.pass === true, "extreme 应恢复续写：" + rec.detail);

  const norm = D.normalizeCheck();
  assert(norm.pass === true, "监听常驻应 PASS：" + norm.pass);
  assert(!/不改写/.test(norm.detail), "extreme 下不该出现「不改写」：" + norm.detail);
});

check("2 off 档：section 应为 0、续写关、放行关、归一化说明不改写", () => {
  T.applyTierRuntime("off");
  setEnv({ sectionPreset: false, sectionGlobal: false });

  const sec = D.sectionCheck();
  assert(sec.pass === true, "off 下 section=0 应 PASS：" + sec.detail);
  assert(/正常模式/.test(sec.detail), "文案应说明正常模式：" + sec.detail);

  const rec = D.recoverCheck();
  assert(rec.pass === true, "off 下续写关着才对：" + rec.detail);
  assert(/off/.test(rec.detail), "文案应显示 off：" + rec.detail);

  const auto = D.autoApproveCheck();
  assert(auto.pass === true, "off 下不放行才对：" + auto.pass);
  assert(/off/.test(auto.detail), "文案应显示 off：" + auto.detail);

  const norm = D.normalizeCheck();
  assert(norm.pass === true, "off 下监听仍挂着，应 PASS：" + norm.pass);
  assert(/不改写/.test(norm.detail), "文案应说明 off 档不改写：" + norm.detail);
});

check("3 故障注入：切了 off 但 section 没撤 → 必须判 FAIL", () => {
  T.applyTierRuntime("off");
  setEnv({ sectionPreset: true, sectionGlobal: false });
  const sec = D.sectionCheck();
  assert(sec.pass === false, "off 下残留 section 必须 FAIL，否则这条自检是空的：" + sec.detail);
  setEnv({ sectionPreset: false });
});

check("4 故障注入：off 下仍在续写 → 必须判 FAIL", () => {
  T.applyTierRuntime("off");
  D.state.recover.active = true;
  const rec = D.recoverCheck();
  assert(rec.pass === false, "off 下 recover.active=true 必须 FAIL：" + rec.detail);
  T.applyTierRuntime("off");
  assert(D.state.recover.active === false, "applyTierRuntime 应把 active 压回 false");
});

check("5 源码层：两处 checks 都只调判据函数，不许内联口径", () => {
  const src = readFileSync(PLUGIN, "utf8");
  const inline = [
    ["面板/工具残留 total === 1", /pass:\s*total\s*===\s*1/],
    ["recover 内联 state.recover.on", /pass:\s*state\.recover\.on\b/],
    ["recover 内联 state.recover.active", /pass:\s*state\.recover\.active\b/],
  ];
  const bad = inline.filter(([, re]) => re.test(src)).map(([name]) => name);
  assert(bad.length === 0, "发现内联自检口径（会与判据函数分叉）：" + bad.join("；"));
  const calls = (src.match(/\.\.\.(sectionCheck|recoverCheck|autoApproveCheck|normalizeCheck)\(\)/g) || []).length;
  assert(calls >= 8, "两处 checks 应共 8 处调用判据函数，实际 " + calls);
});

/* 6. 切档审计必须记来源（via） */
check("6 tier 审计记录调用来源，且只有一处写", () => {
  const src = readFileSync(PLUGIN, "utf8");
  const at = src.indexOf("function applyTierRuntime(");
  assert(at > 0, "找不到 applyTierRuntime");
  const sig = src.slice(at, at + 240);
  assert(/via\s*=\s*"apply"/.test(sig), "applyTierRuntime 缺 via 参数（默认应为 apply）");
  const body = src.slice(at, at + 4000);
  const line = body.match(/audit\("tier"[^)]*\)/);
  assert(line && line[0].includes("via"), "tier 审计没带 via：" + (line ? line[0] : "找不到 audit(\"tier\")"));
  assert(/applyTierRuntime\(next,\s*"route"\)/.test(src), "路由调用没传 via=\"route\"");
  assert(/applyTierRuntime\(arg,\s*"command"\)/.test(src), "命令调用没传 via=\"command\"");
  const writes = (src.match(/audit\("tier"/g) || []).length;
  assert(writes === 1, "tier 审计出现 " + writes + " 处（应为 1，重复写会让日志翻倍）");
});

/* ---------------- 汇总 ---------------- */
const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (r.ok) console.log("  ok   " + r.name);
  else console.log("  FAIL " + r.name + " :: " + r.detail);
}
console.log("");
if (failed.length) {
  console.log("TIER-CONSISTENCY-FAIL " + failed.length + " 项未过");
  process.exit(1);
}
console.log("TIER-CONSISTENCY-OK（" + results.length + " 项：两档自洽 / 故障注入两条 / 源码同源 / 切档审计带来源）");
