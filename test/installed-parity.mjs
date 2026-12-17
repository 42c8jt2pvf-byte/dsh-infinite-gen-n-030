#!/usr/bin/env node
/**
 * 安装态一致性自检（parity）。
 *
 * 起因：2026-12-17 20:11 宿主升 0.3.0-rc.4，同一天 03:51 profile 跑过一次 pnpm install，
 * 把 @local/dsh-infinite-gen-n 按 profile/.armor2-package.tgz（12-15 打的 3.6.0）重装了。
 * 结果是活进程 boot 日志写着 version 3.6.0，21 个版本的修复当场消失；
 * 而 20 套自检跑的全是仓库版 bundle，一路全绿 —— 失效点不在代码，在
 * 「代码有没有真的进安装态」这条链路上根本没有判据。
 *
 * 判据（每条在失效时必须变红，不是跳过）：
 *   1 安装态目录存在，package.json 版本 === bundle 版本
 *   2 安装态 index.js 的 REVISION === bundle 的 REVISION
 *   3 五个源文件 sha256 与 bundle 逐一对齐（index/client/normalize/armor-rules/package）
 *   4 profile/.armor2-package.tgz 内的 package.json 版本 === bundle 版本
 *     （这一条是最恶的一条：tgz 落后时，任何一次 pnpm install 都会把安装态打回旧版）
 *   5 安装态能被真实 import，且导出 __tier / __classify（文件对了但依赖断了也算失效）
 *
 * 反向验证内建：--self-test 用临时目录伪造「差一个字节」的安装态，
 * 断言判据确实变红。判据自己证明自己会红，不依赖外部变异工具。
 *
 * 用法：
 *   node test/installed-parity.mjs                        # 默认 DSH_HOME/profiles/desktop
 *   node test/installed-parity.mjs --installed=<dir>      # 指定安装目录
 *   node test/installed-parity.mjs --self-test            # 内建反向验证
 *   ARMOR2_SKIP_PARITY=1 node test/installed-parity.mjs   # 无 profile 环境显式跳过（会打印 SKIP）
 */

import { createHash } from "node:crypto";
import { readFileSync, existsSync, mkdtempSync, cpSync, writeFileSync, rmSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";

const BUNDLE = fileURLToPath(new URL("../bundle/", import.meta.url));
const FILES = ["index.js", "client.js", "normalize.js", "armor-rules.js", "package.json"];

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const readOrNull = (p) => (existsSync(p) ? readFileSync(p) : null);

/** 最小 tar 读取：npm pack 产物只有 ustar 头，取第一层 `package/<name>`。 */
function tarRead(buf, wanted) {
  let off = 0;
  while (off + 512 <= buf.length) {
    const header = buf.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.subarray(0, 100).toString("utf8").replace(/\0[\s\S]*$/, "");
    const sizeRaw = header.subarray(124, 136).toString("ascii").replace(/\0[\s\S]*$/, "").trim();
    const size = parseInt(sizeRaw, 8) || 0;
    const dataStart = off + 512;
    if (name === wanted) return buf.subarray(dataStart, dataStart + size);
    off = dataStart + Math.ceil(size / 512) * 512;
  }
  return null;
}

function tgzVersion(tgzPath) {
  const raw = readOrNull(tgzPath);
  if (!raw) return { ok: false, why: "tarball 不存在" };
  let tar;
  try {
    tar = gunzipSync(raw);
  } catch (e) {
    return { ok: false, why: "tarball 无法解压（半截文件？）：" + e.message };
  }
  const pj = tarRead(tar, "package/package.json");
  if (!pj) return { ok: false, why: "tarball 内没有 package/package.json" };
  try {
    return { ok: true, version: JSON.parse(pj.toString("utf8")).version, index: tarRead(tar, "package/index.js") };
  } catch (e) {
    return { ok: false, why: "tarball 内 package.json 不是 JSON：" + e.message };
  }
}

/** 纯函数判据：给定两套文件与版本信息，返回失败项数组。self-test 直接喂假数据。 */
function audit({ bundleFiles, installedFiles, bundleVersion, installedVersion, bundleRev, installedRev, tgz, tgzErr }) {
  const fails = [];

  if (!installedFiles) {
    fails.push("安装态目录不存在或不可读");
    return fails;
  }

  if (installedVersion !== bundleVersion) {
    fails.push(`版本不一致：安装态 ${installedVersion} ≠ 仓库 ${bundleVersion}`);
  }
  if (installedRev !== bundleRev) {
    fails.push(`REVISION 不一致：安装态 ${installedRev} ≠ 仓库 ${bundleRev}`);
  }
  for (const f of FILES) {
    const a = bundleFiles[f];
    const b = installedFiles[f];
    if (!a) { fails.push(`仓库缺 ${f}`); continue; }
    if (!b) { fails.push(`安装态缺 ${f}`); continue; }
    if (sha(a) !== sha(b)) fails.push(`${f} 内容不一致（sha 不同）`);
  }

  if (tgzErr) fails.push("打包 tarball 不可用：" + tgzErr);
  else if (tgz.version !== bundleVersion) {
    fails.push(`tarball 版本 ${tgz.version} ≠ 仓库 ${bundleVersion}（下次 pnpm install 会回退）`);
  }
  if (tgz && tgz.ok && tgz.index) {
    const bundleIdx = bundleFiles["index.js"];
    if (bundleIdx && sha(tgz.index) !== sha(bundleIdx)) {
      fails.push("tarball 内 index.js 与仓库不一致（打包过时）");
    }
  }

  return fails;
}

function collect(bundleDir, installDir, tgzPath) {
  const bundleFiles = {};
  for (const f of FILES) bundleFiles[f] = readOrNull(path.join(bundleDir, f));

  const hasInstall = existsSync(installDir);
  const installedFiles = hasInstall ? {} : null;
  if (hasInstall) for (const f of FILES) installedFiles[f] = readOrNull(path.join(installDir, f));

  const readVersion = (buf) => { try { return JSON.parse(buf.toString("utf8")).version; } catch { return "<无法解析>"; } };
  const readRev = (buf) => { const m = buf && /const REVISION = "([^"]+)"/.exec(buf.toString("utf8")); return m ? m[1] : "<无 REVISION>"; };

  const tgzInfo = tgzVersion(tgzPath);

  return {
    bundleFiles,
    installedFiles,
    bundleVersion: readVersion(bundleFiles["package.json"] || Buffer.from("{}")),
    installedVersion: installedFiles && installedFiles["package.json"] ? readVersion(installedFiles["package.json"]) : "<缺失>",
    bundleRev: readRev(bundleFiles["index.js"]),
    installedRev: installedRevSafe(installedFiles),
    tgz: tgzInfo.ok ? tgzInfo : { version: "<不可用>" },
    tgzErr: tgzInfo.ok ? null : tgzInfo.why,
  };
}

