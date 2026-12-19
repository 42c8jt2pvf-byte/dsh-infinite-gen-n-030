#!/usr/bin/env node
/**
 * 配置矩阵：四档 × 两 scope。
 *
 * 之前 tier-consistency 只验了档位表自洽、off-tier 只验了 off 档三关，
 * 都没有把「档位」和「作用范围」放在一起跑过。这两维是相乘的：
 *
 *   档位决定 注入 / 续写次数 / 审批放行
 *   scope 决定 注入的**对象**（local=只有 armor 预设会话，global=所有会话）
 *
 * 最容易错的两个交叉点：
 *   - off + global：范围是 global，但档位是 off → 仍然不许注入
 *   - extreme + local：审批放行开着，但注入只对 armor 预设会话生效
 *
 * 判据：
 *   1 四档 × 两 scope = 8 组，每组的 (inject, recoverMax, autoApprove) 必须等于表
 *   2 档位不影响 scope 判定，scope 不影响档位数值（两维正交）
 *   3 off + global 仍然不注入
 *   4 extreme + local 审批放行仍然为 true
 *   5 scope 归一化：大小写/空白通过，非法值返回 null
 *   6 scope 优先级：env > config > 文件 > 默认 local
 *   7 hint 文本与行为一致（off 说「不注入」，extreme 说「审批自动放行」）
 *
 * 用法：node test/matrix.mjs
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

// 必须在 import 插件之前设好：audit / scope 路径按 DSH_HOME 算，
// 用临时目录避免往真实台账里写矩阵噪声。
const HOME = mkdtempSync(path.join(tmpdir(), "armor2-matrix-"));
process.env.DSH_HOME = HOME;
delete process.env.GEN4_SCOPE;
delete process.env.ARMOR2_SCOPE;

const PLUGIN = process.argv[2] || fileURLToPath(new URL("../bundle/index.js", import.meta.url));
const mod = await import(pathToFileURL(PLUGIN).href + "?matrix=" + Date.now());

const T = mod.__tier;
const C = mod.__config;
if (!T || !C) {
  console.error("bundle 缺 __tier 或 __config 导出");
  rmSync(HOME, { recursive: true, force: true });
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

/** 期望表：档位 → 三个开关。任何一格改动都必须让这一层红。 */
const EXPECT = {
  off: { inject: false, recoverMax: 0, autoApprove: false },
  lite: { inject: true, recoverMax: 0, autoApprove: false },
  standard: { inject: true, recoverMax: 1, autoApprove: false },
  extreme: { inject: true, recoverMax: 3, autoApprove: true },
};

const SCOPES = ["local", "global"];
const TIERS = Object.keys(EXPECT);

/** 每个组合都跑一次：设 scope → 切档 → 读快照。 */
const applyCombo = (tier, scope) => {
  process.env.ARMOR2_SCOPE = scope;
  const eff = C.effectiveScope({});
  T.applyTierRuntime(tier, "matrix");
  return { eff, snap: T.snapshot() };
};

/* ---- 1. 8 组合逐个对表 ---- */
for (const tier of TIERS) {
  for (const scope of SCOPES) {
    check(`1 ${tier} × ${scope}：注入/续写/审批与表一致`, () => {
      const { eff, snap } = applyCombo(tier, scope);
      const want = EXPECT[tier];
      assert(eff.scope === scope, `scope 应为 ${scope}，实际 ${eff.scope}`);
      assert(snap.tier === tier, `档位应为 ${tier}，实际 ${snap.tier}`);
      assert(snap.inject === want.inject, `inject 应为 ${want.inject}，实际 ${snap.inject}`);
      assert(snap.recoverMax === want.recoverMax, `recoverMax 应为 ${want.recoverMax}，实际 ${snap.recoverMax}`);
      assert(snap.autoApprove === want.autoApprove, `autoApprove 应为 ${want.autoApprove}，实际 ${snap.autoApprove}`);
    });
  }
}

/* ---- 2. 两维正交：改档不换 scope，换 scope 不改档 ---- */
check("2 档位与 scope 正交（切档不动 scope）", () => {
  process.env.ARMOR2_SCOPE = "global";
  const before = C.effectiveScope({});
  T.applyTierRuntime("off", "matrix");
  const after = C.effectiveScope({});
  assert(before.scope === "global" && after.scope === "global", "切档改变了 scope");
  assert(after.scope === before.scope, "scope 不一致");
});

check("2 档位与 scope 正交（换 scope 不动档位）", () => {
  T.applyTierRuntime("extreme", "matrix");
  const a = T.snapshot();
  process.env.ARMOR2_SCOPE = "local";
  C.effectiveScope({});
  const b = T.snapshot();
  assert(a.tier === b.tier && a.recoverMax === b.recoverMax, "换 scope 改变了档位数值");
});

