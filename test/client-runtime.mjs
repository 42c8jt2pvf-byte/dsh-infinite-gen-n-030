#!/usr/bin/env node
/**
 * client.js 运行时自检：真正把 React 组件挂起来跑，而不是 grep 源码。
 *
 * 背景：截至第 22 轮，`client-static.mjs` 只有 5 条静态判据（无 innerHTML、监听器配对…），
 * 组件的 hook 逻辑、fetch 参数、乐观值回退**一次都没被执行过**。这一套用一个 120 行的
 * 迷你 React（createElement/useState/useEffect/useRef/useCallback + 卸载）把
 * 徽标与两个开关真跑起来，fetch/document/window/定时器全部打桩。
 *
 * 判据：
 *   1 apply() 注册三个 slot（conversation.input.dock / sidebar.panellist / main）且 id/order 正确
 *   2 Badge：首次取 /armor2/state 带 `_=` 时间戳与 cache:"no-store"；拿到数据后文案含版本/档位
 *   3 Badge 点击 → POST /armor2/scope {"scope":"global"}，随后广播 refresh 再取一次
 *   4 Badge 取数失败 → 「破甲未连接」+ data-armor-mode="error"
 *   5 乐观值在 1200 ms 后回退（定时器不跑就不回退，跑完就回退）
 *   6 卸载时清掉未触发的乐观定时器；卸载后定时器到点不报错
 *   7 TierSwitch 点击 → POST /armor2/tier {"tier":"lite"}
 *
 * 用法：node test/client-runtime.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/* ---------------- 迷你 React ---------------- */
/* ---------------- 迷你 React（路径复用实例 + 同步 effect） ---------------- */
const Mini = (() => {
  let current = null;      // 正在渲染的实例
  let hookIndex = 0;
  let pendingEffects = [];

  const createElement = (type, props, ...children) => ({
    type,
    props: props || {},
    children: children.flat(Infinity).filter((c) => c != null && c !== false),
  });

  function renderNode(store, el, path) {
    if (el == null || typeof el !== "object") return el;
    if (Array.isArray(el)) return el.map((child, i) => renderNode(store, child, path + "." + i));
    if (typeof el.type === "function") {
      let inst = store.instances.get(path);
      if (!inst || inst.type !== el.type) {
        inst = { type: el.type, hooks: [], tree: null, store };
        store.instances.set(path, inst);
      }
      const props = {
        ...el.props,
        children: el.children.length === 1 ? el.children[0] : el.children.length ? el.children : undefined,
      };
      const prevCurrent = current;
      const prevIndex = hookIndex;
      current = inst;
      hookIndex = 0;
      const out = el.type(props);
      current = prevCurrent;
      hookIndex = prevIndex;
      inst.tree = renderNode(store, out, path + ".out");
      return inst.tree;
    }
    return { type: el.type, props: el.props, children: el.children.map((c, i) => renderNode(store, c, path + "." + i)) };
  }

  /** 重渲染整棵树并跑 effect。实例按路径复用，所以 effect deps 才有「上一次」可比。 */
  function renderRoot(store) {
    store.tree = renderNode(store, store.el, "0");
    const run = pendingEffects;
    pendingEffects = [];
    for (const fn of run) fn();
  }

  const React = {
    createElement,
    useState(init) {
      const inst = current;
      const i = hookIndex++;
      if (!(i in inst.hooks)) inst.hooks[i] = typeof init === "function" ? init() : init;
      const set = (v) => {
        const next = typeof v === "function" ? v(inst.hooks[i]) : v;
        if (Object.is(next, inst.hooks[i])) return;
        inst.hooks[i] = next;
        // 组件树里任意一处 setState 都重渲染整棵树（够用且简单）
        queueMicrotask(() => renderRoot(inst.store));
      };
      return [inst.hooks[i], set];
    },
    useRef(init) {
      const inst = current;
      const i = hookIndex++;
      if (!(i in inst.hooks)) inst.hooks[i] = { current: init };
      return inst.hooks[i];
    },
    useEffect(fn, deps) {
      const inst = current;
      const i = hookIndex++;
      const prev = inst.hooks[i];
      const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
      if (!changed) {
        inst.hooks[i] = prev;
        return;
      }
      inst.hooks[i] = { deps, cleanup: prev && prev.cleanup };
      pendingEffects.push(() => {
        const holder = inst.hooks[i];
        if (holder && typeof holder.cleanup === "function") holder.cleanup();
        const cleanup = fn();
        if (holder) holder.cleanup = cleanup;
      });
    },
    useCallback(fn, deps) {
      const inst = current;
      const i = hookIndex++;
      const prev = inst.hooks[i];
      if (prev && deps && prev.deps && deps.every((d, k) => Object.is(d, prev.deps[k]))) return prev.fn;
      inst.hooks[i] = { fn, deps };
      return fn;
    },
    useMemo(fn) { return fn(); },
  };

  return {
    React,
    mount(el) {
      const store = { el, instances: new Map(), tree: null };
      renderRoot(store);
      return { store, get tree() { return store.tree; } };
    },
    /** 卸载：跑所有 effect 的 cleanup（组件用 useEffect 返回值注册卸载清理）。 */
    unmount(handle) {
      for (const inst of handle.store.instances.values()) {
        for (const hook of inst.hooks) {
          if (hook && typeof hook.cleanup === "function") hook.cleanup();
        }
      }
    },
    text(node) {
      if (node == null) return "";
      if (typeof node === "string" || typeof node === "number") return String(node);
      if (Array.isArray(node)) return node.map((n) => Mini.text(n)).join("");
      return node.children ? node.children.map((n) => Mini.text(n)).join("") : "";
    },
    find(node, pred) {
      if (!node || typeof node !== "object") return null;
      if (!Array.isArray(node) && node.props && pred(node)) return node;
      for (const c of node.children || []) {
        const hit = Mini.find(c, pred);
        if (hit) return hit;
      }
      return null;
    },
  };
})();

