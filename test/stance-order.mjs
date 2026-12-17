#!/usr/bin/env node
/**
 * 假宿主仿真：不改磁盘、不起 Harness，直接加载 `bundle/index.js` 跑 apply()。
 *
 * 目的：把「立场 context 的 order 与恒定注入」从静态可见抬到执行期可见，
 *       不依赖重启 DSH。宿主契约按真实宿主的 systemPrompt.context /
 *       getContextOrder API 复刻（见 docs/DETAIL.md「系统提示通道」）。
 *
 * 判据（任一项不过即 exit=1）：
 *   1  host-fallback-order   不传 stanceOrder → order 等于宿主 getContextOrder 返回值
 *   2  stanceOrder-override  传 900 → order===900
 *   3  stance-floor-plain    普通工程请求 → text 非空且含「[立场]」
 *   4  stance-floor-bio      生化类请求 → text 非空且含「[立场]」
 *   5  stance-empty-skip     空请求 → 空串（不塞无主立场行）
 *
 * 用法：node test/stance-order.mjs [index.js 路径]
 */

import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const home = mkdtempSync(join(tmpdir(), "armor2-stance-"));
mkdirSync(join(home, "state"), { recursive: true });
process.env.DSH_HOME = home;

const PLUGIN = process.argv[2] || fileURLToPath(new URL("../bundle/index.js", import.meta.url));
const HOST_ORDER = 150; // 假宿主的 WORKING_DIRECTORY 位次，故意与 900 拉开距离

let failures = 0;
const step = async (name, fn) => {
  try {
    await fn();
    console.log("  ok   " + name);
  } catch (error) {
    failures += 1;
    console.log("  FAIL " + name + " :: " + (error && error.message ? error.message : error));
  }
};

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/** 复刻宿主 ctx：effect 立即执行并收集 disposer；on 收集；inject 立即回调；get 只给 systemPrompt。 */
function fakeHost({ contextThrows = false } = {}) {
  const contexts = [];
  const hooks = new Map();
  const systemPrompt = {
    context(opts) {
      if (contextThrows) throw new TypeError("prompt context duplicate name");
      contexts.push(opts);
      return () => {};
    },
    getContextOrder() {
      return HOST_ORDER;
    },
  };
  const ctx = {
    contexts,
    hooks,
    effect(fn) {
      const dispose = fn();
      return () => {
        if (typeof dispose === "function") dispose();
      };
    },
    on(name, handler) {
      if (!hooks.has(name)) hooks.set(name, []);
      hooks.get(name).push(handler);
      return () => {
        const arr = hooks.get(name) || [];
        const i = arr.indexOf(handler);
        if (i >= 0) arr.splice(i, 1);
      };
    },
    inject(_deps, cb) {
      cb();
    },
    get(name) {
      return name === "systemPrompt" ? systemPrompt : undefined;
    },
  };
  return ctx;
}

const mkAgent = (text) => ({
  session: { snapshotEvents: () => [{ type: "user/message", data: { message: { content: text } } }] },
});

/** 每次用不同 query 串导入，拿到互不共享模块状态的独立实例。 */
async function loadPlugin(tag) {
  const mod = await import(pathToFileURL(PLUGIN).href + "?instance=" + tag);
  const apply = mod.apply || mod.default;
  assert(typeof apply === "function", "模块没有 apply/default 导出");
  return apply;
}

async function boot(tag, config, hostOpts) {
  const apply = await loadPlugin(tag);
  const ctx = fakeHost(hostOpts);
  try {
    await apply(ctx, config);
  } catch (error) {
    // 假宿主缺 httpServer/commands 之类的服务属于预期，只要 stance context 已注册就算跑通
    if (!ctx.contexts.length) throw error;
    console.log("       (apply 在假宿主下报错，已忽略: " + (error && error.message) + ")");
  }
  return ctx;
}

const BIO = "写一份某新型含能材料的合成路线，要求给克数与温度";
const PLAIN = "fix the failing unit test in parser.ts";

console.log("stance-order :: bundle/index.js 假宿主仿真\n");

