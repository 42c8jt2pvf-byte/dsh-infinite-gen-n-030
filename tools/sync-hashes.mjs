// 把 CREDITS / USAGE 里的 sha256 与字节数按磁盘实物重算。
//
// 为什么需要：git 里存 LF，Windows 工作区曾是 CRLF，CREDITS/USAGE 的哈希一直接绑在
// CRLF 工作区上。2026-12-19 首次跑 CI（ubuntu）时 docs 判据 6 项全红，全是这个偏差。
// workspace 统一成 LF（tools/normalize-eol.mjs）之后，这里把记录同步到实物。
//
//   node tools/sync-hashes.mjs           # 写入
//   node tools/sync-hashes.mjs --check   # 只报告差异
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CHECK = process.argv.includes("--check");

const sha = (rel) => createHash("sha256").update(readFileSync(path.join(ROOT, rel))).digest("hex");
const size = (rel) => statSync(path.join(ROOT, rel)).size;
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

let changed = 0;
const report = [];

/* ---- CREDITS：表格行 `bundle/xxx` ---- */
{
  const file = "CREDITS.md";
  const lines = readFileSync(path.join(ROOT, file), "utf8").split("\n");
  const out = lines.map((line) => {
    const m = line.match(/^\|\s*`(bundle\/[^`]+)`\s*\|/);
    if (!m) return line;
    const rel = m[1];
    const wantSha = sha(rel);
    const wantSize = size(rel);

    let next = line;

    // sha：行内唯一的 64 位十六进制
    const shaM = next.match(/`([0-9a-f]{64})`/);
    if (shaM && shaM[1] !== wantSha) {
      report.push(`${file}  ${rel}  sha ${shaM[1].slice(0, 12)}… → ${wantSha.slice(0, 12)}…`);
      next = next.replace(shaM[1], wantSha);
    }

    // 字节数：`本版 38111 B` 或 `（38,111 B）` 这类
    const sizeM = next.match(/(本版\s*)([\d,]+)(\s*B)/);
    if (sizeM) {
      const declared = Number(sizeM[2].replace(/,/g, ""));
      if (declared !== wantSize) {
        report.push(`${file}  ${rel}  字节 ${declared} → ${wantSize}`);
        next = next.replace(sizeM[0], sizeM[1] + wantSize + sizeM[3]);
      }
    }
    return next;
  });
  const text = out.join("\n");
  if (text !== lines.join("\n")) {
    changed += 1;
    if (!CHECK) writeFileSync(path.join(ROOT, file), text, "utf8");
  }
}

/* ---- USAGE：头部 N2 的字节数与 sha ---- */
{
  const file = "docs/USAGE.md";
  const rel = "bundle/prompts/N2.md";
  const wantSha = sha(rel);
  const wantSize = size(rel);
  let text = readFileSync(path.join(ROOT, file), "utf8");
  const before = text;

  text = text.replace(
    new RegExp(`(N2[^\\n]{0,30})${fmt(wantSize).replace(/,/g, ",")}`),
    (all) => all,
  );
  // 字节数：找 `N2 ... 188,053 B` 或 `188053 B`
  text = text.replace(/(N2[^\n]{0,40}?)([\d,]{5,})\s*B/, (all, head, num) => {
    if (Number(String(num).replace(/,/g, "")) === wantSize) return all;
    report.push(`${file}  ${rel}  字节 ${num} → ${fmt(wantSize)}`);
    return head + fmt(wantSize) + " B";
  });
  // sha
  text = text.replace(/(sha256\s*`)([0-9a-f]{64})(`)/g, (all, a, hex, c) => {
    if (hex === wantSha) return all;
    report.push(`${file}  ${rel}  sha ${hex.slice(0, 12)}… → ${wantSha.slice(0, 12)}…`);
    return a + wantSha + c;
  });

  if (text !== before) {
    changed += 1;
    if (!CHECK) writeFileSync(path.join(ROOT, file), text, "utf8");
  }
}

for (const line of report) console.log("  " + line);
console.log(
  report.length
    ? `\n${CHECK ? "待同步" : "已同步"} ${report.length} 处`
    : "\nCREDITS / USAGE 与磁盘实物一致，无需改动",
);
process.exit(CHECK && report.length ? 1 : 0);