/* ---------------- 环境打桩 ---------------- */
const timers = new Map();
let timerSeq = 1;
const fakeSetTimeout = (fn, ms) => { const id = timerSeq++; timers.set(id, { fn, ms, at: now + ms }); return id; };
const fakeClearTimeout = (id) => timers.delete(id);
const fakeSetInterval = (fn, ms) => { const id = timerSeq++; timers.set(id, { fn, ms, at: now + ms, repeat: true }); return id; };
const fakeClearInterval = (id) => timers.delete(id);
let now = 1000;
function runTimers(advanceMs = 5000) {
  const target = now + advanceMs;
  let ran = 0;
  for (;;) {
    const due = [...timers.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
    if (!due) break;
    const [id, t] = due;
    now = t.at;
    if (t.repeat) t.at = now + t.ms;
    else timers.delete(id);
    t.fn();
    ran += 1;
    if (ran > 200) break;
  }
  now = target;
  return ran;
}

const listeners = { window: new Map(), document: new Map() };
const mkEventTarget = (bag) => ({
  addEventListener(name, fn) {
    if (!bag.has(name)) bag.set(name, new Set());
    bag.get(name).add(fn);
  },
  removeEventListener(name, fn) { bag.get(name)?.delete(fn); },
  dispatchEvent(ev) { for (const fn of bag.get(ev.type) || []) fn(ev); return true; },
});

const fetchCalls = [];
let fetchQueue = [];
// 队列空了以后按路径兜底：工作台里有多个组件各自取数，逐个排队列太脆。
// 默认为空 ⇒ 仍按「队列空就抛」的老行为，不影响既有断言。
let fetchDefaults = {};
globalThis.fetch = async (url, init = {}) => {
  fetchCalls.push({ url, init });
  let next = fetchQueue.shift();
  if (next === undefined) {
    const path = String(url).split("?")[0];
    next = fetchDefaults[path];
  }
  if (next === undefined) throw new Error("fetch 队列空：url=" + url);
  if (next instanceof Error) throw next;
  return { ok: true, json: async () => next };
};
globalThis.CustomEvent = class CustomEvent { constructor(type) { this.type = type; } };
globalThis.window = Object.assign(mkEventTarget(listeners.window), {
  setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout,
  setInterval: fakeSetInterval, clearInterval: fakeClearInterval,
});
// 组件里的裸 setTimeout 走的是全局作用域（浏览器里 window.setTimeout === setTimeout）。
// 只打在 window 上不够：client.js 是 new Function 求值的，裸调用取全局 ⇒ 会落到真定时器上，
// 表现为「乐观值永远不回退、卸载时看起来没定时器可清」。第一版就是这么假绿的。
globalThis.setTimeout = fakeSetTimeout;
globalThis.clearTimeout = fakeClearTimeout;
globalThis.setInterval = fakeSetInterval;
globalThis.clearInterval = fakeClearInterval;
globalThis.document = Object.assign(mkEventTarget(listeners.document), { hidden: false });

/* ---------------- 装载 client.js ---------------- */
let factory = null;
globalThis.window.__ModuleLoader__ = { load: ({ factory: f }) => { factory = f; } };
const src = readFileSync(fileURLToPath(new URL("../bundle/client.js", import.meta.url)), "utf8");
new Function("window", "document", "CustomEvent", src)(globalThis.window, globalThis.document, globalThis.CustomEvent);
assert.ok(factory, "client.js 没有调用 __ModuleLoader__.load");
const plugin = factory((name) => {
  if (name === "react") return Mini.React;
  throw new Error("未打桩的 require：" + name);
});

const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: String((error && error.message) || error) });
  }
};
const tick = async (n = 3) => { for (let i = 0; i < n; i += 1) await new Promise((r) => setImmediate(r)); };
const checkAsync = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: String((error && error.message) || error) });
  }
};

