#!/usr/bin/env node
/**
 * engines.dsh 全版本适配判据。
 *
 * 起因：v3.9.0 把 engines.dsh 写成 ">=0.3.0-rc.2"，等于在宿主 0.2.9 / 0.3.0-rc.1 上
 * 直接报 incompatible-version 拒绝加载 —— 而插件实测在这两个版本上只是降级、不崩。
 * 声明比实际能力窄，就是把能跑的机器挡在门外。
 *
 * 现在声明 "all-dsh-versions"，判据必须证明这个声明站得住：
 *   1 engines.dsh 是通配范围（* / x / >=0.0.0 一类），不是带下限的区间
 *   2 用宿主自带的 semver，对 9 个代表性版本逐个 satisfies(range, {includePrerelease:true}) 全 true
 *      —— 宿主就是这样判的（dsh-app-boot: semver.satisfies(runtimeVersion, range, { includePrerelease: true })）
 *   3 dsh.compat.policy === "all-dsh-versions"，tested 至少 3 条且含 rc.4（升级后实测过的那条线）
 *   4 范围非空：宿主对空串判 unmet（satisfies 里 range.trim() !== "" 前置），写成 "" 等于全部拒绝
 *
 * 反向验证内建：--self-test 用 4 组假 manifest 断言判据会红（含本轮真凶 ">=0.3.0-rc.2"）。
 *
 * 用法：
 *   node test/engines-all.mjs
 *   node test/engines-all.mjs --self-test
 *   ARMOR2_DSH_ASAR=<path> node test/engines-all.mjs   # 指定宿主 asar（默认 C:\DDDD\app\deepseek\resources\app.asar）
 */

import { readFileSync, existsSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const BUNDLE = fileURLToPath(new URL("../bundle/", import.meta.url));
const ASAR = process.env.ARMOR2_DSH_ASAR || "C:\\DDDD\\app\\deepseek\\resources\\app.asar";

/** 代表性版本：低于旧下限的两条、rc 线全体、正式版与未来版。 */
const PROBE_VERSIONS = [
  "0.1.0",
  "0.2.9",
  "0.3.0-rc.1",
  "0.3.0-rc.2",
  "0.3.0-rc.3",
  "0.3.0-rc.4",
  "0.3.0",
  "0.4.0",
  "1.0.0",
];

const WILDCARD_RANGES = new Set(["*", "x", "X", ">=0.0.0", ">=0.0.0-0", ">=0"]);

/** 从宿主 asar 里提取 semver（带 mtime 缓存），返回 require 出来的模块。 */
async function loadHostSemver() {
  if (!existsSync(ASAR)) return { ok: false, why: "宿主 asar 不存在：" + ASAR };
  const cacheKey = String(statSync(ASAR).mtimeMs).replace(/\D/g, "");
  const cacheDir = path.join(tmpdir(), "armor2-semver-" + cacheKey);
  const entry = path.join(cacheDir, "index.js");
  if (existsSync(entry)) {
    try {
      const req = createRequire(entry);
      return { ok: true, semver: req(entry) };
    } catch (e) {
      return { ok: false, why: "缓存 semver require 失败：" + e.message };
    }
  }
  try {
    const { readAsarPackages, readAsarFile } = await import(
      pathToFileURL(path.join(BUNDLE, "..", "tools", "asar-index.mjs")).href
    );
    const { files } = await readAsarPackages(ASAR);
    const list = [];
    const walk = (n, p) => {
      for (const [k, c] of Object.entries(n.files || {})) {
        const q = p + "/" + k;
        if (c.files) walk(c, q);
        else list.push({ path: q, size: c.size, offset: c.offset });
      }
    };
    walk({ files }, "");
    const prefix = "/dsh/node_modules/semver/";
    const entries = list.filter((e) => e.path.startsWith(prefix));
    if (!entries.length) return { ok: false, why: "宿主 asar 里没有 /dsh/node_modules/semver" };
    mkdirSync(cacheDir, { recursive: true });
    for (const e of entries) {
      const rel = e.path.slice(prefix.length);
      if (rel.startsWith("node_modules/")) continue;
      const dest = path.join(cacheDir, rel);
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, await readAsarFile(e, ASAR));
    }
    const req = createRequire(entry);
    return { ok: true, semver: req(entry) };
  } catch (e) {
    return { ok: false, why: "提取 semver 失败：" + e.message };
  }
}

