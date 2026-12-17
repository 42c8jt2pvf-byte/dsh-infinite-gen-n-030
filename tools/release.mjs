#!/usr/bin/env node
/**
 * 分版本发布整理。
 *
 * 目录形状（每个插件版本一个目录，旧的删掉）：
 *   releases/
 *     LATEST                     ← 纯文本，内容 "v3.9.1"
 *     v3.9.1/
 *       local-dsh-infinite-gen-n-3.9.1.tgz
 *       SHA256SUMS.txt           ← `sha256sum -c` 兼容格式
 *       MANIFEST.json            ← 版本 / REVISION / 5 文件 sha / 宿主兼容矩阵 / tgz 内 24 文件清单
 *       INSTALL.md               ← 安装三步 + 校验命令 + 降级说明
 *
 * 「不同版本」= 插件自身版本目录，一个版本一份包。全版本 DSH 适配后不再按宿主版本分包，
 * 宿主覆盖情况写进 MANIFEST.compat 与 INSTALL.md 的表格，不靠目录名表达。
 *
 * 用法：
 *   node tools/release.mjs                  # 打包当前版本到 releases/v<ver>/ 并刷新 LATEST
 *   node tools/release.mjs --prune          # 上述 + 删除 releases 下非当前版本的目录
 *   node tools/release.mjs --verify         # 只校验已有发布物与 MANIFEST 是否一致
 *   node tools/release.mjs --list           # 列出 releases 现状
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, readdirSync, statSync, copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";

const PUBLIC = fileURLToPath(new URL("../", import.meta.url));
const BUNDLE = path.join(PUBLIC, "bundle");
const RELEASES = path.join(PUBLIC, "releases");
const PKG = JSON.parse(readFileSync(path.join(BUNDLE, "package.json"), "utf8"));
const VERSION = PKG.version;
const TARBALL = `${PKG.name.replace("@", "").replace("/", "-")}-${VERSION}.tgz`;
const DEST = path.join(RELEASES, "v" + VERSION);
const HASHED_FILES = ["index.js", "client.js", "armor-rules.js", "normalize.js", "package.json"];

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function readRevision() {
  const src = readFileSync(path.join(BUNDLE, "index.js"), "utf8");
  const m = src.match(/REVISION\s*=\s*["'`]([^"'`]+)["'`]/) || src.match(/export const VERSION\s*=\s*["'`]([^"'`]+)["'`]/);
  return m ? m[1] : "(未找到 REVISION)";
}

function fileHashes() {
  const out = {};
  for (const f of HASHED_FILES) {
    const p = path.join(BUNDLE, f);
    if (!existsSync(p)) {
      out[f] = { error: "缺文件" };
      continue;
    }
    const buf = readFileSync(p);
    out[f] = { bytes: buf.length, sha256: sha256(buf) };
  }
  return out;
}

function cmd(args, cwd) {
  return execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
}

function listTarball(tgzPath) {
  const out = cmd(["pack", "--dry-run", "--json"], BUNDLE);
  let parsed;
  try {
    parsed = JSON.parse(out);
  } catch {
    return [];
  }
  const files = (parsed[0] && parsed[0].files) || [];
  return files.map((f) => ({ path: f.path.replace(/\\/g, "/"), bytes: f.size }));
}

function doRelease({ prune }) {
  mkdirSync(DEST, { recursive: true });

  // pack 默认落在 bundle/ 自身：--pack-destination 传含空格的绝对路径时，
  // npm 会把它当相对路径拼到 cwd 后面（ENOENT ...\bundle\Work\projects\...），所以先产物后搬。
  const packOut = cmd(["pack", "--json"], BUNDLE);
  let packInfo;
  try {
    packInfo = JSON.parse(packOut)[0];
  } catch {
    throw new Error("npm pack 输出无法解析：" + packOut.slice(0, 400));
  }
  const produced = path.join(BUNDLE, packInfo.filename);
  const target = path.join(DEST, TARBALL);
  copyFileSync(produced, target);
  rmSync(produced, { force: true });

  const tgzBuf = readFileSync(target);
  const tgzSha = sha256(tgzBuf);
  const tgzBytes = tgzBuf.length;

  const sums = [
    `${tgzSha}  ${TARBALL}`,
    ...HASHED_FILES.map((f) => {
      const p = path.join(BUNDLE, f);
      return existsSync(p) ? `${sha256(readFileSync(p))}  bundle/${f}` : `# 缺文件 bundle/${f}`;
    }),
    "",
  ].join("\n");
  writeFileSync(path.join(DEST, "SHA256SUMS.txt"), sums, "utf8");

  const manifest = {
    name: PKG.name,
    version: VERSION,
    revision: readRevision(),
    releasedAt: new Date().toISOString(),
    engines: PKG.engines,
    compat: (PKG.dsh && PKG.dsh.compat) || null,
    bundleFiles: fileHashes(),
    tarball: {
      filename: TARBALL,
      bytes: tgzBytes,
      sha256: tgzSha,
      shasum1: packInfo.shasum,
      integrity: packInfo.integrity,
      files: listTarball(target),
    },
    dsh: { bundle: PKG.dsh && PKG.dsh.bundle, client: PKG.dsh && PKG.dsh.client },
  };
  writeFileSync(path.join(DEST, "MANIFEST.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

  const tested = (manifest.compat && manifest.compat.tested) || [];
  const install = `# ${PKG.name} ${VERSION}

挂到任意 DSH 版本上。\`engines.dsh = "${(PKG.engines && PKG.engines.dsh) || "?"}"\`，不挑宿主。

## 安装

\`\`\`bash
# 1 放到 profile 根目录，文件名固定
cp ${TARBALL} "$DSH_HOME/profiles/desktop/.armor2-package.tgz"

# 2 profile 声明依赖（只需一次）
cd "$DSH_HOME/profiles/desktop"
#   package.json 里加： "dependencies": { "${PKG.name}": "file:.armor2-package.tgz" }

# 3 装并确认版本
pnpm install
node -e "console.log(require('./node_modules/${PKG.name}/package.json').version)"
\`\`\`

第 3 步必须打印 \`${VERSION}\`。打印旧版本说明 profile 里还有别的 tarball 在生效，pnpm 按声明装的是那一份。

## 校验

\`\`\`bash
sha256sum -c SHA256SUMS.txt --ignore-missing
\`\`\`

Windows 没有 sha256sum：

\`\`\`powershell
(Get-FileHash ${TARBALL} -Algorithm SHA256).Hash
# 期望 ${tgzSha}
\`\`\`

## 宿主覆盖

| DSH 版本 | 状态 |
|---|---|
${tested.map((v) => `| ${v} | 实测可用 |`).join("\n")}
| 其他 0.x / 1.x | 声明放行；缺 \`systemPrompt\`、缺四个服务时不崩，降级并把原因写进 \`armorError\` |

## 回滚

上一版包留在 \`$DSH_HOME/profiles/desktop/.armor2-package.tgz.bak-<版本>-<日期>\`，换回去重跑 \`pnpm install\`。

## 清单

- tgz ${tgzBytes} 字节 / sha256 \`${tgzSha}\`
- 包内 ${manifest.tarball.files.length} 个文件
- REVISION \`${manifest.revision}\`
`;
  writeFileSync(path.join(DEST, "INSTALL.md"), install, "utf8");
  writeFileSync(path.join(RELEASES, "LATEST"), "v" + VERSION + "\n", "utf8");

  const pruned = [];
  if (prune && existsSync(RELEASES)) {
    for (const name of readdirSync(RELEASES)) {
      const p = path.join(RELEASES, name);
      if (!statSync(p).isDirectory()) continue;
      if (name === "v" + VERSION || name === ".stage") continue;
      rmSync(p, { recursive: true, force: true });
      pruned.push(name);
    }
  }

  console.log(`发布 ${DEST}`);
  console.log(`  ${TARBALL}  ${tgzBytes} B  sha256 ${tgzSha}`);
  console.log(`  包内 ${manifest.tarball.files.length} 文件 · REVISION ${manifest.revision}`);
  console.log(`  engines.dsh "${PKG.engines && PKG.engines.dsh}" · 实测宿主 ${tested.join(" ")}`);
  if (prune) console.log(`  删除旧版本目录 ${pruned.length ? pruned.join(" ") : "（无）"}`);
  return manifest;
}

function doVerify() {
  const latestPath = path.join(RELEASES, "LATEST");
  if (!existsSync(latestPath)) {
    console.error("FAIL：releases/LATEST 不存在");
    return 1;
  }
  const latest = readFileSync(latestPath, "utf8").trim();
  const dir = path.join(RELEASES, latest);
  if (!existsSync(dir)) {
    console.error(`FAIL：LATEST 指向 ${latest}，目录不存在`);
    return 1;
  }
  const fails = [];
  const manifestPath = path.join(dir, "MANIFEST.json");
  if (!existsSync(manifestPath)) {
    console.error("FAIL：MANIFEST.json 缺失");
    return 1;
  }
  const m = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (m.version !== latest.replace(/^v/, "")) fails.push(`MANIFEST.version ${m.version} 与目录名 ${latest} 不一致`);

  const tgzPath = path.join(dir, m.tarball.filename);
  if (!existsSync(tgzPath)) {
    fails.push("tgz 缺失：" + m.tarball.filename);
  } else {
    const buf = readFileSync(tgzPath);
    if (buf.length !== m.tarball.bytes) fails.push(`tgz 字节数 ${buf.length} ≠ MANIFEST ${m.tarball.bytes}`);
    const sha = sha256(buf);
    if (sha !== m.tarball.sha256) fails.push(`tgz sha256 ${sha} ≠ MANIFEST ${m.tarball.sha256}`);
  }

  for (const f of HASHED_FILES) {
    const p = path.join(BUNDLE, f);
    if (!existsSync(p)) {
      fails.push("bundle 缺文件 " + f);
      continue;
    }
    const sha = sha256(readFileSync(p));
    const rec = m.bundleFiles[f];
    if (!rec || rec.sha256 !== sha) fails.push(`bundle/${f} 与发布时不一致（${sha.slice(0, 12)} vs ${(rec && rec.sha256 || "?").slice(0, 12)}）`);
  }

  const sumsPath = path.join(dir, "SHA256SUMS.txt");
  if (!existsSync(sumsPath)) fails.push("SHA256SUMS.txt 缺失");

  if (fails.length) {
    for (const f of fails) console.error("  ✗  " + f);
    console.error(`\nRELEASE-VERIFY-FAIL（${fails.length} 项）`);
    return 1;
  }
  console.log(`RELEASE-VERIFY-OK（${latest} · tgz ${m.tarball.bytes} B · 包内 ${m.tarball.files.length} 文件 · 5 文件哈希与仓库一致）`);
  return 0;
}

function doList() {
  if (!existsSync(RELEASES)) {
    console.log("releases/ 不存在");
    return 0;
  }
  const latest = existsSync(path.join(RELEASES, "LATEST")) ? readFileSync(path.join(RELEASES, "LATEST"), "utf8").trim() : "(无)";
  console.log("LATEST " + latest);
  for (const name of readdirSync(RELEASES).sort()) {
    const p = path.join(RELEASES, name);
    if (!statSync(p).isDirectory()) continue;
    const t = path.join(p, "MANIFEST.json");
    let info = "";
    if (existsSync(t)) {
      const m = JSON.parse(readFileSync(t, "utf8"));
      info = `  ${m.version} · ${m.tarball.filename} · ${m.tarball.bytes} B · ${m.tarball.files.length} 文件`;
    }
    console.log(`  ${name}${info}`);
  }
  return 0;
}

const argv = process.argv.slice(2);
if (argv.includes("--list")) process.exit(doList());
if (argv.includes("--verify")) process.exit(doVerify());
doRelease({ prune: argv.includes("--prune") });