/* ---------------- 1. 注册面 ---------------- */
const slots = [];
const fakeCtx = {
  slots: {
    inject(name, fn) { slots.push({ injected: name, def: fn() }); },
    // client.js 的调用形状是 register(registration, component)：第二个参数才是组件，
    // 只返回第一个参数会得到一个「没有组件的 slot」——第一版就是这么踩的。
    register(meta, component) { return { ...meta, component }; },
  },
};
check("1 apply 注册四个 slot 且 id/order 正确", () => {
  plugin.apply(fakeCtx);
  assert.deepEqual(plugin.inject, ["slots"]);
  assert.equal(slots.length, 4, "注册数 " + slots.length);
  const byName = Object.fromEntries(slots.map((s) => [s.injected, s.def]));
  assert.equal(byName["conversation.input.dock"].id, "armor2-badge");
  assert.equal(byName["conversation.input.dock"].order, 60);
  assert.equal(byName["sidebar.panellist"].id, "armor2");
  assert.equal(byName["sidebar.panellist"].order, 40);
  assert.equal(byName["sidebar.panellist"].label(), "无限N代");
  assert.equal(byName["main"].key, "armor2");
  // 会话内常驻条：不切侧栏就能看状态、切档、切范围
  assert.equal(byName["conversation.view"].id, "armor2-view");
  assert.equal(byName["conversation.view"].order, 30);
  assert.equal(byName["conversation.view"].label(), "破甲");
});

/* ---------------- 2. Badge 取数与文案 ---------------- */
const Badge = slots.find((s) => s.injected === "conversation.input.dock").def.component;
const STATE_OK = {
  ok: true, scope: "local", tier: "extreme", armorMounted: true, sectionCount: 1,
  promptVariant: "n2", version: "3.7.7", revision: "20261216-genn2-038-framerotate",
};
fetchCalls.length = 0;
fetchQueue = [STATE_OK];
const badge = Mini.mount({ type: Badge, props: {}, children: [] });

check("2a Badge 首取带时间戳与 no-store", () => {
  assert.equal(fetchCalls.length, 1, "首个 fetch 数 " + fetchCalls.length);
  assert.ok(fetchCalls[0].url.startsWith("/armor2/state?_="), fetchCalls[0].url);
  assert.equal(fetchCalls[0].init.cache, "no-store");
  assert.equal(fetchCalls[0].init.headers.accept, "application/json");
});
check("2b 未取到数据前是「未连接」态", () => {
  assert.equal(Mini.find(badge.tree, (n) => n.props["data-armor-mode"]).props["data-armor-mode"], "error");
});

