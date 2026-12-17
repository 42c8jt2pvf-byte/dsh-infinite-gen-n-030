#!/usr/bin/env node
/**
 * 升级审计：宿主换版本后，我的插件还站得住吗？
 *
 * 为什么要有：插件对宿主的所有假设（事件名、payload 字段、服务方法、枚举取值）在升级后都可能变，
 * 变了不会报错——续写不触发、徽标静默消失、立场行不注册。等到发现时已经跑了一堆无效对话。
 * 这个脚本把「升级前该看什么 / 升级后该验什么」变成一条命令。
 *
 * 用法：
 *   node tools/upgrade-audit.mjs                          只比版本（已装 vs 发布源）
 *   node tools/upgrade-audit.mjs --asar=<新 app.asar>      额外对新 asar 跑 8 条接缝
 *   node tools/upgrade-audit.mjs --feed=<yml 地址>         换发布源
 *
 * 退出码：0 可以升；2 有新版本但接缝/插件检查有问题；3 环境不可读。
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readAsarPackages } from "./asar-index.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const EXE = "C:/DDDD/app/deepseek/DeepSeek Harness.exe";
const ASAR = process.env.DSH_ASAR || "C:/DDDD/app/deepseek/resources/app.asar";
const UPDATE_YML = "C:/DDDD/app/deepseek/resources/app-update.yml";
const FEED = argOf("--feed") || "https://download.deepseek.com/dsh-desk/feeds/win-x64/nightly.yml";
const DSH_HOME = process.env.DSH_HOME || "C:/DDDD/app/DSH-data/dsh-home";
const PLUGIN = join(DSH_HOME, "profiles/desktop/node_modules/@local/dsh-infinite-gen-n");
const PATCH = join(DSH_HOME, "profiles/desktop/cordis.patch.yml");

function argOf(name) {
  const hit = process.argv.find((a) => a.startsWith(name + "="));
  return hit ? hit.slice(name.length + 1) : null;
}

const rows = [];
const add = (name, ok, detail) => rows.push({ name, ok, detail });

/* ---------- 1. 已装版本 ---------- */
let installed = null;
if (existsSync(EXE)) {
  const v = readFileSync(EXE).length; // 仅用于存在性；版本走 app.asar
  void v;
}
try {
  const { files } = await readAsarPackages(ASAR);
  const node = files["package.json"];
  if (node) {
    const { readAsarFile } = await import("./asar-index.mjs");
    installed = JSON.parse((await readAsarFile(node, ASAR)).toString("utf8")).version;
  }
} catch (error) {
  add("读已装版本", false, String(error.message || error).slice(0, 120));
}
if (installed) add("已装宿主版本", true, installed + "（app.asar " + Math.round(statSync(ASAR).size / 1024) + " KB）");

/* ---------- 2. 发布源版本 ---------- */
let feedVersion = null;
// 用自己的可清除 timer，不用 AbortSignal.timeout：后者在进程退出时仍挂着句柄，
// 实测会让 Node 在 exit 阶段崩（Assertion failed: handle->flags & UV_HANDLE_CLOSING）。
const ctrl = new AbortController();
const feedTimer = setTimeout(() => ctrl.abort(), 15000);
try {
  const res = await fetch(FEED, { signal: ctrl.signal });
  if (res.ok) {
    const text = await res.text();
    const m = text.match(/^version:\s*(\S+)/m);
    feedVersion = m ? m[1] : null;
  } else {
    add("读发布源", false, "HTTP " + res.status);
  }
  await res.body?.cancel?.().catch(() => {});
} catch (error) {
  add("读发布源", false, String(error.message || error).slice(0, 120));
} finally {
  clearTimeout(feedTimer);
}
if (feedVersion) {
  add("发布源最新版本", true, feedVersion + "（" + FEED.split("/").pop() + "）");
  // 这一项是**信息**，不是通过/失败：已是最新和「有新版」都属于正常状态。
  // 早先把它写成 installed !== feedVersion 会让「已是最新」显示成 !（第一版就这么误报了）。
  add("是否有新版", true, installed === feedVersion ? "已是最新（" + feedVersion + "）" : "有：可升到 " + feedVersion);
}