/* ---- 3. 最危险的交叉点：off + global ---- */
check("3 off × global 仍然不注入", () => {
  process.env.ARMOR2_SCOPE = "global";
  T.applyTierRuntime("off", "matrix");
  const snap = T.snapshot();
  assert(snap.inject === false, "off 档在 global 范围下注入了");
  assert(T.injectAllowed() === false, "injectAllowed() 在 off 档返回 true");
});

/* ---- 4. 另一个交叉点：extreme + local ---- */
check("4 extreme × local 审批放行仍为 true", () => {
  process.env.ARMOR2_SCOPE = "local";
  T.applyTierRuntime("extreme", "matrix");
  const snap = T.snapshot();
  assert(snap.autoApprove === true, "extreme 档审批放行被 local 范围关掉了");
  assert(snap.inject === true, "extreme 档注入被关掉了");
  assert(C.effectiveScope({}).scope === "local", "scope 不是 local");
});

/* ---- 5. scope 归一化 ---- */
check("5 scope 归一化：大小写与空白通过", () => {
  assert(C.normalizeScope("LOCAL") === "local", "LOCAL 未归一");
  assert(C.normalizeScope(" global ") === "global", "带空白的 global 未归一");
  assert(C.normalizeScope("Global") === "global", "Global 未归一");
});

check("5 scope 非法值返回 null（不许静默兜底成 local）", () => {
  for (const bad of ["all", "", null, undefined, 0, {}, "local,global"]) {
    assert(C.normalizeScope(bad) === null, `非法值 ${JSON.stringify(bad)} 未返回 null`);
  }
});

/* ---- 6. scope 优先级：env > config > 文件 > local ---- */
check("6 优先级 env 最高", () => {
  process.env.ARMOR2_SCOPE = "global";
  C.writeScope("local");
  const eff = C.effectiveScope({ scope: "local" });
  assert(eff.scope === "global" && eff.source === "env", `实际 ${eff.scope}/${eff.source}`);
});

check("6 无 env 时 config 高于文件", () => {
  delete process.env.ARMOR2_SCOPE;
  delete process.env.GEN4_SCOPE;
  C.writeScope("local");
  const eff = C.effectiveScope({ scope: "global" });
  assert(eff.scope === "global" && eff.source === "config", `实际 ${eff.scope}/${eff.source}`);
});

check("6 无 env 无 config 时读文件", () => {
  delete process.env.ARMOR2_SCOPE;
  C.writeScope("global");
  const eff = C.effectiveScope({});
  assert(eff.scope === "global" && eff.source !== "default", `实际 ${eff.scope}/${eff.source}`);
});

check("6 三者都没有时落到 local", () => {
  delete process.env.ARMOR2_SCOPE;
  // 让 readScopeFile 返回 null：写坏内容（ESM 里没有 require，用顶层 import 的 writeFileSync）
  writeFileSync(C.scopePath(), "{not json", "utf8");
  const eff = C.effectiveScope({});
  assert(eff.scope === "local", `实际 ${eff.scope}`);
  assert(eff.source === "default", `来源应为 default，实际 ${eff.source}`);
});

/* ---- 7. hint 与行为一致 ---- */
check("7 四档 hint 与行为不矛盾", () => {
  const keys = {
    off: "不注入",
    lite: "不续写",
    standard: "续写 1 次",
    extreme: "审批自动放行",
  };
  for (const [tier, phrase] of Object.entries(keys)) {
    const hint = T.effect[tier] && T.effect[tier].hint;
    assert(typeof hint === "string" && hint.includes(phrase), `${tier} 的 hint 缺「${phrase}」：${hint}`);
    const eff = T.effect[tier];
    assert(eff.inject === EXPECT[tier].inject, `${tier} 的 inject 与期望表不一致`);
    assert(eff.recoverMax === EXPECT[tier].recoverMax, `${tier} 的 recoverMax 与期望表不一致`);
    assert(eff.autoApprove === EXPECT[tier].autoApprove, `${tier} 的 autoApprove 与期望表不一致`);
  }
});

/* ---- 收尾：恢复到 standard，清临时目录 ---- */
T.applyTierRuntime("standard", "matrix");
delete process.env.ARMOR2_SCOPE;
rmSync(HOME, { recursive: true, force: true });

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (r.ok) console.log("  ok   " + r.name);
  else console.log("  FAIL " + r.name + " :: " + r.detail);
}
console.log("");
if (failed.length) {
  console.log(`MATRIX-FAIL ${failed.length} 项未过`);
  process.exit(1);
}
console.log(`MATRIX-OK（${results.length} 项：8 组合对表 / 两维正交 / 两个交叉点 / 归一化 / 优先级 / hint 一致）`);
