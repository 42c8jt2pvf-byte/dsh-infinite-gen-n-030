#!/usr/bin/env node
// 宿主兼容性判据：把插件对 DSH 的每个外部契约逐项核对，每条都能指到磁盘/asar 的真实位置。
// 目的：把「跑起来看着正常、其实某个服务没接上」这类静默降级变成红灯。
//
// 依赖：仅 node 内置模块 + 本地 bundle/ 与 profile/ 实物。
// 用法：
//   node test/host-compat.mjs              跑全部判据
//   node test/host-compat.mjs --self-test  判据自检（每条用一个坏样本证明它会红）
//   node test/host-compat.mjs --verbose    每项打证据行
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const ASAR = process.env.ARMOR2_ASAR || "C:/DDDD/app/deepseek/resources/app.asar";
const DSH_HOME = process.env.DSH_HOME || "C:/DDDD/app/DSH-data/dsh-home";
const PROFILE = join(DSH_HOME, "profiles/desktop");
const VERBOSE = process.argv.includes("--verbose");
const SELF_TEST = process.argv.includes("--self-test");

const failures = [];
const notes = [];
function check(name, ok, evidence) {
  if (!ok) failures.push({ name, evidence });
  notes.push(`${ok ? "ok  " : "FAIL"}  ${name}${VERBOSE && evidence ? `  — ${evidence}` : ""}`);
  return ok;
}

/* ---------- asar 读取（8 字节头 + JSON 目录 + 拼接数据） ---------- */
function openAsar(file) {
  const buf = readFileSync(file);
  const jsonSize = buf.readUInt32LE(12);
  const header = JSON.parse(buf.subarray(16, 16 + jsonSize).toString("utf8"));
  const dataStart = 8 + buf.readUInt32LE(4);
  return { buf, header, dataStart };
}
function* walkAsar(node, prefix = "") {
  for (const [name, entry] of Object.entries(node.files || {})) {
    const p = prefix ? `${prefix}/${name}` : name;
    if (entry.files) yield* walkAsar(entry, p);
    else yield { path: p, offset: entry.offset, size: entry.size, unpacked: !!entry.unpacked };
  }
}
function asarRead(asar, path) {
  for (const f of walkAsar(asar.header)) {
    if (f.path !== path) continue;
    if (f.unpacked) return null;
    return asar.buf.subarray(asar.dataStart + Number(f.offset), asar.dataStart + Number(f.offset) + f.size).toString("utf8");
  }
  return null;
}
function asarHas(asar, path) {
  for (const f of walkAsar(asar.header)) if (f.path === path) return true;
  return false;
}
function asarPackageDirs(asar) {
  const dirs = new Set();
  for (const f of walkAsar(asar.header)) {
    const m = f.path.match(/^dsh\/node_modules\/((?:@[^/]+\/)?[^/]+)\/package\.json$/);
    if (m) dirs.add(m[1]);
  }
  return dirs;
}

/* ---------- 本地实物读取 ---------- */
function readLocal(p) {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return null;
  }
}

