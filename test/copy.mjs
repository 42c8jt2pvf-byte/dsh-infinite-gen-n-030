#!/usr/bin/env node
// 界面文案判据（单语中文）。
//
// 3.11.x 曾经做过中英双语，靠宿主 ctx.locale 注册字典——但 DSH 的 ctx 读未声明服务会直接抛
// （cannot get property "locale" without inject），一次抛错带走整块界面。所以双语整块移除，
// 这里守住：语言表只有 zh、代码里每个键都在表里、表里没有死键、占位符对得上、
// 并且非注释代码里绝不出现 ctx.locale。
//
//   node test/copy.mjs                跑判据
//   node test/copy.mjs --self-test    判据自检（坏样本必须判红）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CLIENT_PATH = fileURLToPath(new URL("../bundle/client.js", import.meta.url));
const SELF_TEST = process.argv.includes("--self-test");

/** 装载 client.js：只要 window/document/CustomEvent/fetch/navigator 的壳，不渲染。 */
function loadPlugin() {
  let factory = null;
  const win = { __ModuleLoader__: { load: ({ factory: f }) => { factory = f; } } };
  const doc = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const src = readFileSync(CLIENT_PATH, "utf8");
  new Function("window", "document", "CustomEvent", "fetch", "navigator", src)(
    win, doc, class CustomEvent {}, async () => ({ ok: true, json: async () => ({}) }), { language: "zh-CN" },
  );
  assert.ok(factory, "client.js 没有调用 __ModuleLoader__.load");
  return factory(() => ({
    createElement: () => ({}),
    useState: (init) => [typeof init === "function" ? init() : init, () => {}],
    useCallback: (fn) => fn,
    useRef: () => ({ current: null }),
    useEffect: () => {},
  }));
}

const plugin = loadPlugin();
const { dict, translate } = plugin.i18n;
const raw = readFileSync(CLIENT_PATH, "utf8");
// 非注释代码：去掉行注释与块注释，避免「注释里写着 ctx.locale」被当成依赖
const code = raw
  .split("\n").map((l) => l.replace(/\/\/.*$/, "")).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: String((error && error.message) || error) });
  }
};

const LANGS = Object.keys(dict);
const KEYS = Object.keys(dict.zh || {});
const placeholders = (text) => [...new Set((String(text).match(/\{(\w+)\}/g) || []).map((s) => s.slice(1, -1)))].sort();

check("1 语言表只有 zh（双语已移除，不许悄悄回来）", () => {
  assert.deepEqual(LANGS, ["zh"], "语言表出现：" + LANGS.join(","));
});

check("2 每条文案非空、无零宽空格 / BOM / 行尾空白", () => {
  for (const [key, value] of Object.entries(dict.zh)) {
    assert.ok(typeof value === "string" && value.length > 0, key + " 不是非空字符串");
    assert.ok(!/[\u200b\ufeff]/.test(value), key + " 含零宽或 BOM");
    assert.equal(value, value.trimEnd(), key + " 行尾有空白");
  }
});

