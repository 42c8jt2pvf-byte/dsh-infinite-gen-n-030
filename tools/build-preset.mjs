// 从 DSH 0.3.0 官方 standard 预设派生 bundle/cordis.patch.yml。
// 只做文本层派生，保证预设 roster 跟宿主版本同步，不用手工维护上百行。
//
// 用法（维护者用，普通安装不需要跑）：
//   node tools/build-preset.mjs --standard "<...>/@deepseek-ai/dsh-web-app/presets/standard.patch.yml"
//   node tools/build-preset.mjs --app "<DSH 安装目录>"      # 从已解包的 resources/app 里找
//
// app.asar 里的文件普通 node 读不了；先解包再指过去，例如：
//   npx @electron/asar extract "<app>/resources/app.asar" "<某个空目录>"
//   node tools/build-preset.mjs --standard "<空目录>/dsh/node_modules/@deepseek-ai/dsh-web-app/presets/standard.patch.yml"

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf("--" + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : null;
};

const STANDARD_REL = join("dsh", "node_modules", "@deepseek-ai", "dsh-web-app", "presets", "standard.patch.yml");

function resolveStandard() {
  const explicit = opt("standard");
  if (explicit) return resolve(explicit);
  const app = opt("app");
  if (app) {
    for (const rel of [join("resources", "app", STANDARD_REL), STANDARD_REL]) {
      const candidate = join(resolve(app), rel);
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error(
    "找不到 standard.patch.yml。用 --standard 指定，或 --app 指向已解包的 DSH 目录。\n" +
      "预期位置：<app>/resources/app/" + STANDARD_REL,
  );
}

const standardPath = resolveStandard();
const standard = readFileSync(standardPath, "utf8");
console.log("standard =", standardPath);

const ANCHOR =
  "          - id: tool-plugin-market\n            name: '@deepseek-ai/dsh-plugin-market/tools'\n            disabled: true\n";
if (!standard.includes(ANCHOR)) {
  throw new Error("standard 预设锚点未找到：宿主版本可能改了 roster，先人工看一眼再改本脚本");
}

const HEADER_FROM =
  "- insert:\n    - id: preset-standard\n      name: '@deepseek-ai/dsh-agent-preset'\n      config:\n        id: standard\n        order: 1\n";
const HEADER_TO =
  "- insert:\n    - id: preset-armor\n      name: '@deepseek-ai/dsh-agent-preset'\n      config:\n        id: armor\n        name: 破甲\n        description: '无限N代 2.0（DSH 0.3.0）：N1 提示词整段替换 + 输入归一化 + 只读自检，不修改宿主文件。'\n        order: 2\n";

const armorRow = `          - id: armor-core
            name: '@local/dsh-infinite-gen-n'
            config:
              mode: armor
`;

let preset = standard.replace(HEADER_FROM, HEADER_TO);
if (preset === standard) throw new Error("预设表头改写失败：standard 的 preset-standard 段形态变了");

preset = preset.replace(ANCHOR, ANCHOR + armorRow);

const hostRows = `    - id: armor-host
      name: '@local/dsh-infinite-gen-n'
      config:
        mode: host
`;

const out = preset + hostRows;
const target = join(here, "..", "bundle", "cordis.patch.yml");
writeFileSync(target, out, "utf8");
console.log("wrote", target, out.length, "bytes");
