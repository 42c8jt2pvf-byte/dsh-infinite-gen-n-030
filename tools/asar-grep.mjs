#!/usr/bin/env node
// 从 app.asar 里直接读文件并搜索，不整包解压。
// asar 格式：8 字节头（4 字节 pickle 头 + 4 字节 JSON 长度）+ JSON 目录 + 拼接的文件数据。
// 用法：
//   node tools/asar-grep.mjs list <子串>                列出路径
//   node tools/asar-grep.mjs grep <文件路径子串> <正则>  搜内容，打命中行
//   node tools/asar-grep.mjs read <完整路径>            整文件打印
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ASAR = process.env.ARMOR2_ASAR || "C:/DDDD/app/deepseek/resources/app.asar";

function openAsar(file) {
  const buf = readFileSync(file);
  const jsonSize = buf.readUInt32LE(12);
  const header = JSON.parse(buf.subarray(16, 16 + jsonSize).toString("utf8"));
  const dataStart = 8 + buf.readUInt32LE(4);
  return { buf, header, dataStart };
}

/** 递归遍历 asar 目录树，产出 { path, offset, size } 形式的文件条目。 */
function* walk(node, prefix = "") {
  for (const [name, entry] of Object.entries(node.files || {})) {
    const p = prefix ? prefix + "/" + name : name;
    if (entry.files) yield* walk(entry, p);
    else yield { path: p, offset: entry.offset, size: entry.size, unpacked: !!entry.unpacked };
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const { buf, header, dataStart } = openAsar(ASAR);

if (cmd === "list") {
  const needle = (rest[0] || "").toLowerCase();
  let n = 0;
  for (const f of walk(header)) {
    if (needle && !f.path.toLowerCase().includes(needle)) continue;
    console.log(`${String(f.size).padStart(9)}  ${f.path}`);
    n += 1;
  }
  console.log(`\n共 ${n} 条`);
} else if (cmd === "read" || cmd === "grep") {
  const needle = cmd === "grep" ? rest[0] : rest[0];
  const re = cmd === "grep" ? new RegExp(rest[1], "u") : null;
  let files = 0;
  let hits = 0;
  for (const f of walk(header)) {
    if (!f.path.includes(needle)) continue;
    if (f.unpacked || f.size === 0) continue;
    const body = buf.subarray(dataStart + Number(f.offset), dataStart + Number(f.offset) + f.size).toString("utf8");
    files += 1;
    if (cmd === "read") {
      console.log(`===== ${f.path} (${f.size} B) =====`);
      console.log(body);
    } else {
      const lines = body.split("\n");
      lines.forEach((line, i) => {
        if (re.test(line)) {
          hits += 1;
          console.log(`${f.path}:${i + 1}: ${line.trim().slice(0, 400)}`);
        }
      });
    }
  }
  if (cmd === "grep") console.log(`\n${files} 文件 · ${hits} 命中`);
} else {
  console.error("用法: list <子串> | grep <路径子串> <正则> | read <路径子串>");
  process.exit(2);
}
