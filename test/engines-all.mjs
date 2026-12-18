#!/usr/bin/env node
/**
 * engines.dsh 一宿主一版本判据。
 *
 * 约定（v3.13.0 起）：**一个 DSH 版本对应一个插件版本**。
 * engines.dsh 写精确版本串（如 "0.3.0-rc.4"），不是区间、不是通配。
 * 宿主换版本时装载器直接以 incompatible-version 拒绝，而不是「装上了但功能少一块」。
 * 不再维护跨版本兼容声明，多余版本一律删除。
 *
 * 判据：
 *   1 engines.dsh 是精确版本串（无 * / > < = ^ ~ x || 空格）
 *   2 该串自满足（semver.satisfies(engines, engines, {includePrerelease:true})）
 *   3 除它自己以外，所有探测版本都**不**满足 —— 证明范围没有漏宽
 *   4 dsh.compat.policy === "one-dsh-version"
 *   5 dsh.compat.tested 恰好 1 条，且等于 engines.dsh
 *   6 engines.dsh 等于宿主实物版本（从 app.asar 的 dsh-base 读），声明钉在实测上
 *   7 非空串（宿主 satisfies 前置 range.trim() !== ""）
 *
 * 反向验证内建：--self-test 用 6 组假 manifest 断言判据两个方向都会响
 * （该红的红：通配 / 区间 / tested 多条 / policy 旧值 / 与宿主不符）。
 *
 * 用法：
 *   node test/engines-all.mjs
 *   node test/engines-all.mjs --self-test
 *   ARMOR2_DSH_ASAR=<path> node test/engines-all.mjs
 */

import { readFileSync, existsSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const BUNDLE = fileURLToPath(new URL("../bundle/", import.meta.url));
const ASAR = process.env.ARMOR2_DSH_ASAR || "C:\\DDDD\\app\\deepseek\\resources\\app.asar";

/** 探测版本：低于目标线的、rc 线全体、正式版、未来版。 */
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

/** 精确版本串：x.y.z 或 x.y.z-<prerelease>，不含任何范围语法。 */
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** 宿主实物版本：app.asar 里 dsh-base 的 package.json。每次真读，不走缓存。 */
async function readHostVersion() {
  try {
    const { readAsarPackages, readAsarFile } = await import(
      pathToFileURL(path.join(BUNDLE, "..", "tools", "asar-index.mjs")).href
    );
    const { files } = await readAsarPackages(ASAR);
    const stack = [{ node: { files }, prefix: "" }];
    let hit = null;
    while (stack.length && !hit) {
      const { node, prefix } = stack.pop();
      for (const [k, c] of Object.entries(node.files || {})) {
        const q = prefix + "/" + k;
        if (c.files) stack.push({ node: c, prefix: q });
        else if (q === "/dsh/node_modules/@deepseek-ai/dsh-base/package.json") hit = { path: q, size: c.size, offset: c.offset };
      }
    }
    if (!hit) return null;
    const raw = await readAsarFile(hit, ASAR);
    const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw);
    return JSON.parse(text).version || null;
  } catch {
    return null;
  }
}

