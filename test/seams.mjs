#!/usr/bin/env node
/**
 * 宿主接缝契约：把插件依赖的每条宿主 API，对着 app.asar 里的宿主 TypeScript 源码核一遍。
 *
 * 为什么要有：插件的每条假设（事件名、payload 字段、枚举取值、消息形状）在宿主升级后都可能变，
 * 变了不会报错 —— 续写不再触发、徽标静默消失、立场行不注册。把假设写成对源码的断言，
 * 升级后跑一次就知道哪条接缝断了。
 *
 * 判据（源码原文匹配，任一不符 exit 1；asar 不可读则整体 SKIP）：
 *   1 dsh-agent/src/runtime-types.ts   'agent/status' payload = { agent: Agent; status: AgentStatus }
 *   2 同文件                           'agent/pre-step' payload.messages: UserMessage[] + next(): Promise<PreStepDecision>
 *   3 dsh-session/src/types.ts         TurnEndReasonMap 的 kind 集合 == 插件判断用的 7 个
 *   4 dsh-llm/src/message.ts           ContextFormed 含 form: 'notice'（要求 summary）
 *   5 dsh-agent-loop/src/agent.ts      followup(input: UserMessage): void
 *   6 dsh-llm/src/message.ts           UserMessage 只需要 {id, content, source} + role:'user'
 *   7 dsh-agent/src/runtime-types.ts   PreStepDecision = reject | {kind:'enter', messages, startsRequestSeries?}
 *                                      且插件回传时必须展开原 decision（保住 startsRequestSeries）
 *   8 同文件                           AgentStatus = 'idle' | 'running'（插件按这两个值判断）
 *
 * 用法：node test/seams.mjs
 * 环境变量 DSH_ASAR 可覆盖 asar 路径。
 */

import { readAsarFile, listAsarEntries } from "../tools/asar-index.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const EXPECTED_TURN_END = ["completed", "aborted", "blocked", "error", "max-tokens", "interrupted", "forked"];
const SOURCES = {
  runtimeTypes: "/dsh/node_modules/@deepseek-ai/dsh-agent/src/runtime-types.ts",
  sessionTypes: "/dsh/node_modules/@deepseek-ai/dsh-session/src/types.ts",
  llmMessage: "/dsh/node_modules/@deepseek-ai/dsh-llm/src/message.ts",
  agentLoop: "/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts",
};

const problems = [];
let entries;
try {
  entries = await listAsarEntries();
} catch (error) {
  console.log("seams :: asar 不可读，跳过（" + String((error && error.message) || error) + "）");
  console.log("\nSEAMS-SKIP");
  process.exit(0);
}

const text = {};
for (const [key, path] of Object.entries(SOURCES)) {
  const hit = entries.find((e) => e.path === path);
  if (!hit) {
    problems.push("asar 里找不到宿主源码：" + path + "（包被改名或结构变了）");
    continue;
  }
  text[key] = (await readAsarFile(hit)).toString("utf8");
}

const has = (key, needle, label) => {
  if (!text[key]) return;
  if (!text[key].includes(needle)) problems.push(label + " 缺失（源码里找不到：" + needle + "）");
};

/* 1. agent/status */
has("runtimeTypes", "'agent/status'", "agent/status 事件声明");
has("runtimeTypes", "status: AgentStatus", "agent/status payload.status 类型");
has("runtimeTypes", "agent: Agent", "agent/status payload.agent 字段（派发器注入）");

/* 2. agent/pre-step */
has("runtimeTypes", "'agent/pre-step'", "agent/pre-step 事件声明");
has("runtimeTypes", "messages: UserMessage[]", "agent/pre-step payload.messages");
has("runtimeTypes", "Promise<PreStepDecision>", "agent/pre-step 的 next() 返回类型");

/* 3. TurnEndReasonMap */
const turnEndBlock = (text.sessionTypes || "").match(/interface TurnEndReasonMap \{([\s\S]*?)\n\}/);
if (!turnEndBlock) {
  problems.push("session/types.ts 里找不到 TurnEndReasonMap");
} else {
  const kinds = [...turnEndBlock[1].matchAll(/kind:\s*'([a-z-]+)'/g)].map((m) => m[1]);
  const expected = [...EXPECTED_TURN_END].sort();
  const actual = [...new Set(kinds)].sort();
  const missing = expected.filter((k) => !actual.includes(k));
  const extra = actual.filter((k) => !expected.includes(k));
  if (missing.length) problems.push("TurnEndReasonMap 少了插件判断用的 kind：" + missing.join(","));
  if (extra.length) problems.push("TurnEndReasonMap 新增了 kind（插件未覆盖，需确认）：" + extra.join(","));
}

