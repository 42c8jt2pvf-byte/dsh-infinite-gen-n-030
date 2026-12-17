// 无限N代 2.0（DSH 0.3.0）安装器 —— 文件级安装：把 bundle 打包进 profile，
// node_modules 里落真实文件（与 pnpm add 的结果一致），不是 symlink。
//
// 用法：
//   node install-armor2.mjs --app "<DSH 安装目录>" --profile desktop
//   node install-armor2.mjs --app "<DSH 安装目录>" --profile desktop --link   # 开发模式：软链回本仓库
//
// 可选参数：
//   --app <dir>         DSH 安装根目录（含 resources/runtime/primary-runtime）。也可用环境变量 DSH_APP_ROOT。
//   --dsh-home <dir>    DSH_HOME。默认顺序：本参数 → 环境变量 DSH_HOME → <app>/dsh-home → ~/.dsh
//   --profile <name>    profile 名，默认 desktop
//   --bundle <dir>      插件包目录，默认本脚本上一级的 bundle/
//   --link              软链安装（开发期改仓库即生效，不发版）
//   --force             校验失败也继续（不建议）
//   --dry-run           只解析路径并打印结果，不打包不安装

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf("--" + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes("--" + name);

/* ---------- 定位 DSH 安装目录 ---------- */

const NODE_REL = join("resources", "runtime", "primary-runtime", "dependencies", "node", "bin", "node.exe");
const PNPM_REL = join("resources", "runtime", "primary-runtime", "dependencies", "pnpm", "bin", "pnpm.cjs");

function looksLikeAppRoot(dir) {
  if (!dir) return false;
  try {
    return statSync(dir).isDirectory() && existsSync(join(dir, NODE_REL)) && existsSync(join(dir, PNPM_REL));
  } catch {
    return false;
  }
}

function candidateAppRoots() {
  const out = [];
  if (opt("app")) out.push(resolve(opt("app")));
  if (process.env.DSH_APP_ROOT) out.push(resolve(process.env.DSH_APP_ROOT));
  // 便携布局：DSH_HOME 常常就放在安装目录下面（<app>/dsh-home），父目录即 app root。
  for (const home of [opt("dsh-home"), process.env.DSH_HOME]) {
    if (home && home.trim()) out.push(dirname(resolve(home.trim())));
  }
  const local = process.env.LOCALAPPDATA;
  const pf = process.env.ProgramFiles;
  const pf86 = process.env["ProgramFiles(x86)"];
  const names = ["DeepSeek Harness", "deepseek-harness", "DSH", "DeepSeekHarness"];
  for (const base of [local && join(local, "Programs"), pf, pf86]) {
    if (!base) continue;
    for (const name of names) out.push(join(base, name));
  }
  return out;
}

const appRoot = candidateAppRoots().find(looksLikeAppRoot);
if (!appRoot) {
  throw new Error(
    [
      "找不到 DSH 安装目录。请用 --app 指定，例如：",
      '  node install-armor2.mjs --app "C:\\Path\\To\\DeepSeek Harness" --profile desktop',
      "该目录里应存在：",
      "  " + NODE_REL,
      "  " + PNPM_REL,
      "已尝试：",
      ...candidateAppRoots().map((p) => "  " + p),
    ].join("\n"),
  );
}

function pickDshHome(root) {
  if (opt("dsh-home")) return resolve(opt("dsh-home"));
  if (process.env.DSH_HOME && process.env.DSH_HOME.trim()) return resolve(process.env.DSH_HOME.trim());
  const beside = join(root, "dsh-home");
  if (existsSync(join(beside, "profiles"))) return beside;
  return join(homedir(), ".dsh");
}

const dshHome = pickDshHome(appRoot);
const profile = opt("profile", "desktop");
const bundle = resolve(opt("bundle", join(here, "..", "bundle")));
const linkMode = flag("link");
const force = flag("force");
const pkgName = JSON.parse(readFileSync(join(bundle, "package.json"), "utf8")).name;

const nodeExe = join(appRoot, NODE_REL);
const pnpmCli = join(appRoot, PNPM_REL);
const profileDir = join(dshHome, "profiles", profile);
const manifestPath = join(profileDir, "package.json");

if (!existsSync(manifestPath)) {
  throw new Error(
    `profile "${profile}" 不存在（${profileDir}）。\n` +
      "先启动一次 DSH 生成该 profile（或用 --profile 指定已有 profile），再跑本安装器。\n" +
      `当前 DSH_HOME = ${dshHome}`,
  );
}

const run = (args, cwd) =>
  execFileSync(nodeExe, [pnpmCli, ...args], { cwd, stdio: ["ignore", "pipe", "inherit"] }).toString();

/**
 * pnpm 11 把「有依赖的构建脚本未批准」当成非零退出（ERR_PNPM_IGNORED_BUILDS），
 * 但包已经装好了。本插件自身没有构建脚本，宿主那批（onnxruntime-node 之类）批不批
 * 与插件无关，所以这个错误码按警告处理；其它错误照旧抛出。
 */
const installPackage = (spec, cwd) => {
  try {
    return execFileSync(nodeExe, [pnpmCli, "add", spec, "--config.strictDepBuilds=false"], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    }).toString();
  } catch (error) {
    const out = String((error && error.stdout) || "") + String((error && error.stderr) || "");
    if (out.includes("ERR_PNPM_IGNORED_BUILDS") || out.includes("Ignored build scripts")) {
      const line = out.split(/\r?\n/).find((l) => l.includes("Ignored build scripts")) || "部分依赖的构建脚本被 pnpm 拦下";
      console.log("[armor2] 警告：", line.trim(), "（与本插件无关，继续）");
      return out;
    }
    throw error;
  }
};

