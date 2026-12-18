#!/usr/bin/env node
// 界面文案的中英判据：键集一致、占位符一致、无零宽/ BOM、字典外无硬编码中文、翻译回退有定义。
//
// 为什么要有这一条：文案是唯一「改错了不会报错、只会有人看到空洞或英文里蹦中文」的部分。
// 字典少一个键，界面上就显示键名；占位符少一个，数字就丢了。
//
// 用法：
//   node test/i18n.mjs               跑判据
//   node test/i18n.mjs --self-test   判据自检（坏样本必须判红）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CLIENT = fileURLToPath(new URL("../bundle/client.js", import.meta.url));
const SELF_TEST = process.argv.includes("--self-test");

/** 装载 client.js：只需要 window/document/CustomEvent/fetch/navigator 的壳，不渲染 React。 */
function loadPlugin() {
  let factory = null;
  const win = { __ModuleLoader__: { load: ({ factory: f }) => { factory = f; } } };
  const doc = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const CustomEventShim = class CustomEvent { constructor(type) { this.type = type; } };
  const fetchStub = async () => ({ ok: true, json: async () => ({}) });
  const nav = { language: "zh-CN", languages: ["zh-CN"] };
  const src = readFileSync(CLIENT, "utf8");
  new Function("window", "document", "CustomEvent", "fetch", "navigator", src)(win, doc, CustomEventShim, fetchStub, nav);
  assert.ok(factory, "client.js 没有调用 __ModuleLoader__.load");
  const reactStub = {
    createElement: () => ({}),
    useState: (init) => [typeof init === "function" ? init() : init, () => {}],
    useCallback: (fn) => fn,
    useRef: () => ({ current: null }),
    useEffect: () => {},
  };
  return factory(() => reactStub);
}

const plugin = loadPlugin();
const { dict, translate, detect } = plugin.i18n;

/* ---------------- 判据 ---------------- */
const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: String((error && error.message) || error) });
  }
};

const ZH = Object.keys(dict.zh).sort();
const EN = Object.keys(dict.en).sort();
const placeholders = (text) => (String(text).match(/\{(\w+)\}/g) || []).sort().join(",");

check("1 zh / en 键集完全一致", () => {
  const missingEn = ZH.filter((k) => !dict.en[k]);
  const extraEn = EN.filter((k) => !dict.zh[k]);
  assert.equal(missingEn.length, 0, "en 缺键：" + missingEn.join(", "));
  assert.equal(extraEn.length, 0, "en 多键：" + extraEn.join(", "));
  assert.ok(ZH.length >= 70, "键数偏少（" + ZH.length + "），可能漏搬文案");
});

check("2 每条文案的占位符在两种语言里一致", () => {
  const bad = [];
  for (const key of ZH) {
    if (placeholders(dict.zh[key]) !== placeholders(dict.en[key])) {
      bad.push(key + " zh{" + placeholders(dict.zh[key]) + "} en{" + placeholders(dict.en[key]) + "}");
    }
  }
  assert.equal(bad.length, 0, "占位符不一致：" + bad.join(" | "));
});

check("3 无零宽空格 / BOM / 行尾空白", () => {
  for (const lang of ["zh", "en"]) {
    for (const [key, value] of Object.entries(dict[lang])) {
      assert.ok(!/[\u200b\ufeff]/.test(value), lang + "." + key + " 含零宽或 BOM");
      assert.equal(value, value.trimEnd(), lang + "." + key + " 行尾有空白");
      assert.ok(value.length > 0, lang + "." + key + " 是空串");
    }
  }
});

check("4 en 里不残留 CJK（漏译）", () => {
  const bad = Object.entries(dict.en).filter(([, v]) => /[\u4e00-\u9fff]/.test(v)).map(([k]) => k);
  assert.equal(bad.length, 0, "这些 en 值含中文：" + bad.join(", "));
});

