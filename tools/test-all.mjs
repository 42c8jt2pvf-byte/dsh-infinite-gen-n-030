#!/usr/bin/env node
/**
 * 判据总入口：一条命令跑一层或全部。
 *
 * 为什么要分层（照 SQLite 的 quicktest / veryquick / full 分层思路）：
 *   - 裸机上能跑的判据（静态、判定、文档、打包）必须每次 push 都跑；
 *   - 依赖宿主实物的判据（app.asar、profile 装态）在没有 DSH 的机器上跑不了，
 *     硬跑只会得到「文件不存在」的噪声，或者更糟——被写死成永远绿。
 *     所以这些单独成层，缺环境时**显式 SKIP**，并要求 --allow-no-host 才放行。
 *
 * 层：
 *   quick     静态与判定判据（无外部依赖）
 *   selftest  各判据的反向验证（判据自己失效时能不能红）
 *   mutation  变异守护（故意改坏源码，看判据抓不抓）
 *   host      依赖宿主 asar / profile 装态的判据
 *   all       quick + selftest + mutation + host
 *
 * 用法：
 *   node tools/test-all.mjs                  # 等价 --layer=all，本地默认
 *   node tools/test-all.mjs --layer=quick
 *   node tools/test-all.mjs --layer=quick --allow-no-host   # CI 用
 *   node tools/test-all.mjs --layer=host --allow-no-host    # CI 里会全部 SKIP
 *   node tools/test-all.mjs --json           # 机读输出，CI 汇总用
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TEST_DIR = path.join(ROOT, "test");

/** 依赖宿主实物的判据。 */
const HOST_DEPENDENT = new Set([
  "engines-all.mjs",
  "host-compat.mjs",
  "installed-parity.mjs",
  "seams.mjs",
  "wiring.mjs",
]);

/** 支持 --self-test 的判据（反向验证）。 */
// 只列真正实现了 --self-test 的。docs/manifest 把第一个参数当 ROOT 路径，
// detect/late-refusal 没有自检入口——硬塞进这一层只会得到 ENOENT 噪声。
const SELF_TESTABLE = new Set([
  "engines-all.mjs",
  "copy.mjs",
]);

/** 变异守护按套跑，不是按文件。arg 是传给 mutation-run 的参数。 */
const MUTATION_SUITES = [
  { label: "readme", arg: "readme" },
  { label: "engines", arg: "engines" },
  { label: "commands", arg: "commands" },
  { label: "tier", arg: "tier" },
  // matrix 的变异名不带 suite 前缀，只能按 suites 字段过滤
  { label: "matrix", arg: "--suite=matrix" },
];

const argv = process.argv.slice(2);
const layer = (argv.find((a) => a.startsWith("--layer=")) || "--layer=all").split("=")[1];
const allowNoHost = argv.includes("--allow-no-host");
const asJson = argv.includes("--json");

const DSH_HOME = process.env.DSH_HOME || "C:\\DDDD\\app\\DSH-data\\dsh-home";
const ASAR = process.env.ARMOR2_DSH_ASAR || "C:\\DDDD\\app\\deepseek\\resources\\app.asar";
const PROFILE = path.join(DSH_HOME, "profiles", "desktop", "node_modules", "@local", "dsh-infinite-gen-n");

const hostAvailable = existsSync(ASAR) && existsSync(PROFILE);
const hostWhy = !existsSync(ASAR) ? "缺 app.asar（" + ASAR + "）" : "缺装态（" + PROFILE + "）";

const allFiles = readdirSync(TEST_DIR).filter((f) => f.endsWith(".mjs")).sort();
const quickFiles = allFiles.filter((f) => !HOST_DEPENDENT.has(f));

const run = (name, script, args = []) => {
  const started = Date.now();
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ARMOR2_CI: process.env.ARMOR2_CI || "" },
  });
  const ms = Date.now() - started;
  const out = ((r.stdout || "") + (r.stderr || "")).trimEnd();
  const lastLine = out.split("\n").filter((l) => l.trim()).pop() || "";
  return { name, script, ok: r.status === 0, status: r.status, ms, lastLine, out };
};

const results = [];
const skipped = [];

const runLayer = (files) => {
  for (const f of files) results.push(run(f, path.join(TEST_DIR, f)));
};

if (layer === "quick" || layer === "all") runLayer(quickFiles);

if (layer === "host" || layer === "all") {
  const hostFiles = allFiles.filter((f) => HOST_DEPENDENT.has(f));
  if (!hostAvailable) {
    if (!allowNoHost) {
      for (const f of hostFiles) results.push({ name: f, ok: false, skipped: false, lastLine: "缺宿主环境：" + hostWhy, ms: 0 });
    } else {
      for (const f of hostFiles) skipped.push({ name: f, why: hostWhy });
    }
  } else {
    runLayer(hostFiles);
  }
}

if (layer === "selftest" || layer === "all") {
  for (const f of [...SELF_TESTABLE].filter((x) => allFiles.includes(x))) {
    // engines-all 的自检要先从宿主 asar 里提 semver，裸机跑必然失败。
    // 这不是判据不过，是环境不具备——和 host 层同样处理，绝不混成红或假绿。
    if (f === "engines-all.mjs" && !hostAvailable) {
      if (allowNoHost) skipped.push({ name: f + " --self-test", why: hostWhy });
      else results.push({ name: f + " --self-test", ok: false, skipped: false, lastLine: "缺宿主环境：" + hostWhy, ms: 0 });
      continue;
    }
    results.push(run(f + " --self-test", path.join(TEST_DIR, f), ["--self-test"]));
  }
}

if (layer === "mutation" || layer === "all") {
  for (const suite of MUTATION_SUITES) {
    results.push(run("mutation:" + suite.label, path.join(ROOT, "tools", "mutation-run.mjs"), [suite.arg]));
  }
}

if (layer === "coverage" || layer === "all") {
  // 阈值 80%：实测 82.3%（index 82.9 / normalize 75.2 / armor-rules 94.3），
  // 留 2% 余量当护栏——低于它说明有整块路径没人跑过。
  results.push(run("coverage (min 80%)", path.join(ROOT, "tools", "coverage.mjs"), ["--min=80"]));
}

const failed = results.filter((r) => !r.ok);

if (asJson) {
  console.log(JSON.stringify({
    layer,
    hostAvailable,
    total: results.length,
    failed: failed.length,
    skipped,
    results: results.map(({ out, ...rest }) => rest),
  }, null, 2));
} else {
  for (const r of results) {
    const mark = r.ok ? "ok  " : "FAIL";
    console.log(`${mark}  ${String(r.name).padEnd(34)} ${String(r.ms).padStart(6)} ms  ${r.lastLine.slice(0, 90)}`);
  }
  for (const s of skipped) console.log(`skip  ${s.name.padEnd(34)} ${"".padStart(6)}     ${s.why}`);

  console.log("");
  const tail = `${results.length} 项跑完，失败 ${failed.length}` + (skipped.length ? `，跳过 ${skipped.length}（缺宿主：${hostWhy}）` : "");
  if (failed.length) {
    console.log("TEST-ALL-FAIL（" + tail + "）");
    for (const f of failed) {
      console.log("\n---- " + f.name + " ----");
      console.log((f.out || "").split("\n").slice(-15).join("\n"));
    }
    process.exit(1);
  }
  console.log("TEST-ALL-OK（" + tail + "）");
  if (skipped.length) {
    console.log("注意：跳过项未被验证。要在 CI 里覆盖它们，需要一台装了 DSH 的 self-hosted runner（label: dsh-host）。");
  }
}

process.exit(failed.length ? 1 : 0);
