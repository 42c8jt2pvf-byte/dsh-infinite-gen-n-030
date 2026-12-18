// 一次性取证：宿主 locale 服务的 subscribe / register 返回什么，slot 注册对未知名字的行为。
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const ASAR = "C:/DDDD/app/deepseek/resources/app.asar";

function readViaTool(pathPart) {
  return execFileSync("node", ["tools/asar-grep.mjs", "read", pathPart], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function around(text, needle, before = 120, after = 420) {
  const i = text.indexOf(needle);
  if (i < 0) return null;
  return text.slice(Math.max(0, i - before), Math.min(text.length, i + after));
}

const locale = readViaTool("dsh-client-locale/lib/client.js");
console.log("=== locale client.js 长度 " + locale.length + " ===");

for (const needle of ["subscribe(", "register(", "getSnapshot", "installLocale"]) {
  const ctx = around(locale, needle, 80, 360);
  console.log("\n--- " + needle + " ---");
  console.log(ctx ? ctx.replace(/\s+/g, " ").slice(0, 460) : "（未找到）");
}

// slot 注册：未知 slot 名会怎样
const slots = readViaTool("dsh-client-slots/lib/client.js");
console.log("\n=== slots client.js 长度 " + slots.length + " ===");
for (const needle of ["inject(", "register(", "unknown slot", "not registered"]) {
  const ctx = around(slots, needle, 80, 320);
  console.log("\n--- " + needle + " ---");
  console.log(ctx ? ctx.replace(/\s+/g, " ").slice(0, 420) : "（未找到）");
}