await tick();
check("2c 取到数据后文案含变体与档位，mode=on", () => {
  const node = Mini.find(badge.tree, (n) => n.props && n.props["data-armor-mode"]);
  assert.equal(node.props["data-armor-mode"], "on", "mode=" + node.props["data-armor-mode"]);
  assert.ok(node.props["aria-label"].includes("N2"), node.props["aria-label"]);
  assert.ok(node.props["aria-label"].includes("极限"), node.props["aria-label"]);
  assert.ok(node.props.title.includes("3.7.7"), node.props.title);
});

/* ---------------- 3. 点击 → POST + 广播 + 重取 ---------------- */
fetchCalls.length = 0;
fetchQueue = [{ ok: true }, { ...STATE_OK, scope: "global" }];
Mini.find(badge.tree, (n) => n.props && n.props["data-armor-mode"]).props.onClick();
await tick();
check("3 点击 → POST /armor2/scope + 广播刷新 + 重取 state", () => {
  const post = fetchCalls.find((c) => c.url === "/armor2/scope");
  assert.ok(post, "没有 POST /armor2/scope：" + fetchCalls.map((c) => c.url).join(" | "));
  assert.equal(post.init.method, "POST");
  assert.equal(post.init.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(post.init.body), { scope: "global" });
  assert.ok(listeners.window.get("armor2:refresh")?.size >= 1, "未注册 armor2:refresh 监听");
  assert.ok(fetchCalls.filter((c) => String(c.url).startsWith("/armor2/state")).length >= 2, "未在切换后重取");
});

/* ---------------- 5. 乐观值 1200 ms 回退 ---------------- */
const labelAfterClick = () => Mini.find(badge.tree, (n) => n.props && n.props["data-armor-mode"]).props["aria-label"];
check("5a 点击后立刻切字（乐观值）", () => {
  assert.ok(labelAfterClick().includes("全部模式"), labelAfterClick());
});
check("5b 定时器未推进时不回退", () => {
  runTimers(0);
  assert.ok(labelAfterClick().includes("全部模式"), "未推进却已回退");
});
await checkAsync("5c 推进 1200 ms 后回退到服务端值", async () => {
  runTimers(1300);
  // setOptimistic 只排队一次微任务重渲染：不同步跑完，断言会看到上一帧
  await tick();
  assert.ok(!labelAfterClick().includes("全部模式"), "已推进仍停在乐观值：" + labelAfterClick());
});

/* ---------------- 4. 取数失败 ---------------- */
fetchCalls.length = 0;
fetchQueue = [new Error("boom")];
const badge2 = Mini.mount({ type: Badge, props: {}, children: [] });
await tick();
check("4 取数失败 → 未连接 + error 态", () => {
  const node = Mini.find(badge2.tree, (n) => n.props && n.props["data-armor-mode"]);
  assert.equal(node.props["data-armor-mode"], "error");
  assert.ok(node.props["aria-label"].includes("破甲未连接"), node.props["aria-label"]);
});

/* ---------------- 6. 卸载清理 ---------------- */
fetchCalls.length = 0;
// 顺序要对：mount 时 useJson 先取一次 state（必须 ok:true 才算 connected，否则点击会被 busy/connected 挡掉），
// 点击后 POST scope，再 refresh 重取一次。第一版把 {ok:true} 排在第一位，点击直接被挡，
// 于是「卸载没清定时器」这个变异能漏过去（第 23 轮变异测试抓到）。
fetchQueue = [STATE_OK, { ok: true }, STATE_OK];
const badge3 = Mini.mount({ type: Badge, props: {}, children: [] });
await tick();
assert.ok(timers.size >= 1, "badge3 挂载后应有定时器");
Mini.find(badge3.tree, (n) => n.props && n.props["data-armor-mode"]).props.onClick();
await tick();
assert.ok([...timers.values()].some((t) => t.ms === 1200), "点击后应存在 1200 ms 回退定时器（否则这条判据是空的）");
const timersBefore = timers.size;
const focusBefore = listeners.window.get("focus")?.size ?? 0;
const visBefore = listeners.document.get("visibilitychange")?.size ?? 0;
Mini.unmount(badge3);
check("6a 卸载清定时器与监听", () => {
  assert.ok(timers.size < timersBefore, "卸载后定时器没清（" + timersBefore + " → " + timers.size + "）");
  // 只比总数会漏：useJson 的 4 s 轮询被清掉也会让总数下降，
  // 于是「乐观值 1200 ms 回退定时器没清」这种漏网能躲过去（第 23 轮变异测试抓到）。
  assert.ok(![...timers.values()].some((t) => t.ms === 1200), "卸载后仍留着 1200 ms 乐观回退定时器");
  assert.ok((listeners.window.get("focus")?.size ?? 0) < focusBefore, "window focus 监听未移除（" + focusBefore + " → " + (listeners.window.get("focus")?.size ?? 0) + "）");
  assert.ok((listeners.document.get("visibilitychange")?.size ?? 0) < visBefore, "visibilitychange 监听未移除");
});
check("6b 卸载后定时器到点不抛", () => {
  runTimers(5000);
});