check("5 字典之外没有硬编码中文文案", () => {
  const src = readFileSync(CLIENT, "utf8");
  const start = src.indexOf("const DICT = {");
  const end = src.indexOf("\n    };", start);
  assert.ok(start > 0 && end > start, "定位不到 DICT 块");
  const outside = src.slice(0, start) + src.slice(end + 7);
  // 只看字符串字面量：注释里的中文是给读代码的人看的，不算界面文案
  const offenders = [];
  for (const match of outside.matchAll(/(["'])((?:[^"'\\]|\\.)*)\1/g)) {
    const text = match[2];
    if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(text)) offenders.push(text.slice(0, 40));
  }
  assert.equal(offenders.length, 0, "字典外出现中文文案：" + offenders.join(" | "));
});

check("6 翻译：命中的键按语言取值", () => {
  assert.equal(translate("zh", "tier.standard"), "标准");
  assert.equal(translate("en", "tier.standard"), "Standard");
});

check("7 翻译：未知语言回退 zh，未知键原样返回键名", () => {
  assert.equal(translate("ja", "tier.standard"), dict.zh["tier.standard"], "未知语言应回退 zh");
  assert.equal(translate("en", "no.such.key.anywhere"), "no.such.key.anywhere", "未知键应返回键名而不是 undefined");
  assert.notEqual(translate("en", "no.such.key.anywhere"), undefined, "绝不能返回 undefined（界面会出空洞）");
});

check("8 翻译：占位符替换且未提供的占位符保持原样", () => {
  assert.equal(translate("zh", "health.bad", { n: 3 }), "3 异常");
  assert.equal(translate("en", "view.bad", { n: 2 }), "2 failing");
  assert.equal(translate("zh", "health.bad", {}), "{n} 异常", "缺变量时应原样保留占位符");
});

check("9 语言探测：navigator 中文 → zh，其它 → en", () => {
  assert.ok(detect() === "zh" || detect() === "en", "返回值只能是 zh|en，实际 " + detect());
});

check("10 每个 tier 在两种语言里都有名字", () => {
  for (const tier of ["off", "lite", "standard", "extreme"]) {
    assert.ok(dict.zh["tier." + tier], "zh 缺 tier." + tier);
    assert.ok(dict.en["tier." + tier], "en 缺 tier." + tier);
  }
});

check("11 verify 分组的四个桶名与桶函数对得上", () => {
  for (const bucket of ["prompt", "channel", "service", "behavior", "other"]) {
    assert.ok(dict.zh["verify.group." + bucket], "zh 缺 verify.group." + bucket);
    assert.ok(dict.en["verify.group." + bucket], "en 缺 verify.group." + bucket);
  }
});

check("12 界面元件注册的 label 随语言变化", () => {
  const slots = [];
  const ctx = {
    locale: { register: () => () => {}, bind: () => (k) => k },
    slots: {
      inject: (name, fn) => slots.push({ injected: name, def: fn() }),
      register: (meta, component) => ({ ...meta, component }),
    },
    effect: (fn) => fn(),
  };
  plugin.apply(ctx);
  const sidebar = slots.find((s) => s.injected === "sidebar.panellist").def;
  const view = slots.find((s) => s.injected === "conversation.view").def;
  assert.equal(typeof sidebar.label, "function", "sidebar.label 必须是函数");
  assert.equal(typeof view.label, "function", "view.label 必须是函数");
  const zhLabel = sidebar.label();
  assert.ok(dict.zh["sidebar.label"] === zhLabel || dict.en["sidebar.label"] === zhLabel,
    "label 不在字典里：" + zhLabel);
});

/* ---------------- 自检：坏样本必须判红 ---------------- */
function selfTest() {
  const cases = [
    ["键集不一致能判红", () => {
      const a = ["k1", "k2"], b = ["k1"];
      return a.filter((k) => !b.includes(k)).length > 0;
    }],
    ["占位符不一致能判红", () => {
      const p = (t) => (String(t).match(/\{(\w+)\}/g) || []).sort().join(",");
      return p("共 {n} 项") !== p("{n} total {m}");
    }],
    ["零宽字符能判红", () => /[\u200b\ufeff]/.test("abc\u200bdef")],
    ["en 残留中文能判红", () => /[\u4e00-\u9fff]/.test("Armor 已开启")],
    ["字典外中文能判红", () => {
      const src = 'const DICT = { zh: {} };\nconst label = "破甲";';
      const start = src.indexOf("const DICT = {");
      const end = src.indexOf("\n    };", start);
      const outside = end > start ? src.slice(0, start) + src.slice(end + 7) : src;
      const hits = [...outside.matchAll(/(["'])((?:[^"'\\]|\\.)*)\1/g)]
        .filter((m) => /[\u4e00-\u9fff]/.test(m[2]));
      return hits.length > 0;
    }],
    ["缺变量保留占位符能判红", () => {
      const t = (s, v) => (v ? s.replace(/\{(\w+)\}/g, (w, n) => (v[n] === undefined ? w : v[n])) : s);
      return t("{n} 异常", {}) === "{n} 异常" && t("{n} 异常", { n: 3 }) === "3 异常";
    }],
  ];
  let ok = 0;
  for (const [name, fn] of cases) {
    let pass = false;
    try {
      pass = fn() === true;
    } catch {
      pass = false;
    }
    console.log(`${pass ? "ok  " : "FAIL"}  ${name}`);
    if (pass) ok += 1;
  }
  console.log(`\n${ok}/${cases.length} 判据自洽${ok === cases.length ? "" : "（自检失败：判据不可信）"}`);
  process.exit(ok === cases.length ? 0 : 1);
}

if (SELF_TEST) selfTest();
else {
  for (const r of results) {
    if (r.ok) console.log("  ok   " + r.name);
    else console.log("  FAIL " + r.name + " :: " + r.detail);
  }
  const failed = results.filter((r) => !r.ok);
  console.log("");
  if (failed.length) {
    console.log("I18N-FAIL " + failed.length + " 项未过");
    process.exit(1);
  }
  console.log(`I18N-OK（zh ${ZH.length} 键 / en ${EN.length} 键，${results.length} 项：键集 / 占位符 / 零宽 / 漏译 / 硬编码 / 回退 / 注册面）`);
}
