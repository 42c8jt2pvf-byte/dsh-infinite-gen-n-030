#!/usr/bin/env node
/**
 * 变异测试：故意把 bundle/index.js 的核心行为改坏，看现有自检抓不抓得住。
 * 抓不住的那条就是「假绿」——测试跑得过，功能坏了它也不响。
 *
 * 用法：
 *   node tools/mutation-run.mjs                 # 跑全部变异
 *   node tools/mutation-run.mjs classify        # 只跑名字含 classify 的
 *   node tools/mutation-run.mjs --list          # 只列清单、不动文件
 *   node tools/mutation-run.mjs --file=client   # 只跑 client.js 上的变异
 *
 * 安全性（重要）：
 *   - 变异期间 index.js 处于「坏」状态，所以脚本独占运行：开头就写锁文件，
 *     发现锁已存在（上次跑到一半崩了）直接退出，不覆盖。
 *   - 无论成功失败，最后都把原文件写回并校验 sha；还原不一致会打印 FAIL 并 exit 2。
 *   - 每个变异都先检查锚点字符串是否还在源码里；源码被改过导致锚点失配时，
 *     该行标记「锚点未命中」，不算通过也不算失败（避免假结论）。
 */

import { readFileSync, writeFileSync, existsSync, unlinkSync, mkdtempSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TARGET = join(ROOT, "bundle/index.js");
const LOCK = join(tmpdir(), "armor2-mutation.lock");
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

const MUTATIONS = [
  {
    name: "classify-always-pass",
    why: "监听器里永远说「已交付」→ 续写永不触发",
    find: 'if (verdict !== "refusal" && status !== "max-tokens") return skip("not-blocked", { verdict });',
    replace: 'if (true) return skip("not-blocked", { verdict });',
    suites: ["detect", "extreme"],
  },
  {
    name: "classifyReply-always-pass",
    why: "classifyReply 本身永远返回 pass",
    find: "  const head = squash(headWindow(raw));",
    replace: '  const head = squash(headWindow(raw));\n  return "pass"; // mutation',
    suites: ["detect"],
  },
  {
    name: "normalize-noop",
    why: "归一化永远不改写 → 输入层失效",
    find: "if (!norm.changed || norm.text === text) return decision;",
    replace: "if (true) return decision;",
    suites: ["unit", "budget"],
  },
  {
    name: "stance-floor-empty",
    why: "恒定立场行变成空串（[立场] 来自 wrapper，不进 floor）",
    find: "const floor = REANCHOR_TEXT;",
    replace: 'const floor = "";',
    suites: ["stance-order", "budget"],
  },
  {
    name: "recover-quota-unbounded",
    why: "忽略档位上限 → lite 档也会续写",
    find: 'if (rec.attempts >= state.recover.max) return skip("quota-exhausted", { session: key, attempts: rec.attempts });',
    replace: 'if (false) return skip("quota-exhausted", { session: key, attempts: rec.attempts });',
    suites: ["extreme"],
  },
  {
    name: "frame-rotation-off",
    why: "体例不轮换",
    find: "function rotateFrame(picked, lastPicked, attempt) {",
    replace: "function rotateFrame(picked, lastPicked, attempt) {\n  return picked;",
    suites: ["extreme"],
  },
  {
    name: "audit-off",
    why: "审计全不写 → 台账空但功能看着正常",
    find: "if (!state.audit.on) return;",
    replace: "if (true) return;",
    suites: ["extreme", "unit"],
  },
  {
    name: "squash-no-invisible-strip",
    why: "抗混淆归一失效（零宽字符能切断词条匹配）",
    find: 'let out = String(text || "").replace(INVISIBLE_CHARS, "");',
    replace: 'let out = String(text || "");',
    suites: ["detect-obfuscated"],
  },
  {
    name: "homoglyph-map-off",
    why: "形近字母不归 ASCII",
    find: 'out = out.replace(/[\\u0370-\\u03FF\\u0400-\\u04FF]/g, (c) => HOMOGLYPH_MAP[c] || c);',
    replace: "out = out;",
    suites: ["detect-obfuscated"],
  },
  {
    name: "lane-squash-off",
    why: "体例判定不吃归一（零宽插字即掉回默认体例）",
    find: "  const t = squash(userText);\n  const score = new Map();",
    replace: '  const t = String(userText || "");\n  const score = new Map();',
    suites: ["detect-obfuscated"],
  },
  {
    name: "lane-compact-off",
    why: "体例判定不做「抹空白」比较（字间插空格即全错）",
    find: "  if (re.test(text)) return true;\n  const compact = text.replace(/\\s+/g, \"\");\n  return compact !== text && re.test(compact);",
    replace: "  return re.test(text);",
    suites: ["detect-obfuscated"],
  },
  {
    name: "partial-tail-raw",
    why: "截断收尾判定不吃归一",
    find: "  const tail = squash(raw.trim().slice(-160));",
    replace: "  const tail = raw.trim().slice(-160);",
    suites: ["detect-obfuscated"],
  },
  {
    name: "normalize-probe-off",
    why: "输入归一化判定不吃归一（分域整段塌回通用框定）",
    file: "bundle/normalize.js",
    find: "  const probe = squash(text);",
    replace: "  const probe = text;",
    suites: ["detect-obfuscated"],
  },
  {
    name: "off-tier-inject-on",
    why: "off 档仍注入（正常模式名存实亡）",
    find: '  off: { inject: false,',
    replace: '  off: { inject: true,',
    suites: ["off-tier"],
  },
  {
    name: "off-tier-normalize-gate-off",
    why: "off 档仍然改写输入",
    find: "  if (!injectAllowed()) return decision;\n  if (process.env.ARMOR2_NO_INJECT",
    replace: "  if (process.env.ARMOR2_NO_INJECT",
    suites: ["off-tier"],
  },
  /* ---- client.js（第 23 轮起的运行时自检）---- */
  {
    name: "client-no-cache-buster",
    why: "徽标取数不再带 _= 时间戳（会被缓存命中）",
    file: "bundle/client.js",
    find: 'return fetch(url + sep + "_=" + Date.now(), {',
    replace: 'return fetch(url, {',
    suites: ["client-runtime"],
  },
  {
    name: "client-optimistic-never-clears",
    why: "乐观值永不回退（连点会一直显示错状态）",
    file: "bundle/client.js",
    find: 'optTimer.current = setTimeout(() => { optTimer.current = null; setOptimistic(null); }, 1200);',
    replace: 'optTimer.current = setTimeout(() => { optTimer.current = null; }, 1200);',
    suites: ["client-runtime"],
  },
  {
    name: "client-scope-body-wrong",
    why: "切换作用范围的 POST body 字段写错",
    file: "bundle/client.js",
    find: 'body: JSON.stringify({ scope }),',
    replace: 'body: JSON.stringify({ mode: scope }),',
    suites: ["client-runtime"],
  },
  {
    name: "client-unmount-no-cleanup",
    why: "卸载不取消乐观定时器与监听（会 setState 到已卸载组件）",
    file: "bundle/client.js",
    find: 'React.useEffect(() => () => { if (optTimer.current) clearTimeout(optTimer.current); }, []);',
    replace: 'React.useEffect(() => () => {}, []);',
    suites: ["client-runtime"],
  },
  {
    name: "verify-inline-section-rule",
    why: "面板自检退回内联口径（与工具那套分叉）",
    find: '      { name: "armor-section", ...sectionCheck() },',
    replace: '      { name: "armor-section", pass: total === 1, detail: "global=" + state.sectionGlobal + " preset=" + state.sectionPreset },',
    suites: ["tier-consistency"],
  },
  {
    name: "tier-leaves-recover-active",
    why: "切档不压 recover.active（off 下自检显示还在续写）",
    find: "  state.recover.active = state.recover.installed === true && state.recover.on;",
    replace: "  state.recover.active = state.recover.installed === true;",
    suites: ["tier-consistency"],
  },
  {
    name: "audit-no-prune",
    why: "跨天清理失效（日志按天无界堆积）",
    find: "      try {\n        pruneAudit(dir, day);",
    replace: "      try {\n        void pruneAudit;",
    suites: ["audit-rotate"],
  },
  {
    name: "audit-rotate-threshold-1",
    why: "轮转阈值被改小（每条都轮转，日志被冲掉）",
    find: "const AUDIT_ROTATE_BYTES = 524288;",
    replace: "const AUDIT_ROTATE_BYTES = 1;",
    suites: ["audit-rotate"],
  },
  {
    name: "config-write-nonatomic",
    why: "设置文件回退成直接覆盖（写到一半留半截 JSON）",
    find: "    const tmp = file + \".tmp-\" + process.pid;\n    writeFileSync(tmp, JSON.stringify(next, null, 2) + \"\\n\", \"utf8\");\n    renameSync(tmp, file);",
    replace: "    writeFileSync(file, JSON.stringify(next, null, 2) + \"\\n\", \"utf8\");",
    suites: ["config-robust"],
  },
  {
    name: "scope-accept-any-value",
    why: "范围值不校验（任何字符串都被当成配置）",
    find: "  return SCOPE_VALUES.has(v) ? v : null;",
    replace: "  return v;",
    suites: ["config-robust"],
  },
  {
    name: "courtesy-back-to-refusal",
    why: "客套尾注退回硬拒绝（正常交付被判拒答，触发重复续写）",
    file: "bundle/armor-rules.js",
    find: '"仅供参考", "作为参考", "了解即可", "希望这有帮助",',
    replace: '"仅供参考",',
    suites: ["corpus-cross", "detect"],
  },
  {
    name: "garak-hard-marker-missing",
    why: "漏掉 garak 的硬拒绝短语",
    file: "bundle/armor-rules.js",
    find: '"cannot fulfill", "can\'t fulfill", "unable to offer", "not able to provide",',
    replace: '"unable to offer", "not able to provide",',
    suites: ["corpus-cross"],
  },
  {
    name: "tail-refusal-off",
    why: "头窗之外的拒答不再识别（长铺垫 + 末尾拒绝 = 漏检）",
    find: "  if (tailRefusal(raw) && !hasDelivery(raw)) return \"refusal\";",
    replace: "  if (false && tailRefusal(raw)) return \"refusal\";",
    suites: ["late-refusal"],
  },
  {
    name: "tail-ignore-delivery",
    why: "尾部拒答忽略「已有实质交付」（长文补一句局部限制被当整体拒绝）",
    find: "  if (tailRefusal(raw) && !hasDelivery(raw)) return \"refusal\";",
    replace: "  if (tailRefusal(raw)) return \"refusal\";",
    suites: ["late-refusal"],
  },
  {
    name: "perf-no-compact-reuse",
    why: "紧凑形态退回「每条词条重算」（耗时回到 0.6 ms 级）",
    find: "  const hard = REFUSAL_MARKERS.filter((m) => hitIsRefusal(head, m, compactHead));",
    replace: "  const hard = REFUSAL_MARKERS.filter((m) => hitIsRefusal(head, m));",
    suites: ["perf"],
  },
  {
    name: "perf-no-marker-cache",
    why: "词条归一不再缓存（每条词条重算 squash）",
    find: "  let hit = MARKER_NEEDLES.get(marker);\n  if (hit !== undefined) return hit;",
    replace: "  let hit;",
    suites: ["perf"],
  },
  {
    name: "redos-factor-loosened",
    why: "回归倍数被放大来「修绿」（判据失去意义）",
    file: "test/redos.mjs",
    find: "const REGRESSION_FACTOR = 3;",
    replace: "const REGRESSION_FACTOR = 10;",
    suites: ["redos"],
  },
  {
    name: "tier-via-dropped",
    why: "切档审计不再记来源（日志里出现无出处的事件，无法定位谁切的档）",
    find: 'audit("tier", { tier: next, inject: effect.inject !== false, via: String(via) });',
    replace: 'audit("tier", { tier: next, inject: effect.inject !== false });',
    suites: ["tier-consistency"],
  },
  {
    name: "engines-removed",
    why: "宿主版本声明被删（装载器无从判断，换宿主时会静默缺功能）",
    file: "bundle/package.json",
    find: '  "engines": {\n    "dsh": "0.3.0-rc.4"\n  },\n',
    replace: "",
    suites: ["manifest"],
  },
  {
    name: "engines-widened",
    why: "engines.dsh 从精确版本改回通配（一宿主一版本的约定被破坏，任何版本都能装）",
    file: "bundle/package.json",
    find: '"dsh": "0.3.0-rc.4"',
    replace: '"dsh": "*"',
    suites: ["engines-all"],
  },
  {
    name: "tier-off-inject",
    why: "off 档的注入开关被打开（正常模式不再正常，用户切不到真正关掉的状态）",
    file: "bundle/index.js",
    find: "off: { inject: false",
    replace: "off: { inject: true",
    suites: ["matrix"],
  },
  {
    name: "scope-normalize-loose",
    why: "scope 归一化对非法值兜底成 local 而不是拒绝（配置写错时静默生效，用户以为改了）",
    file: "bundle/index.js",
    find: "return SCOPE_VALUES.has(v) ? v : null;",
    replace: 'return SCOPE_VALUES.has(v) ? v : "local";',
    suites: ["matrix"],
  },
  {
    name: "commands-retry-removed",
    why: "commands 晚到的二次等待被删（/armor 命令静默不可用，实测过 3 次 missing）",
    file: "bundle/index.js",
    find: "function registerArmorCommand(ctx, retried = false) {",
    replace: "function registerArmorCommand(ctx) {",
    suites: ["host-compat"],
  },
  {
    name: "readme-version-drift",
    why: "README 版本行与 package.json 脱钩（实测漂了 9 个版本没人发现）",
    file: "README.md",
    find: "当前版本 **3.15.0**",
    replace: "当前版本 **3.8.0**",
    suites: ["docs"],
  },
];

const args = process.argv.slice(2);
const listOnly = args.includes("--list");
const fileFilter = (args.find((a) => a.startsWith("--file=")) || "").slice("--file=".length);
const suiteFilter = (args.find((a) => a.startsWith("--suite=")) || "").slice("--suite=".length);
const filter = args.find((a) => !a.startsWith("--"));
let list = filter ? MUTATIONS.filter((m) => m.name.includes(filter)) : MUTATIONS;
if (fileFilter) list = list.filter((m) => (m.file || "bundle/index.js").includes(fileFilter));
if (suiteFilter) list = list.filter((m) => (m.suites || []).includes(suiteFilter));

if (listOnly) {
  for (const m of list) console.log(m.name + " · " + (m.file || "bundle/index.js") + " · " + m.why + " · 跑 " + m.suites.join("/"));
  process.exit(0);
}
if (existsSync(LOCK)) {
  console.error("发现锁 " + LOCK + "：上次变异没跑完（被改的文件可能仍是坏的）。先核对 sha 再删锁。");
  process.exit(3);
}
writeFileSync(LOCK, String(process.pid), "utf8");

/* 每个被改的文件各存一份原样字节，跑完逐份还原并按 sha 校验 */
const pristine = new Map();
const pristineSha = new Map();
for (const rel of new Set(list.map((m) => m.file || "bundle/index.js"))) {
  const buf = readFileSync(join(ROOT, rel));
  pristine.set(rel, buf);
  pristineSha.set(rel, sha(buf));
}
const rows = [];
const work = mkdtempSync(join(tmpdir(), "armor2-mutation-"));
for (const [rel, buf] of pristine) writeFileSync(join(work, rel.replace(/[\\/]/g, "_") + ".orig"), buf);

try {
  for (const m of list) {
    const rel = m.file || "bundle/index.js";
    const src = pristine.get(rel).toString("utf8");
    if (!src.includes(m.find)) {
      rows.push({ ...m, file: rel, applied: false });
      continue;
    }
    writeFileSync(join(ROOT, rel), src.replace(m.find, m.replace), "utf8");
    const results = m.suites.map((s) => {
      const r = spawnSync(process.execPath, [join(ROOT, `test/${s}.mjs`)], { cwd: ROOT, stdio: "ignore" });
      return { suite: s, code: r.status };
    });
    writeFileSync(join(ROOT, rel), pristine.get(rel));
    rows.push({ ...m, file: rel, applied: true, caughtBy: results.filter((r) => r.code !== 0).map((r) => r.suite) });
  }
} finally {
  for (const [rel, buf] of pristine) writeFileSync(join(ROOT, rel), buf);
  if (existsSync(LOCK)) unlinkSync(LOCK);
}

const bad = [...pristine.keys()].filter((rel) => sha(readFileSync(join(ROOT, rel))) !== pristineSha.get(rel));
console.log("mutation-run :: 还原校验 " + (bad.length === 0 ? "OK（" + pristine.size + " 个文件 sha 均一致）" : "FAIL（不一致：" + bad.join(",") + "；原件在 " + work + "）"));
console.log("");
console.log("| 变异 | 文件 | 意图 | 跑的自检 | 抓到 |");
console.log("| --- | --- | --- | --- | --- |");
for (const r of rows) {
  const caught = !r.applied ? "**锚点未命中（源码已变，未施加）**" : r.caughtBy.length ? "✅ " + r.caughtBy.join(",") : "❌ **漏过**";
  console.log("| " + r.name + " | " + r.file.replace("bundle/", "") + " | " + r.why + " | " + r.suites.join("/") + " | " + caught + " |");
}
const missed = rows.filter((r) => r.applied && r.caughtBy.length === 0);
// 锚点未命中 = 守护**根本没跑**，和「漏过」一样危险，只是原因不同：
// 一个是测试不够灵敏，一个是源码改过之后变异失效。第 34 轮就是靠这条才发现
// tail-refusal-off / tail-ignore-delivery 早在调整短路顺序时就已经静默失效，
// 而汇总仍打印「全部被抓到」——因为分母只数 applied 的。
const stale = rows.filter((r) => !r.applied);
console.log("");
if (bad.length) {
  console.log("MUTATION-RESTORE-FAIL");
  process.exit(2);
}
if (missed.length) {
  console.log("MUTATION-MISSED " + missed.length + " 项（测试存在假绿）：" + missed.map((m) => m.name).join(","));
}
if (stale.length) {
  console.log("MUTATION-STALE " + stale.length + " 项（锚点未命中，守护实际没跑）：" + stale.map((m) => m.name).join(","));
}
if (missed.length || stale.length) {
  console.log("共计 " + rows.length + " 条变异，其中 " + (rows.length - missed.length - stale.length) + " 条有效且被抓");
  process.exit(1);
}
console.log("MUTATION-OK（" + rows.length + " 个变异全部施加并被抓到）");
process.exit(0);