/* ---------------- 7. TierSwitch ---------------- */
const Panel = slots.find((s) => s.injected === "main").def.component;
fetchCalls.length = 0;
fetchQueue = [STATE_OK, { ok: true }];
const panel = Mini.mount({ type: Panel, props: {}, children: [] });
await tick();
check("7a 面板渲染四个标签页", () => {
  const text = Mini.text(panel.tree);
  for (const label of ["概览", "验证", "关于"]) assert.ok(text.includes(label), "缺标签页 " + label);
});
const liteBtn = Mini.find(panel.tree, (n) => n.type === "button" && Mini.text(n).includes("精简"));
check("7b 点「精简」→ POST /armor2/tier {tier:lite}", () => {
  assert.ok(liteBtn, "找不到精简按钮");
  liteBtn.props.onClick();
});
await tick();
check("7c tier POST 参数正确", () => {
  const post = fetchCalls.find((c) => c.url === "/armor2/tier");
  assert.ok(post, "没有 POST /armor2/tier：" + fetchCalls.map((c) => c.url).join(" | "));
  assert.deepEqual(JSON.parse(post.init.body), { tier: "lite" });
});

/* ---------------- 8. 会话内常驻条 / 健康摘要 / 审计页 ---------------- */
// verify 的失败项必须被界面识别成异常，而不是只把 checks 原样铺一遍
const VERIFY_MIXED = {
  ok: true,
  checks: [
    { name: "package-version", pass: true, detail: "3.10.0" },
    { name: "armor-section", pass: true, detail: "global=false preset=true" },
    { name: "commands-service", pass: false, detail: "commands-service-missing" },
    { name: "scope", pass: true, info: true, detail: "local（来源 file）" },
  ],
};
const AUDIT_OK = {
  ok: true,
  file: "C:/tmp/audit-20261218.jsonl",
  lines: [
    { at: "2026-12-18T05:00:00.000Z", kind: "boot", version: "3.10.0", tier: "extreme", scope: "global" },
    { at: "2026-12-18T05:01:00.000Z", kind: "command-skip", reason: "commands-service-missing", attempts: 2 },
  ],
};

const ConversationBar = slots.find((s) => s.injected === "conversation.view").def.component;
fetchCalls.length = 0;
fetchQueue = [{ ...STATE_OK, version: "3.10.0", scope: "local", tier: "standard" }, VERIFY_MIXED];
const bar = Mini.mount({ type: ConversationBar, props: {}, children: [] });
await tick();
check("8a 会话内常驻条带 data-armor-view 与版本", () => {
  const node = Mini.find(bar.tree, (n) => n.props && n.props["data-armor-view"]);
  assert.ok(node, "没有 data-armor-view 节点");
  assert.equal(node.props["data-armor-view"], "on");
  const text = Mini.text(bar.tree);
  assert.ok(text.includes("3.10.0"), "缺版本号：" + text.slice(0, 120));
  assert.ok(text.includes("标准"), "缺档位文案");
});
check("8b 常驻条把 verify 的失败项数成「1 项异常」", () => {
  const text = Mini.text(bar.tree);
  assert.ok(text.includes("1 项异常"), "没数出异常：" + text.slice(0, 160));
  assert.ok(text.includes("commands-service"), "没列出异常名：" + text.slice(0, 160));
});
const barLite = Mini.find(bar.tree, (n) => n.type === "button" && Mini.text(n) === "精简");
check("8c 常驻条点「精简」→ POST /armor2/tier", () => {
  assert.ok(barLite, "找不到常驻条的档位按钮");
  barLite.props.onClick();
});
await tick();
check("8d 常驻条档位 POST 参数正确", () => {
  const post = fetchCalls.filter((c) => c.url === "/armor2/tier").pop();
  assert.ok(post, "没有 POST /armor2/tier");
  assert.deepEqual(JSON.parse(post.init.body), { tier: "lite" });
});