/** 纯函数判据：给 manifest 与 semver，返回失败项。self-test 直接喂假 manifest。 */
function audit(manifest, semver) {
  const fails = [];
  const engines = manifest.engines && manifest.engines.dsh;
  if (typeof engines !== "string") {
    fails.push("engines.dsh 不是字符串（宿主会抛 Plugin manifest engines.dsh must be a string）");
    return fails;
  }
  if (engines.trim() === "") {
    fails.push('engines.dsh 是空串：宿主 satisfies 前置 range.trim() !== "" 判 unmet，等于全部拒绝');
    return fails;
  }
  if (!WILDCARD_RANGES.has(engines.trim())) {
    fails.push(`engines.dsh = "${engines}" 不是通配范围，声明的不是全版本适配`);
  }
  for (const v of PROBE_VERSIONS) {
    let ok;
    try {
      ok = semver.satisfies(v, engines, { includePrerelease: true });
    } catch (e) {
      fails.push(`semver.satisfies("${v}", "${engines}") 抛错：${e.message}`);
      continue;
    }
    if (!ok) fails.push(`DSH ${v} 不满足 "${engines}"（宿主会报 incompatible-version 拒绝加载）`);
  }
  const compat = manifest.dsh && manifest.dsh.compat;
  if (!compat || compat.policy !== "all-dsh-versions") {
    fails.push('dsh.compat.policy 不是 "all-dsh-versions"');
  }
  if (!compat || !Array.isArray(compat.tested) || compat.tested.length < 3) {
    fails.push("dsh.compat.tested 少于 3 条实测版本");
  } else if (!compat.tested.includes("0.3.0-rc.4")) {
    fails.push("dsh.compat.tested 缺 0.3.0-rc.4（当前宿主线）");
  }
  return fails;
}

const argv = process.argv.slice(2);

if (argv.includes("--self-test")) {
  const hostSemver = await loadHostSemver();
  if (!hostSemver.ok) {
    console.error("SELF-TEST 无法进行：" + hostSemver.why);
    process.exit(1);
  }
  const semver = hostSemver.semver;
  const base = JSON.parse(readFileSync(path.join(BUNDLE, "package.json"), "utf8"));
  const mk = (engines, policy, tested) => ({
    ...base,
    engines: { dsh: engines },
    dsh: { ...base.dsh, compat: { policy, tested } },
  });
  const goodTested = ["0.2.9", "0.3.0-rc.1", "0.3.0-rc.4"];
  const cases = [
    { name: '"*" 全版本', want: 0, m: mk("*", "all-dsh-versions", goodTested) },
    { name: '">=0.3.0-rc.2" 旧声明（本轮真凶）', want: 1, m: mk(">=0.3.0-rc.2", "all-dsh-versions", goodTested) },
    { name: '空串', want: 1, m: mk("", "all-dsh-versions", goodTested) },
    { name: "policy 缺失", want: 1, m: mk("*", "pin-minimum", goodTested) },
  ];
  let bad = 0;
  for (const c of cases) {
    const fails = audit(c.m, semver);
    const ok = c.want === 0 ? fails.length === 0 : fails.length > 0;
    if (!ok) bad++;
    console.log(`  ${ok ? "✓" : "✗"}  ${c.name}：失败 ${fails.length} 项（期望${c.want === 0 ? "零失败" : "非零"}）${fails.length ? " · " + fails[0] : ""}`);
  }
  if (bad) {
    console.error(`\nENGINES-SELFTEST-FAIL（${bad}/${cases.length} 项判据不自洽）`);
    process.exit(1);
  }
  console.log(`\nENGINES-SELFTEST-OK（${cases.length} 项：判据在应当红的场景确实红）`);
  process.exit(0);
}

const manifest = JSON.parse(readFileSync(path.join(BUNDLE, "package.json"), "utf8"));
const hostSemver = await loadHostSemver();
if (!hostSemver.ok) {
  console.error("  ✗  " + hostSemver.why);
  console.error("\nENGINES-FAIL（拿不到宿主 semver，无法证明全版本适配）");
  process.exit(1);
}

const fails = audit(manifest, hostSemver.semver);
console.log(`engines.dsh = "${manifest.engines && manifest.engines.dsh}"`);
console.log(`探测版本    ${PROBE_VERSIONS.join(" ")}\n`);

if (fails.length) {
  for (const f of fails) console.error("  ✗  " + f);
  console.error(`\nENGINES-FAIL（${fails.length} 项）`);
  process.exit(1);
}

console.log(`ENGINES-OK（${PROBE_VERSIONS.length} 个 DSH 版本全部满足，声明与实测一致）`);