/* ---------- 3. 升级通道 ---------- */
if (existsSync(UPDATE_YML)) {
  const yml = readFileSync(UPDATE_YML, "utf8");
  const channel = (yml.match(/^channel:\s*(\S+)/m) || [])[1] || "?";
  const url = (yml.match(/^url:\s*(\S+)/m) || [])[1] || "?";
  add("更新通道", true, channel + " @ " + url + (channel === "nightly" ? "（nightly = 每次启动可能自动更新）" : ""));
}

/* ---------- 4. 插件就位检查（升级不碰 profile，但要确认） ---------- */
const pluginPkg = join(PLUGIN, "package.json");
if (existsSync(pluginPkg)) {
  const pkg = JSON.parse(readFileSync(pluginPkg, "utf8"));
  add("插件目录", true, pkg.name + " " + pkg.version);
  const need = ["index.js", "client.js", "normalize.js", "armor-rules.js"];
  const missing = need.filter((f) => !existsSync(join(PLUGIN, f)));
  add("插件文件完整", missing.length === 0, missing.length ? "缺 " + missing.join(",") : need.length + " 个核心文件在位");
} else {
  add("插件目录", false, "不在 " + PLUGIN + "（升级后需重装插件）");
}
if (existsSync(PATCH)) {
  const text = readFileSync(PATCH, "utf8");
  add("装载层 cordis.patch.yml", true, text.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).length + " 行有效配置");
} else {
  add("装载层 cordis.patch.yml", false, "不存在：" + PATCH);
}

/* ---------- 5. 新 asar 上跑 8 条接缝 ---------- */
const newAsar = argOf("--asar");
if (newAsar) {
  if (!existsSync(newAsar)) {
    add("新版本接缝", false, "找不到 " + newAsar);
  } else {
    const out = spawnSync(process.execPath, [join(ROOT, "test/seams.mjs")], {
      cwd: ROOT,
      env: { ...process.env, DSH_ASAR: newAsar },
      encoding: "utf8",
    });
    const tail = (out.stdout || "").trim().split("\n").slice(-1)[0] || "(无输出)";
    // seams.mjs 在 asar 不可读时是 SKIP + exit 0。只看退出码会把「没检查」当成「检查通过」，
    // 这是最容易骗过自己的一种绿（第 33 轮 redos 的教训：判据必须在会红的状态下验证过）。
    const skipped = (out.stdout || "").includes("SEAMS-SKIP");
    add("新版本接缝（8 条）", out.status === 0 && !skipped, skipped ? "SKIP：asar 不可读，等于没查（" + tail + "）" : tail);
    const bad = (out.stdout || "").split("\n").filter((l) => l.includes("缺失") || l.includes("找不到"));
    for (const line of bad.slice(0, 6)) add("  接缝问题", false, line.trim());
  }
} else {
  add("新版本接缝", true, "未提供 --asar，跳过（升级前从安装包解出 resources/app.asar 再跑）");
}

/* ---------- 汇总 ---------- */
console.log("upgrade-audit :: 宿主升级前的插件兼容性检查\n");
for (const r of rows) {
  console.log((r.ok ? "  ok   " : "  !    ") + r.name.padEnd(22) + r.detail);
}
const problems = rows.filter((r) => !r.ok);
console.log("");
if (problems.length) {
  console.log("UPGRADE-AUDIT：有 " + problems.length + " 项要处理");
  process.exitCode = 2; // 不用 process.exit：留给 fetch/timer 正常收尾，避免退出期崩溃
  // 显式结束，避免 fetch 的 keep-alive socket 把进程挂住
  await new Promise((r) => setImmediate(r));
} else {
  console.log("UPGRADE-AUDIT：可以升级（" + rows.length + " 项检查通过）");
}
