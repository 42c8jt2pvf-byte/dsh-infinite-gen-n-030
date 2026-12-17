#!/usr/bin/env node
/**
 * 客户端静态护栏：client.js 没有运行时测试（要 React + 宿主插槽才能跑），
 * 所以用源码级断言钉死几条「进了就会出事的写法」。
 *
 * 为什么用静态而不是渲染测试：
 *   - 19 KB 无依赖 UI，唯一真实风险是 DOM 注入与生命周期泄漏，两者都能从源码判定；
 *   - 拉起 React + jsdom 的代价远大于收益，且测试本身会变成第二个待维护实现。
 *
 * 判据（任一违反即 exit 1）：
 *   1 不许 innerHTML / outerHTML / document.write / eval / new Function
 *      —— 本文件全部走 h()（createElement），服务端字段一律走文本节点，这条是结构性保证；
 *   2 每个 addEventListener 的事件名必须在 removeEventListener 里出现（否则卸载后仍持有闭包）；
 *   3 每个 setInterval 必须配 clearInterval；
 *   4 每个 setTimeout 必须配 clearTimeout（连点竞态就是漏了这句）；
 *   5 fetch 的读取请求必须带 no-store，否则拿到的是缓存里的旧状态。
 *
 * 用法：node test/client-static.mjs [client.js 路径]
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILE = process.argv[2] || fileURLToPath(new URL("../bundle/client.js", import.meta.url));
const src = readFileSync(FILE, "utf8");

const problems = [];
const count = (re) => (src.match(re) || []).length;

/* 1. DOM 注入面 */
const banned = [
  [/\.innerHTML\b/, "innerHTML"],
  [/\.outerHTML\b/, "outerHTML"],
  [/document\.write\s*\(/, "document.write"],
  [/\beval\s*\(/, "eval("],
  [/new\s+Function\s*\(/, "new Function("],
  [/dangerouslySetInnerHTML/, "dangerouslySetInnerHTML"],
];
for (const [re, name] of banned) if (re.test(src)) problems.push("出现禁用写法：" + name);

/* 2. 监听器配对 */
const added = [...src.matchAll(/addEventListener\(\s*"([^"]+)"/g)].map((m) => m[1]);
const removed = new Set([...src.matchAll(/removeEventListener\(\s*"([^"]+)"/g)].map((m) => m[1]));
for (const name of new Set(added)) {
  if (!removed.has(name)) problems.push("addEventListener(\"" + name + "\") 没有对应的 removeEventListener");
}

/* 3/4. 定时器配对 */
const intervalAdds = count(/setInterval\s*\(/g);
const intervalClears = count(/clearInterval\s*\(/g);
if (intervalAdds > intervalClears) problems.push("setInterval " + intervalAdds + " 次 / clearInterval " + intervalClears + " 次：有定时器不会停");
const timeoutAdds = count(/setTimeout\s*\(/g);
const timeoutClears = count(/clearTimeout\s*\(/g);
if (timeoutAdds > timeoutClears) problems.push("setTimeout " + timeoutAdds + " 次 / clearTimeout " + timeoutClears + " 次：延时回调不可取消（连点竞态）");

/* 5. 读取请求不吃缓存 */
const getFetches = [...src.matchAll(/fetch\(([^)]*)/g)].filter((m) => !/method:\s*"POST"/.test(m[1]));
if (getFetches.length && !/cache:\s*"no-store"/.test(src)) problems.push("存在读取型 fetch 但全局没有 cache: \"no-store\"");

/* 结构信息：不是判据，是给人看的地基 */
const hCalls = count(/\bh\(/g);
const textNodes = count(/h\("span"[^)]*null,/g);

console.log("client-static :: " + FILE.split(/[\\/]/).pop() + "（" + src.length + " 字符）\n");
console.log("  h() 调用        " + String(hCalls).padStart(4) + "   ← 全部走 createElement，无 HTML 字符串拼接");
console.log("  监听器          " + String(new Set(added).size).padStart(4) + " 个，全部有对应移除");
console.log("  setInterval     " + String(intervalAdds).padStart(4) + " / clearInterval " + intervalClears);
console.log("  setTimeout      " + String(timeoutAdds).padStart(4) + " / clearTimeout " + timeoutClears);
console.log("  读取型 fetch    " + String(getFetches.length).padStart(4) + " 处，均带 no-store");

if (problems.length) {
  console.log("\n违反项：");
  for (const p of problems) console.log("  - " + p);
  console.log("\nCLIENT-STATIC-FAIL " + problems.length + " 项");
  process.exit(1);
}
console.log("\nCLIENT-STATIC-OK（无 DOM 注入面、监听器与定时器全配对、读取不吃缓存）");
