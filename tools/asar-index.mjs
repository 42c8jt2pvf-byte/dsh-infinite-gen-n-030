#!/usr/bin/env node
/**
 * 从 app.asar 里读出「随宿主打包的 @deepseek-ai 包名清单」。
 *
 * 为什么不用 npx asar：那要装 @electron/asar；asar 的文件头格式就四行，纯 Node 十行能读完。
 *
 * 布局（Electron asar）：
 *   offset 0  uint32  4                       （pickle 长度字段的长度）
 *   offset 4  uint32  headerPickleSize
 *   offset 8  uint32  jsonSize + paddingInfo
 *   offset 12 uint32  jsonSize
 *   offset 16  char[] JSON 头（files 树）
 *
 * 用法：
 *   node tools/asar-index.mjs                          # 打印清单（JSON）
 *   node tools/asar-index.mjs --check A B ...           # 逐个检查包是否存在，缺失 exit 1
 *   node tools/asar-index.mjs --extract <内部路径>       # 导出单个文件到 stdout
 *   node tools/asar-index.mjs --extract <路径> --out F   # 导出到文件 F
 *   node tools/asar-index.mjs --find <正则>             # 按路径正则找文件（含大小）
 *   环境变量 DSH_ASAR 可覆盖 asar 路径。
 */

import { open } from "node:fs/promises";

export const DEFAULT_ASAR = "C:/DDDD/app/deepseek/resources/app.asar";

/** 读 asar 头，返回 { files, packages } —— packages 是 `@deepseek-ai/*` 的一级目录名集合。 */
export async function readAsarPackages(asarPath = process.env.DSH_ASAR || DEFAULT_ASAR) {
  const fh = await open(asarPath, "r");
  try {
    const head = Buffer.alloc(16);
    await fh.read(head, 0, 16, 0);
    const jsonLen = head.readUInt32LE(12);
    const buf = Buffer.alloc(jsonLen);
    await fh.read(buf, 0, jsonLen, 16);
    const header = JSON.parse(buf.toString("utf8"));
    const scope = header.files?.dsh?.files?.node_modules?.files?.["@deepseek-ai"]?.files || {};
    const rootScope = header.files?.node_modules?.files?.["@deepseek-ai"]?.files || {};
    return {
      asarPath,
      files: header.files || {},
      packages: new Set([...Object.keys(scope), ...Object.keys(rootScope)]),
    };
  } finally {
    await fh.close();
  }
}

/** `@deepseek-ai/dsh-tool-fs/search` → `dsh-tool-fs`；非该 scope 返回 null。 */
export function packageOf(spec) {
  const m = String(spec || "").match(/^@deepseek-ai\/([^/]+)/);
  return m ? m[1] : null;
}

/** 走一遍 asar 头，返回 [{ path, size, offset }]。 */
export async function listAsarEntries(asarPath = process.env.DSH_ASAR || DEFAULT_ASAR) {
  const { files } = await readAsarPackages(asarPath);
  const out = [];
  const walk = (node, prefix) => {
    for (const [name, child] of Object.entries(node.files || {})) {
      const p = prefix + "/" + name;
      if (child.files) walk(child, p);
      else out.push({ path: p, size: child.size, offset: child.offset });
    }
  };
  walk({ files }, "");
  return out;
}

/** 读 asar 内单个文件的字节（offset 相对数据区起点，即 16 + jsonLen 之后对齐的 dataStart）。 */
export async function readAsarFile(entry, asarPath = process.env.DSH_ASAR || DEFAULT_ASAR) {
  const fh = await open(asarPath, "r");
  try {
    const head = Buffer.alloc(16);
    await fh.read(head, 0, 16, 0);
    const jsonLen = head.readUInt32LE(12);
    // asar 数据区起点 = 16 + jsonLen，且按 4 字节对齐
    const dataStart = 8 + head.readUInt32LE(4);
    const buf = Buffer.alloc(entry.size);
    await fh.read(buf, 0, entry.size, dataStart + Number(entry.offset));
    return buf;
  } finally {
    await fh.close();
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const args = process.argv.slice(2);
  const { packages, asarPath } = await readAsarPackages();
  const sorted = [...packages].sort();
  if (args[0] === "--find") {
    const re = new RegExp(args[1] || ".", "i");
    const hits = (await listAsarEntries()).filter((e) => re.test(e.path));
    console.log("asar :: 匹配 " + hits.length + " 个文件");
    for (const h of hits.slice(0, 60)) console.log(String(h.size).padStart(9) + "  " + h.path);
    process.exit(0);
  }
  if (args[0] === "--extract") {
    const target = args[1];
    const entries = await listAsarEntries();
    const hit = entries.find((e) => e.path === target) || entries.find((e) => e.path.endsWith(target));
    if (!hit) {
      console.error("asar 里没有：" + target);
      process.exit(1);
    }
    const bytes = await readAsarFile(hit);
    const outIdx = args.indexOf("--out");
    if (outIdx > 0 && args[outIdx + 1]) {
      const { writeFileSync, mkdirSync } = await import("node:fs");
      const { dirname } = await import("node:path");
      mkdirSync(dirname(args[outIdx + 1]), { recursive: true });
      writeFileSync(args[outIdx + 1], bytes);
      console.log("导出 " + hit.path + " → " + args[outIdx + 1] + "（" + bytes.length + " B）");
    } else {
      process.stdout.write(bytes);
    }
    process.exit(0);
  }
  if (args[0] === "--check") {
    const wanted = args.slice(1).map(packageOf).filter(Boolean);
    const missing = [...new Set(wanted)].filter((p) => !packages.has(p));
    console.log("asar :: " + asarPath);
    console.log("  打包内 @deepseek-ai 包 " + sorted.length + " 个；检查 " + new Set(wanted).size + " 个引用");
    if (missing.length) {
      console.log("  缺失：" + missing.join(", "));
      process.exit(1);
    }
    console.log("  全部存在");
    process.exit(0);
  }
  console.log(JSON.stringify({ asarPath, count: sorted.length, packages: sorted }, null, 2));
}
