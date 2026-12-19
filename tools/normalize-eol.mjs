// 把工作区文本文件的行尾统一成 LF。
//
// 为什么必须做：git 里存的是 LF，但 Windows 工作区是 CRLF（core.autocrlf）。
// CREDITS / USAGE 里的 sha256 与字节数一直是**按 CRLF 工作区**算的，
// 所以 ubuntu runner checkout 出来是 LF、字节数少掉行数那么多，docs 判据直接红。
// 2026-12-19 第一次跑 CI 时 6 项失败全部是这个原因。
//
//   node tools/normalize-eol.mjs            # 转换
//   node tools/normalize-eol.mjs --check    # 只报告
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CHECK = process.argv.includes("--check");

const EXTS = new Set([".js", ".mjs", ".json", ".md", ".yml", ".yaml", ".txt", ".svg", ".cjs"]);
const SKIP_DIRS = new Set(["node_modules", "releases", ".git", "dist", "out"]);

const files = [];
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name));
    } else if (EXTS.has(path.extname(e.name))) {
      files.push(path.join(dir, e.name));
    }
  }
};
walk(ROOT);

const crlf = [];
for (const abs of files) {
  const text = readFileSync(abs, "utf8");
  if (!text.includes("\r\n")) continue;
  const rel = path.relative(ROOT, abs).replace(/\\/g, "/");
  crlf.push(rel);
  if (!CHECK) writeFileSync(abs, text.replace(/\r\n/g, "\n"), "utf8");
}

console.log(`扫描 ${files.length} 个文本文件，CRLF ${crlf.length} 个`);
for (const rel of crlf) console.log("  " + rel);

if (CHECK) {
  process.exit(crlf.length ? 1 : 0);
}

if (crlf.length) {
  console.log("\n已转成 LF。接下来必须做：");
  console.log("  1 node tools/release.mjs --prune       # 包内文件字节变了，必须重打");
  console.log("  2 更新 CREDITS / USAGE 里的 sha 与字节数（用 node test/docs.mjs 看差异）");
  console.log("  3 重装 + node test/installed-parity.mjs");
} else {
  console.log("已是全 LF，无需改动。");
}