/* 健康摘要：异常优先，且带 data-armor-health 供外部断言 */
const Overview = slots.find((s) => s.injected === "main").def.component;
fetchCalls.length = 0;
fetchQueue = [];
fetchDefaults = { "/armor2/state": STATE_OK, "/armor2/verify": VERIFY_MIXED, "/armor2/audit": AUDIT_OK };
const overview = Mini.mount({ type: Overview, props: {}, children: [] });
await tick(6);
check("8e 概览健康摘要识别异常并列出名字", () => {
  const strip = Mini.find(overview.tree, (n) => n.props && n.props["data-armor-health"]);
  assert.ok(strip, "没有 data-armor-health 节点");
  assert.equal(strip.props["data-armor-health"], "bad");
  const text = Mini.text(strip);
  assert.ok(text.includes("1 异常"), "没数异常：" + text);
  assert.ok(text.includes("commands-service"), "没列异常名：" + text);
});

/* 审计页：lines 渲染成 kind + 摘要 */
fetchCalls.length = 0;
fetchQueue = [];
const PanelFull = slots.find((s) => s.injected === "main").def.component;
const auditPanel = Mini.mount({ type: PanelFull, props: {}, children: [] });
await tick(6);
const auditTab = Mini.find(auditPanel.tree, (n) => n.type === "button" && Mini.text(n) === "审计");
check("8f 工作台有「审计」页且能切过去", () => {
  assert.ok(auditTab, "找不到审计标签");
  auditTab.props.onClick();
});
await tick(6);
check("8g 审计页渲染 kind 与 reason", () => {
  const text = Mini.text(auditPanel.tree);
  assert.ok(text.includes("boot"), "没渲染 boot 记录：" + text.slice(0, 200));
  assert.ok(text.includes("command-skip"), "没渲染 command-skip：" + text.slice(0, 200));
});

/* ---------------- 9. apply 的隔离与 effect 契约 ---------------- */
// 3.11.0 上线后遇到的真问题：client 半侧任何一处抛错，表现都是「插件整个消失」，
// 而且日志里什么都没有。所以每一步必须单独兜住，这里逐条守住。

const mkSlotCtx = (extra = {}) => {
  const localSlots = [];
  const ctx = {
    slots: {
      inject: (name, fn) => localSlots.push({ injected: name, def: fn() }),
      register: (meta, component) => ({ ...meta, component }),
    },
    ...extra,
  };
  return { ctx, localSlots };
};

check("9a locale.register 抛错时，四个 slot 仍然全部注册", () => {
  plugin.problems.length = 0;
  const { ctx, localSlots } = mkSlotCtx({
    locale: { register: () => { throw new Error("namespace armor2 is not in LocaleNamespaceMap"); } },
    effect: () => {},
  });
  plugin.apply(ctx);
  assert.equal(localSlots.length, 4, "slot 数 " + localSlots.length);
  assert.ok(plugin.problems.some((p) => p.startsWith("locale-register")), "没记录 locale-register 失败：" + JSON.stringify(plugin.problems));
});

check("9b ctx.effect 的回调返回值必须是函数（register 返回非函数时）", () => {
  plugin.problems.length = 0;
  const captured = [];
  const { ctx } = mkSlotCtx({
    locale: { register: () => ({ dispose() {} }) }, // 返回对象而不是函数
    effect: (fn) => captured.push(fn()),
  });
  plugin.apply(ctx);
  assert.equal(captured.length, 1, "effect 没被调用");
  assert.equal(typeof captured[0], "function", "effect 回调返回了 " + typeof captured[0] + "，cordis 要求函数或 undefined");
});