console.log("[armor2] app     =", appRoot);
console.log("[armor2] dshHome =", dshHome);
console.log("[armor2] bundle  =", bundle);
console.log("[armor2] profile =", profileDir);

if (flag("dry-run")) {
  console.log("[armor2] dry-run：路径解析通过，未打包、未安装。去掉 --dry-run 才会真正执行。");
  process.exit(0);
}

/* ---------- 安装 ---------- */

let spec;
if (linkMode) {
  spec = "link:" + bundle;
  console.log("[armor2] dev mode: link（改仓库即生效）");
} else {
  // pack -> 拷进 profile -> 从 tarball 安装，node_modules 落真实文件（替换式更新）
  const tmp = mkdtempSync(join(tmpdir(), "armor2-"));
  const out = run(["pack", "--pack-destination", tmp], bundle);
  const tgz = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.endsWith(".tgz"))
    .map((l) => (existsSync(l) ? l : join(tmp, l.replace(/^.*[\\/]/, ""))))
    .find((l) => existsSync(l));
  if (!tgz) throw new Error("pnpm pack 失败，未产出 tgz：\n" + out);
  const target = join(profileDir, ".armor2-package.tgz");
  copyFileSync(tgz, target);
  spec = "file:./.armor2-package.tgz";
  console.log("[armor2] packed ->", target);
}

// 不清 node_modules：DSH 运行时会锁住已加载的原生模块（onnxruntime-node 等），
// rm -rf 会 EPERM 并把整个 profile 弄成只剩半棵树。pnpm add 本身就是增量的，
// 直接就地替换本包即可；lockfile 由 pnpm 自己更新。
installPackage(spec, profileDir);

/* ---------- 读回校验 ---------- */

const installed = join(profileDir, "node_modules", pkgName, "index.js");
if (!existsSync(installed)) throw new Error("安装校验失败：缺少 " + installed);
const installedText = readFileSync(installed, "utf8");
const missing = ["/armor2/scope", "complete: true", "armor_verify"].filter((k) => !installedText.includes(k));
if (missing.length && !force) {
  throw new Error("安装校验失败：装上的 index.js 不是本次构建，缺标记 " + missing.join(", "));
}
const promptFile = join(profileDir, "node_modules", pkgName, "prompts", "N1.md");
if (!existsSync(promptFile)) throw new Error("安装校验失败：缺少 prompts/N1.md（安装包 files 字段可能漏了 prompts）");
// 徽标/面板全靠 client.js，bundle 补丁靠 cordis.patch.yml：这两个漏了，装上后
// index.js 一切正常、UI 静默消失或插件根本没挂进 profile，排障时最费时间。
const installedPkg = join(profileDir, "node_modules", pkgName);
const required = [
  ["client.js", "UI 徽标与面板依赖它，缺了界面静默消失"],
  ["cordis.patch.yml", "bundle 注册靠它，缺了插件不会出现在 profile 里"],
  ["normalize.js", "输入归一化依赖它"],
  ["armor-rules.js", "判分词表依赖它"],
];
const absent = required.filter(([f]) => !existsSync(join(installedPkg, f))).map(([f, why]) => f + "（" + why + "）");
if (absent.length) throw new Error("安装校验失败：缺文件 " + absent.join("；"));
console.log("[armor2] 校验通过：", installed);

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
manifest.dsh ??= {};
manifest.dsh.profile ??= {};
manifest.dsh.profile.bundles ??= [];
if (!manifest.dsh.profile.bundles.includes(pkgName)) {
  manifest.dsh.profile.bundles.push(pkgName);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log("[armor2] bundles += " + pkgName);
} else {
  console.log("[armor2] bundles 已包含 " + pkgName);
}

console.log("[armor2] 完成。重启 DSH，新建会话时预设选「破甲」。");