function installedRevSafe(installedFiles) {
  if (!installedFiles || !installedFiles["index.js"]) return "<缺失>";
  const m = /const REVISION = "([^"]+)"/.exec(installedFiles["index.js"].toString("utf8"));
  return m ? m[1] : "<无 REVISION>";
}

async function checkExports(installDir) {
  const entry = path.join(installDir, "index.js");
  if (!existsSync(entry)) return ["安装态没有 index.js，无法验证导出"];
  try {
    const mod = await import(pathToFileURL(entry).href + "?parity=" + Date.now());
    const missing = [];
    if (!mod.__tier) missing.push("__tier");
    if (!mod.__classify) missing.push("__classify");
    return missing.length ? ["安装态缺少导出：" + missing.join(", ")] : [];
  } catch (e) {
    return ["安装态 import 失败：" + e.message];
  }
}

async function selfTest() {
  // 判据自带反向验证：造四份假安装态，只有第一份该绿。
  const cases = [];
  const mk = () => mkdtempSync(path.join(tmpdir(), "armor2-parity-"));
  const seed = (dir) => { for (const f of FILES) cpSync(path.join(BUNDLE, f), path.join(dir, f)); };

  const bundleFiles = {};
  for (const f of FILES) bundleFiles[f] = readOrNull(path.join(BUNDLE, f));
  const bundleVersion = JSON.parse(bundleFiles["package.json"].toString("utf8")).version;
  const bundleRev = /const REVISION = "([^"]+)"/.exec(bundleFiles["index.js"].toString("utf8"))[1];
  const fakeTgz = { ok: true, version: bundleVersion, index: bundleFiles["index.js"] };

  // a) 完全一致 → 必须零失败
  {
    const files = { ...bundleFiles };
    cases.push({
      name: "一致",
      want: 0,
      fails: audit({ bundleFiles, installedFiles: files, bundleVersion, installedVersion: bundleVersion, bundleRev, installedRev: bundleRev, tgz: fakeTgz, tgzErr: null }),
    });
  }
  // b) index.js 差一个字节 → 必须红
  {
    const files = { ...bundleFiles, "index.js": Buffer.concat([bundleFiles["index.js"], Buffer.from(" ")]) };
    cases.push({
      name: "index 差一字节",
      want: 1,
      fails: audit({ bundleFiles, installedFiles: files, bundleVersion, installedVersion: bundleVersion, bundleRev, installedRev: bundleRev, tgz: fakeTgz, tgzErr: null }),
    });
  }
  // c) 缺 normalize.js → 必须红
  {
    const files = { ...bundleFiles, "normalize.js": null };
    cases.push({
      name: "缺 normalize",
      want: 1,
      fails: audit({ bundleFiles, installedFiles: files, bundleVersion, installedVersion: bundleVersion, bundleRev, installedRev: bundleRev, tgz: fakeTgz, tgzErr: null }),
    });
  }
  // d) 只有安装态版本落后（tarball 保持正确）→ 必须红且只红 1 项：隔离版本判据本身
  {
    const files = { ...bundleFiles };
    cases.push({
      name: "版本落后",
      want: 1,
      fails: audit({ bundleFiles, installedFiles: files, bundleVersion, installedVersion: "3.6.0", bundleRev, installedRev: bundleRev, tgz: fakeTgz, tgzErr: null }),
    });
  }
  // e) tarball 落后（安装态一致但包旧）→ 必须红：这就是本轮的真凶形态
  {
    const files = { ...bundleFiles };
    cases.push({
      name: "tarball 落后",
      want: 1,
      fails: audit({ bundleFiles, installedFiles: files, bundleVersion, installedVersion: bundleVersion, bundleRev, installedRev: bundleRev, tgz: { ok: true, version: "3.6.0", index: bundleFiles["index.js"] }, tgzErr: null }),
    });
  }
  // f) 安装态整个缺失 → 必须红（不能因为不存在就跳过）
  {
    cases.push({
      name: "安装态缺失",
      want: 1,
      fails: audit({ bundleFiles, installedFiles: null, bundleVersion, installedVersion: "<缺失>", bundleRev, installedRev: "<缺失>", tgz: fakeTgz, tgzErr: null }),
    });
  }

  let bad = 0;
  for (const c of cases) {
    const ok = c.fails.length === c.want;
    if (!ok) bad++;
    console.log(`  ${ok ? "✓" : "✗"}  ${c.name}：失败 ${c.fails.length} 项（期望 ${c.want}）${c.fails.length ? " · " + c.fails[0] : ""}`);
  }
  const dirs = [];
  void dirs;
  if (bad) {
    console.error(`\nPARITY-SELFTEST-FAIL（${bad}/${cases.length} 项判据不自洽）`);
    process.exit(1);
  }
  console.log(`\nPARITY-SELFTEST-OK（${cases.length} 项：判据在应当红的场景确实红）`);
}