/* ---------- 判据主体 ---------- */
function run() {
  let asar;
  try {
    asar = openAsar(ASAR);
    check("宿主 app.asar 可解析", true, `${ASAR} ${asar.buf.length} B`);
  } catch (error) {
    check("宿主 app.asar 可解析", false, String((error && error.message) || error));
    return; // 后面全部依赖 asar
  }

  /* 1. 服务名：插件按名字取服务，名字错就永远拿不到 */
  const commandsSrc = asarRead(asar, "dsh/node_modules/@deepseek-ai/dsh-commands/lib/index.js") || "";
  check(
    "commands 服务名仍是 \"commands\"",
    /const name = "commands"/.test(commandsSrc),
    "dsh-commands/lib/index.js",
  );
  check(
    "commands 暴露 register()",
    /register\s*\(/.test(commandsSrc),
    "dsh-commands/lib/index.js",
  );

  /* 2. persona prefix：我们用空串清掉宿主默认人格，schema 必须容许空串 */
  const personaSrc = asarRead(asar, "dsh/node_modules/@deepseek-ai/dsh-persona/lib/index.js") || "";
  check(
    "persona.prefix 类型是 string（空串合法）",
    /prefix:\s*z\.string\(\)/.test(personaSrc),
    "dsh-persona/lib/index.js",
  );
  check(
    "persona 把 prefix 当 section 文本用",
    /text:\s*config\.prefix/.test(personaSrc),
    "dsh-persona/lib/index.js",
  );

  /* 3. systemPrompt 的三个方法：section / context / getContextOrder 缺一即降级 */
  const spFiles = [
    "dsh/node_modules/@deepseek-ai/dsh-system-prompt/lib/index.js",
    "dsh/node_modules/@deepseek-ai/dsh-system-prompt/lib/service.js",
  ];
  let spSrc = "";
  for (const f of spFiles) {
    const body = asarRead(asar, f);
    if (body) spSrc += body;
  }
  check("systemPrompt 包在宿主里存在", spSrc.length > 0, spFiles.join(" | "));
  for (const method of ["section", "context", "getContextOrder"]) {
    check(`systemPrompt.${method} 可调用`, new RegExp(`\\b${method}\\s*[(:]`).test(spSrc), "dsh-system-prompt");
  }

  /* 4. webServer.register：/armor2/* 路由靠它（包名是 dsh-host-webserver，服务名由 Service 子类名推出） */
  const webSrc = asarRead(asar, "dsh/node_modules/@deepseek-ai/dsh-host-webserver/lib/index.js") || "";
  check("webServer 包在宿主里存在", webSrc.length > 0, "dsh-host-webserver/lib/index.js");
  check(
    "webServer 是 cordis Service 子类（服务名 = webServer）",
    /class\s+WebServer\s+extends\s+Service|WebServer\s*=\s*class\s+extends\s+Service/.test(webSrc),
    "lib/index.js:301",
  );
  check("webServer 暴露 register(route)", /register\(route\)/.test(webSrc), "lib/index.js:378");

  /* 5. 我 patch 里点名的每个包，宿主 node_modules 里都得有（@local 除外） */
  const myPatch = readLocal(join(ROOT, "bundle/cordis.patch.yml")) || "";
  check("bundle/cordis.patch.yml 可读", myPatch.length > 0, `${myPatch.length} B`);
  const names = [...myPatch.matchAll(/name:\s*'([^']+)'/g)].map((m) => m[1])
    .concat([...myPatch.matchAll(/name:\s*"([^"]+)"/g)].map((m) => m[1]))
    .filter((n) => !n.startsWith("@local/") && n !== "cordis:group");
  // 子路径导出（如 dsh-plugin-manager/tools）与包目录同名，比对时取包名
  const pkgOf = (n) => (n.startsWith("@") ? n.split("/").slice(0, 2).join("/") : n.split("/")[0]);
  const pkgDirs = asarPackageDirs(asar);
  const missing = [...new Set(names.map(pkgOf))].filter((n) => !pkgDirs.has(n));
  check(
    "patch 点名的宿主包全部存在",
    missing.length === 0,
    missing.length ? `缺: ${missing.join(", ")}` : `${new Set(names).size} 个唯一包`,
  );

  /* 6. 预设 plugins 列表与宿主 standard 逐 id 一致（不一致预设会被判 BROKEN / 缺工具） */
  const hostStandard = asarRead(asar, "dsh/node_modules/@deepseek-ai/dsh-web-app/presets/standard.patch.yml") || "";
  check("宿主 standard 预设可读", hostStandard.length > 0, "dsh-web-app/presets/standard.patch.yml");
  // 预设 config.plugins 的子项在 YAML 里缩进 10 个空格；顶层 insert 项是 4 个。
  const idsOf = (text) => [...text.matchAll(/^ {10}- id:\s*([A-Za-z0-9._-]+)\s*$/gm)].map((m) => m[1]);
  const hostIds = idsOf(hostStandard);
  const mineIds = idsOf(myPatch);
  // 只比宿主 standard 的顶层顺序：我的列表必须完整包含 host 的每一项，且顺序一致
  const seqOk = hostIds.every((id, i) => mineIds[i] === id);
  const extra = mineIds.filter((id) => !hostIds.includes(id));
  check(
    "预设插件序列与宿主 standard 逐位一致",
    seqOk,
    seqOk ? `宿主 ${hostIds.length} 项逐位对齐，额外 ${extra.join(",") || "无"}` : `首个分歧位 ${hostIds.findIndex((id, i) => mineIds[i] !== id)}`,
  );
  check(
    "额外项只有 armor-core",
    extra.length === 1 && extra[0] === "armor-core",
    `额外: ${extra.join(",") || "无"}`,
  );

  /* 7. bundle 必须挂在 profile 的 dsh.profile.bundles 里，否则自带 patch 不会被应用 */
  const profilePkg = readLocal(join(PROFILE, "package.json")) || "";
  check("profile package.json 可读", profilePkg.length > 0, PROFILE);
  let bundles = [];
  try {
    bundles = (JSON.parse(profilePkg).dsh?.profile?.bundles) || [];
  } catch {
    /* 下面判定会红 */
  }
  check(
    "@local/dsh-infinite-gen-n 在 profile bundles 里",
    bundles.includes("@local/dsh-infinite-gen-n"),
    `bundles ${bundles.length} 项`,
  );

  /* 8-11. 插件自身回归护栏：这三条是 052 之后被实测暴露的静默降级点 */
  const idx = readLocal(join(ROOT, "bundle/index.js")) || "";
  check("bundle/index.js 可读", idx.length > 0, `${idx.length} B`);

  const bootAt = idx.indexOf('audit("boot"');
  const create = idx.indexOf("function applyHost");
  const scopeInApply = idx.indexOf("refreshScope(config);", create);
  check(
    "boot 审计在 refreshScope 之后（scope 不再写默认值）",
    bootAt > 0 && scopeInApply > 0 && scopeInApply < bootAt,
    `applyHost#${create} refreshScope#${scopeInApply} boot#${bootAt}`,
  );
  check(
    "scaffold 通道只记一次（channelReported 守卫）",
    /scaffold-channel-unavailable/.test(idx) && /channelReported/.test(idx),
    "state.scaffold.channelReported",
  );
  check(
    "registerArmorCommand 有二次等待（commands 晚到不再静默）",
    /function registerArmorCommand\(ctx, retried = false\)/.test(idx) &&
      /ctx\.inject\(\["commands"\], \(\) => registerArmorCommand\(ctx, true\)\)/.test(idx),
    "retry via ctx.inject",
  );
  check(
    "state 暴露 commands 注册结果与 scaffold 计数",
    /commands: \{ registered: false/.test(idx) && /scaffold: \{ queued: 0, channelReported: false \}/.test(idx),
    "state.commands / state.scaffold",
  );

  /* 12. REVISION 与 package.json 版本都要在，且 REVISION 不是空串 */
  const pkg = readLocal(join(ROOT, "bundle/package.json")) || "";
  check("bundle/package.json 可读", pkg.length > 0, `${pkg.length} B`);
  const rev = (idx.match(/const REVISION = "([^"]*)"/) || [])[1];
  check("REVISION 已更新且非空", typeof rev === "string" && rev.length >= 20, rev || "缺失");
}

/* ---------- 自检：每条判据用一个坏样本证明它会红 ---------- */
function selfTest() {
  const cases = [
    ["服务名改动被识别", () => /const name = "commands"/.test('const name = "cmd"') === false],
    ["空 prefix 判据会红", () => /prefix:\s*z\.string\(\)/.test("prefix: z.number()") === false],
    ["序列对账会红", () => {
      const host = ["a", "b", "c"];
      const mine = ["a", "c", "b"];
      return host.every((id, i) => mine[i] === id) === false;
    }],
    ["boot 顺序判据会红", () => {
      const src = 'audit("boot");refreshScope(config);';
      const bootAt = src.indexOf('audit("boot"');
      const scopeAt = src.indexOf("refreshScope(config);");
      return scopeAt < bootAt === false;
    }],
    ["retry 判据会红", () => /registerArmorCommand\(ctx, retried = false\)/.test("function registerArmorCommand(ctx)") === false],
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
  console.log(`\n${ok}/${cases.length} 判据自洽${ok === cases.length ? "" : "（自检失败：判据本身不可信）"}`);
  process.exit(ok === cases.length ? 0 : 1);
}

if (SELF_TEST) selfTest();
else {
  run();
  for (const line of notes) console.log(line);
  if (failures.length) {
    console.log(`\nHOST-COMPAT-FAIL（${failures.length} 项）`);
    for (const f of failures) console.log(`✗  ${f.name}${f.evidence ? ` — ${f.evidence}` : ""}`);
    process.exit(1);
  }
  console.log(`\nHOST-COMPAT-OK（${notes.length} 条契约与宿主实物一致）`);
}