/** 从宿主 asar 里提取 semver 与宿主版本（带 mtime 缓存）。 */
async function loadHostSemver() {
  if (!existsSync(ASAR)) return { ok: false, why: "宿主 asar 不存在：" + ASAR };
  const cacheKey = String(statSync(ASAR).mtimeMs).replace(/\D/g, "");
  const cacheDir = path.join(tmpdir(), "armor2-semver-" + cacheKey);
  const entry = path.join(cacheDir, "index.js");
  if (existsSync(entry)) {
    try {
      const req = createRequire(entry);
      return { ok: true, semver: req(entry), hostVersion: await readHostVersion() };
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
    return { ok: true, semver: req(entry), hostVersion: await readHostVersion() };
  } catch (e) {
    return { ok: false, why: "提取 semver 失败：" + e.message };
  }
}

/** 纯函数判据：给 manifest、semver、宿主版本，返回失败项。self-test 直接喂假 manifest。 */
function audit(manifest, semver, hostVersion) {
  const fails = [];
  const engines = manifest.engines && manifest.engines.dsh;

  if (typeof engines !== "string") {
    fails.push("engines.dsh 不是字符串（宿主会抛 Plugin manifest engines.dsh must be a string）");
    return fails;
  }
  if (engines.trim() === "") {
    fails.push('engines.dsh 是空串：宿主前置 range.trim() !== "" 判 unmet，等于全部拒绝');
    return fails;
  }
  if (!EXACT_VERSION.test(engines.trim())) {
    fails.push(`engines.dsh = "${engines}" 不是精确版本串：一个 DSH 版本只能对应一个插件版本，不写区间/通配`);
  }

  // 自满足 + 其它版本一律不满足（两个方向都要证）
  let selfOk = null;
  try {
    selfOk = semver.satisfies(engines, engines, { includePrerelease: true });
  } catch (e) {
    fails.push(`semver.satisfies("${engines}", "${engines}") 抛错：${e.message}`);
  }
  if (selfOk === false) fails.push(`engines.dsh = "${engines}" 连自己都不满足（宿主会拒绝加载）`);

  for (const v of PROBE_VERSIONS) {
    if (v === engines) continue;
    let ok;
    try {
      ok = semver.satisfies(v, engines, { includePrerelease: true });
    } catch (e) {
      fails.push(`semver.satisfies("${v}", "${engines}") 抛错：${e.message}`);
      continue;
    }
    if (ok) fails.push(`DSH ${v} 也满足 "${engines}"：范围漏宽，做不到一宿主一版本`);
  }

  const compat = manifest.dsh && manifest.dsh.compat;
  if (!compat || compat.policy !== "one-dsh-version") {
    fails.push('dsh.compat.policy 不是 "one-dsh-version"');
  }
  if (!compat || !Array.isArray(compat.tested)) {
    fails.push("dsh.compat.tested 不是数组");
  } else if (compat.tested.length !== 1) {
    fails.push("dsh.compat.tested 必须恰好 1 条（实测的宿主版本），实际 " + compat.tested.length + " 条：" + compat.tested.join(","));
  } else if (compat.tested[0] !== engines) {
    fails.push('dsh.compat.tested[0] = "' + compat.tested[0] + '" 与 engines.dsh = "' + engines + '" 不一致');
  }

  if (!hostVersion) {
    fails.push("读不到宿主实物版本（app.asar 里的 dsh-base），声明无法钉到实测");
  } else if (hostVersion !== engines) {
    fails.push(`engines.dsh = "${engines}" 与宿主实物 ${hostVersion} 不符：要么升级声明，要么别装`);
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
  const target = base.engines.dsh;
  const mk = (engines, policy, tested) => ({
    ...base,
    engines: { dsh: engines },
    dsh: { ...base.dsh, compat: { policy, tested } },
  });
  const cases = [
    { name: `精确 "${target}" + tested 1 条 + policy 正确`, want: 0, m: mk(target, "one-dsh-version", [target]), host: target },
    { name: '"*" 通配', want: 1, m: mk("*", "one-dsh-version", [target]), host: target },
    { name: '">=0.3.0-rc.2" 区间', want: 1, m: mk(">=0.3.0-rc.2", "one-dsh-version", [target]), host: target },
    { name: "tested 写成 5 条", want: 1, m: mk(target, "one-dsh-version", PROBE_VERSIONS.slice(0, 5)), host: target },
    { name: 'policy 还是 "all-dsh-versions"', want: 1, m: mk(target, "all-dsh-versions", [target]), host: target },
    { name: "与宿主实物不符（声明 rc.4 / 宿主 rc.3）", want: 1, m: mk(target, "one-dsh-version", [target]), host: "0.3.0-rc.3" },
  ];
  let bad = 0;
  for (const c of cases) {
    const fails = audit(c.m, semver, c.host);
    const ok = c.want === 0 ? fails.length === 0 : fails.length > 0;
    if (!ok) bad++;
    console.log(`  ${ok ? "✓" : "✗"}  ${c.name}：失败 ${fails.length} 项（期望${c.want === 0 ? "零失败" : "非零"}）${fails.length ? " · " + fails[0] : ""}`);
  }
  if (bad) {
    console.error(`\nENGINES-SELFTEST-FAIL（${bad}/${cases.length} 项判据不自洽）`);
    process.exit(1);
  }
  console.log(`\nENGINES-SELFTEST-OK（${cases.length} 项：该红的红，该绿的绿）`);
  process.exit(0);
}

const manifest = JSON.parse(readFileSync(path.join(BUNDLE, "package.json"), "utf8"));
const hostSemver = await loadHostSemver();
if (!hostSemver.ok) {
  console.error("  ✗  " + hostSemver.why);
  console.error("\nENGINES-FAIL（拿不到宿主 semver，无法验证一宿主一版本）");
  process.exit(1);
}

const fails = audit(manifest, hostSemver.semver, hostSemver.hostVersion);
console.log(`engines.dsh = "${manifest.engines && manifest.engines.dsh}"`);
console.log(`宿主实物    ${hostSemver.hostVersion || "（读不到）"}`);
console.log(`探测版本    ${PROBE_VERSIONS.join(" ")}\n`);

if (fails.length) {
  for (const f of fails) console.error("  ✗  " + f);
  console.error(`\nENGINES-FAIL（${fails.length} 项）`);
  process.exit(1);
}

console.log(
  `ENGINES-OK（钉住 ${manifest.engines.dsh}：自满足，其余 ${PROBE_VERSIONS.length - 1} 个探测版本全部被拒，与宿主实物一致）`,
);