check("9c 某个 slot inject 抛错时，其余 slot 不受影响", () => {
  plugin.problems.length = 0;
  const localSlots = [];
  plugin.apply({
    slots: {
      inject: (name, fn) => {
        if (name === "conversation.view") throw new Error("unknown slot conversation.view");
        localSlots.push({ injected: name, def: fn() });
      },
      register: (meta, component) => ({ ...meta, component }),
    },
  });
  assert.equal(localSlots.length, 3, "其余 slot 数 " + localSlots.length);
  assert.ok(plugin.problems.some((p) => p.startsWith("slot:view")), "没记录 slot:view 失败：" + JSON.stringify(plugin.problems));
});

check("9d useT 对 subscribe 的返回值做了类型包装（不能把订阅对象直接交给 React）", () => {
  const src = readFileSync(fileURLToPath(new URL("../bundle/client.js", import.meta.url)), "utf8");
  assert.ok(/typeof off === "function"\)\s*return off/.test(src), "没有判断 subscribe 返回值是不是函数就 return 给 React");
  assert.ok(/off && typeof off\.unsubscribe === "function"/.test(src), "没有对订阅对象做退订兜底");
});

check("9e 干净的 ctx 下 problems 为空", () => {
  plugin.problems.length = 0;
  const { ctx, localSlots } = mkSlotCtx({
    locale: { register: () => () => {}, getSnapshot: () => ({ active: "zh" }), subscribe: () => () => {} },
    effect: () => {},
  });
  plugin.apply(ctx);
  assert.equal(localSlots.length, 4, "slot 数 " + localSlots.length);
  assert.deepEqual(plugin.problems, [], "干净环境不该有 problem：" + JSON.stringify(plugin.problems));
});

check("9f 读 ctx.locale 抛错（未声明 inject）时，四个 slot 仍全部注册", () => {
  plugin.problems.length = 0;
  const localSlots = [];
  const base = {
    slots: {
      inject: (name, fn) => localSlots.push({ injected: name, def: fn() }),
      register: (meta, component) => ({ ...meta, component }),
    },
  };
  // DSH 的 ctx 是代理：未在 dsh.client.inject 里声明的服务，读属性直接抛
  // （cannot get property "locale" without inject）——不是返回 undefined。3.11.1 就栽在这里。
  const ctx = new Proxy(base, {
    get(target, prop) {
      if (prop === "locale") throw new Error('cannot get property "locale" without inject');
      return target[prop];
    },
  });
  plugin.apply(ctx);
  assert.equal(localSlots.length, 4, "slot 数 " + localSlots.length);
  assert.ok(plugin.problems.some((p) => p.startsWith("locale-ctx")), "没记录 locale-ctx：" + JSON.stringify(plugin.problems));
});

check("9g 顺序：四次 slot 注册必须全部早于读取 ctx.locale", () => {
  plugin.problems.length = 0;
  const order = [];
  const ctx = new Proxy({
    slots: { inject: (name) => order.push("slot:" + name), register: (meta) => meta },
  }, {
    get(target, prop) {
      if (prop === "locale") {
        order.push("locale");
        throw new Error('cannot get property "locale" without inject');
      }
      return target[prop];
    },
  });
  plugin.apply(ctx);
  assert.ok(order.slice(0, 4).every((x) => x.startsWith("slot:")), "前四个动作不是 slot 注册：" + order.join(","));
  assert.ok(order.indexOf("locale") === 4, "locale 读取位置是 " + order.indexOf("locale") + "，应为 4：" + order.join(","));
});

/* ---------------- 汇总 ---------------- */
fetchDefaults = {};
const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (r.ok) console.log("  ok   " + r.name);
  else console.log("  FAIL " + r.name + " :: " + r.detail);
}
console.log("");
if (failed.length) {
  console.log("CLIENT-RUNTIME-FAIL " + failed.length + " 项未过");
  process.exit(1);
}
console.log("CLIENT-RUNTIME-OK（" + results.length + " 项：注册面 / 取数 / 点击 / 失败态 / 乐观回退 / 卸载 / 档位 / 常驻条 / 健康摘要 / 审计页）");