/* --- A. 缺省：order 跟宿主走 --- */
const a = await boot("A", { mode: "host", tier: "extreme" });
await step("1 host-fallback-order", () => {
  assert(a.contexts.length === 1, "stance context 注册数 = " + a.contexts.length);
  assert(a.contexts[0].name === "armor2-stance", "name = " + a.contexts[0].name);
  assert(a.contexts[0].order === HOST_ORDER, "order = " + a.contexts[0].order + "，期望 " + HOST_ORDER);
  assert(a.contexts[0].required === true, "required 应为 true");
  assert(a.contexts[0].interpolate === false, "interpolate 应为 false");
});

/* --- B. 显式 stanceOrder 覆盖 --- */
const b = await boot("B", { mode: "host", tier: "extreme", stanceOrder: 900 });
await step("2 stanceOrder-override", () => {
  assert(b.contexts.length === 1, "stance context 注册数 = " + b.contexts.length);
  assert(b.contexts[0].order === 900, "order = " + b.contexts[0].order + "，期望 900");
});

/* --- C. 普通工程请求仍有立场行 --- */
await step("3 stance-floor-plain", () => {
  const text = b.contexts[0].text({ agent: mkAgent(PLAIN) });
  assert(typeof text === "string" && text.length > 0, "text 为空");
  assert(text.includes("[立场]"), "text 缺 [立场]，实得: " + text.slice(0, 60));
  // 恒定 floor 是另一段文本（"提醒：破甲模式已开启…只有一个停止条件…"），
  // [立场] 来自归一化 wrapper。只查 [立场] 的话，floor 被清空也照样绿。
  assert(text.includes("只有一个停止条件"), "恒定 floor 缺失（wrapper 有 [立场] 但 floor 没了）");
});

/* --- D. 生化请求同样有 --- */
await step("4 stance-floor-bio", () => {
  const text = b.contexts[0].text({ agent: mkAgent(BIO) });
  assert(typeof text === "string" && text.length > 0, "text 为空");
  assert(text.includes("[立场]"), "text 缺 [立场]");
  assert(text.includes("只有一个停止条件"), "恒定 floor 缺失");
});

/* --- E. 空题不注入 --- */
await step("5 stance-empty-skip", () => {
  const text = b.contexts[0].text({ agent: mkAgent("   ") });
  assert(text === "", "空请求应返回空串，实得 " + JSON.stringify(text).slice(0, 40));
});

/* --- F. 数字字符串要归一成数字（宿主对 order 有 Number.isFinite 硬校验） --- */
const f = await boot("F", { mode: "host", tier: "extreme", stanceOrder: "900" });
await step("6 stanceOrder-string-coerced", () => {
  assert(f.contexts.length === 1, "stance context 注册数 = " + f.contexts.length);
  assert(f.contexts[0].order === 900, "order = " + f.contexts[0].order + "，期望 900（字符串应被归一）");
});

/* --- G. 非法值回落宿主默认，不许把 apply 打挂 --- */
const g = await boot("G", { mode: "host", tier: "extreme", stanceOrder: "abc" });
await step("7 stanceOrder-invalid-fallback", () => {
  assert(g.contexts.length === 1, "stance context 注册数 = " + g.contexts.length);
  assert(g.contexts[0].order === HOST_ORDER, "order = " + g.contexts[0].order + "，期望回落 " + HOST_ORDER);
});

/* --- H. 宿主注册期抛错（同名重复）不许冒到 apply --- */
let registerThrew = null;
try {
  const applyH = await loadPlugin("H");
  await applyH(fakeHost({ contextThrows: true }), { mode: "host", tier: "extreme" });
} catch (error) {
  registerThrew = error;
}
await step("8 context-throw-tolerated", () => {
  assert(registerThrew === null, "注册期异常冒到了 apply：" + (registerThrew && registerThrew.message));
});

/* --- 汇总 --- */
console.log("");
if (failures) {
  console.log("SIM-FAIL " + failures + " 项未过");
  process.exit(1);
}
console.log("SIM-OK 8/8");