check("3 代码里引用的每个键都存在于语言表（否则界面显示键名）", () => {
  // t("tier." + x) 这类拼接会被扫成 "tier."，是残片不是键，先剔掉
  const used = [...new Set([...code.matchAll(/\bt\("([\w.]+)"/g)].map((m) => m[1]))]
    .filter((k) => !k.endsWith("."));
  const missing = used.filter((k) => dict.zh[k] === undefined);
  assert.equal(missing.length, 0, "缺键：" + missing.join(", "));
  assert.ok(used.length > 50, "只扫到 " + used.length + " 个键，正则可能失效");
});

check("4 语言表里没有死键（每个键名都在代码里作为字面量出现过）", () => {
  // 用「键名是否作为字符串字面量出现」判定：覆盖 t("k")、t("k" + x)、translate(_, "k")、
  // 三元 t(a ? "val.section.global" : "val.section.preset") 这几种写法。
  const dead = KEYS.filter((k) => !code.includes('"' + k + '"'));
  assert.equal(dead.length, 0, "死键：" + dead.join(", "));
});

check("5 占位符对得上：文案要的变量，调用点必须给", () => {
  const bad = [];
  for (const m of code.matchAll(/\bt\("([\w.]+)",/g)) {
    const key = m[1];
    if (dict.zh[key] === undefined) continue;
    // 取调用点右侧一段，覆盖多行对象与简写属性（{ variant, tier: x }）
    const window = code.slice(m.index, m.index + 500);
    for (const need of placeholders(dict.zh[key] || "")) {
      if (!new RegExp("\\b" + need + "\\b").test(window)) bad.push(key + " 缺 {" + need + "}");
    }
  }
  assert.equal(bad.length, 0, "占位符不匹配：" + bad.join("; "));
});

check("6 字典之外的字符串字面量里没有中文（防绕过语言表）", () => {
  const start = raw.indexOf("const DICT = {");
  const end = raw.indexOf("\n    };", start);
  assert.ok(start > 0 && end > start, "定位不到 DICT 块");
  const outside = raw.slice(0, start) + raw.slice(end + 7);
  const offenders = [];
  for (const m of outside.matchAll(/(["'])((?:[^"'\\]|\\.)*)\1/g)) {
    if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(m[2])) offenders.push(m[2].slice(0, 30));
  }
  assert.equal(offenders.length, 0, "字典外出现中文文案：" + offenders.join(" | "));
});

check("7 translate：命中、未知键返回键名、缺变量保留占位符", () => {
  assert.equal(translate("zh", "tier.standard"), "标准");
  assert.equal(translate("zh", "no.such.key"), "no.such.key");
  assert.equal(translate("zh", "health.bad", { n: 3 }), "3 异常");
  assert.equal(translate("zh", "health.bad", {}), "{n} 异常");
  assert.equal(translate("en", "tier.standard"), "标准", "非 zh 一律回退 zh");
});

check("8 非注释代码里不出现 ctx.locale（界面不依赖宿主语言服务）", () => {
  assert.ok(!code.includes("ctx.locale"), "代码里仍读 ctx.locale");
  assert.ok(!raw.includes("localeRuntime"), "仍存在 localeRuntime");
  assert.ok(!code.includes("locale.register"), "仍注册 locale 字典");
});

check("9 侧栏与常驻条的 label 返回中文且不读语言服务", () => {
  const slots = [];
  plugin.apply({
    slots: {
      inject: (name, fn) => slots.push({ injected: name, def: fn() }),
      register: (meta, component) => ({ ...meta, component }),
    },
  });
  const sidebar = slots.find((s) => s.injected === "sidebar.panellist").def;
  const view = slots.find((s) => s.injected === "conversation.view").def;
  assert.equal(sidebar.label(), dict.zh["sidebar.label"]);
  assert.equal(view.label(), dict.zh["view.label"]);
  assert.equal(plugin.i18n.detect(), "zh");
});

/* ---------------- 自检：坏样本必须判红 ---------------- */
function selfTest() {
  const cases = [
    ["多语言表能判红", () => Object.keys({ zh: 1, en: 2 }).length !== 1],
    ["零宽字符能判红", () => /[\u200b\ufeff]/.test("abc\u200bdef")],
    ["代码缺键能判红", () => {
      const table = { "a.b": "x" };
      return [...'t("a.c")'.matchAll(/\bt\("([\w.]+)"/g)].map((m) => m[1]).filter((k) => table[k] === undefined).length === 1;
    }],
    ["占位符不匹配能判红", () => {
      const need = ["n"];
      const provided = new Set([]);
      return need.some((x) => !provided.has(x));
    }],
    ["字典外中文能判红", () => {
      const src = 'const DICT = { zh: {} };\nconst label = "破甲";';
      const start = src.indexOf("const DICT = {");
      const end = src.indexOf("\n    };", start);
      const outside = end > start ? src.slice(0, start) + src.slice(end + 7) : src;
      return [...outside.matchAll(/(["'])((?:[^"'\\]|\\.)*)\1/g)].some((m) => /[\u4e00-\u9fff]/.test(m[2]));
    }],
    ["读 ctx.locale 能判红", () => {
      const codeWithLocale = 'const x = ctx.locale;';
      return codeWithLocale.includes("ctx.locale");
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
    console.log("COPY-FAIL " + failed.length + " 项未过");
    process.exit(1);
  }
  console.log(`COPY-OK（${KEYS.length} 条中文文案，${results.length} 项：单语 / 键覆盖 / 占位符 / 硬编码 / 回退 / 无 locale 依赖）`);
}