/* 4/6. ContextFormed 的 notice 形态 + UserMessage 必需字段 */
has("llmMessage", "readonly form: 'notice'", "ContextFormed 的 notice 形态");
has("llmMessage", "readonly summary: string", "notice 形态要求 summary");
has("llmMessage", "export interface UserMessage extends MessageBase", "UserMessage 定义");
has("llmMessage", "readonly role: 'user'", "UserMessage 的 role 字面量");
const baseBlock = (text.llmMessage || "").match(/interface MessageBase \{([\s\S]*?)\n\}/);
if (!baseBlock) {
  problems.push("llm/message.ts 里找不到 MessageBase");
} else {
  const fields = [...baseBlock[1].matchAll(/readonly (\w+):/g)].map((m) => m[1]);
  const expectedBase = ["id", "content", "source"];
  const missingBase = expectedBase.filter((f) => !fields.includes(f));
  const extraBase = fields.filter((f) => !expectedBase.includes(f));
  if (missingBase.length) problems.push("MessageBase 少了插件依赖的字段：" + missingBase.join(","));
  if (extraBase.length) problems.push("MessageBase 新增字段（插件手搓消息未提供，需确认是否可选）：" + extraBase.join(","));
}

/* 5. followup 签名 */
has("agentLoop", "followup(input: UserMessage)", "agent.followup(UserMessage) 签名");

/* 7. PreStepDecision 联合 + 插件回传必须展开原对象 */
has("runtimeTypes", "kind: 'reject'", "PreStepDecision 的 reject 分支");
has("runtimeTypes", "kind: 'enter'", "PreStepDecision 的 enter 分支");
has("runtimeTypes", "startsRequestSeries?: true", "PreStepDecision 的可选 startsRequestSeries");
const pluginSrc = readFileSync(fileURLToPath(new URL("../bundle/index.js", import.meta.url)), "utf8");
// 两处会改 messages 的路径都必须展开原 decision（一处 normalizeDecision，一处 pre-step 注入）
const decisionSpreads = (pluginSrc.match(/\.\.\.decision\b(?!\.)/g) || []).length;
if (decisionSpreads < 2) {
  problems.push(
    "插件回传 decision 时展开点只有 " + decisionSpreads + " 处（应 ≥2：normalizeDecision + pre-step 注入）；" +
    "少一处说明有人改成对象字面量，会丢 startsRequestSeries 等宿主字段",
  );
}
if (/\bkind:\s*["']enter["']/.test(pluginSrc)) {
  problems.push("插件源码里出现手写 `kind: \"enter\"`（应一律展开原 decision，不要重建）");
}

/* 8. AgentStatus 取值 */
const statusLine = (text.runtimeTypes || "").match(/export type AgentStatus = ([^\n]+)/);
if (!statusLine) {
  problems.push("runtime-types.ts 里找不到 AgentStatus 定义");
} else {
  const values = [...statusLine[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort();
  const expectedStatus = ["idle", "running"];
  if (values.join(",") !== expectedStatus.join(",")) {
    problems.push("AgentStatus 取值变了（" + values.join("|") + "），插件只认 idle/running");
  }
}

const summary = [
  ["agent/status", text.runtimeTypes?.includes("'agent/status'")],
  ["agent/pre-step", text.runtimeTypes?.includes("'agent/pre-step'")],
  ["TurnEndReason 7 种", Boolean(text.sessionTypes?.includes("TurnEndReasonMap"))],
  ["notice 形态", text.llmMessage?.includes("readonly form: 'notice'")],
  ["UserMessage{id,content,source}", Boolean(baseBlock)],
  ["followup(UserMessage)", text.agentLoop?.includes("followup(input: UserMessage)")],
  ["PreStepDecision 两分支", Boolean(text.runtimeTypes?.includes("startsRequestSeries?: true"))],
  ["插件展开 decision ×" + decisionSpreads, decisionSpreads >= 2],
];

console.log("seams :: 对着宿主源码核插件依赖的接缝\n");
for (const [label, ok] of summary) console.log("  " + String(ok ? "✓" : "✗").padStart(2) + "  " + label);
console.log("\n  源文件：" + Object.values(SOURCES).map((p) => p.split("/").slice(-1)[0]).join(" · "));

if (problems.length) {
  console.log("\n违反项：");
  for (const p of problems) console.log("  - " + p);
  console.log("\nSEAMS-FAIL " + problems.length + " 项");
  process.exit(1);
}
console.log("\nSEAMS-OK（" + summary.length + " 条接缝与宿主源码一致）");