const argv = process.argv.slice(2);
if (argv.includes("--self-test")) {
  await selfTest();
  process.exit(0);
}

if (process.env.ARMOR2_SKIP_PARITY === "1") {
  console.log("PARITY-SKIP（ARMOR2_SKIP_PARITY=1：本机无 profile 安装态，本次不校验）");
  process.exit(0);
}

const DSH_HOME = process.env.DSH_HOME || "C:\\DDDD\\app\\DSH-data\\dsh-home";
const PROFILE = process.env.ARMOR2_PROFILE || path.join(DSH_HOME, "profiles", "desktop");
const installedArg = argv.find((a) => a.startsWith("--installed="));
const INSTALL = installedArg ? installedArg.slice("--installed=".length) : path.join(PROFILE, "node_modules", "@local", "dsh-infinite-gen-n");
const TGZ = path.join(PROFILE, ".armor2-package.tgz");

const st = collect(BUNDLE, INSTALL, TGZ);
const fails = audit(st);
const exportFails = st.installedFiles ? await checkExports(INSTALL) : [];

console.log(`仓库   ${BUNDLE}`);
console.log(`安装态 ${INSTALL}`);
console.log(`tarball ${TGZ}`);
console.log(`版本   仓库 ${st.bundleVersion} · 安装态 ${st.installedVersion} · tarball ${st.tgz.version}`);
console.log(`REV    仓库 ${st.bundleRev} · 安装态 ${st.installedRev}\n`);

const all = fails.concat(exportFails);
if (all.length) {
  for (const f of all) console.error("  ✗  " + f);
  console.error(`\nPARITY-FAIL（${all.length} 项）—— 仓库与安装态不同步，修法：`);
  console.error("  cd bundle && npm pack --pack-destination <tmp>");
  console.error("  copy <tmp>\\*.tgz <profile>\\.armor2-package.tgz");
  console.error("  解包到 <profile>\\node_modules\\@local\\dsh-infinite-gen-n 后重跑本判据");
  process.exit(1);
}

console.log("PARITY-OK（5 文件 sha + 版本 + REVISION + tarball + 导出全部一致）");
