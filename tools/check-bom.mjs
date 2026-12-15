// check-bom.mjs —— DSH profile / home 的 UTF-8 BOM 体检与修复
//
// 背景：Windows PowerShell 5.1 的 `Set-Content -Encoding UTF8` / `Out-File -Encoding UTF8`
// 会写 BOM（EF BB BF）。DSH 启动时用 JSON.parse 读 profile 的 package.json，
// BOM 直接抛 `SyntaxError: Unexpected token '\uFEFF'`，进程起不来。
//
// 用法：
//   node tools/check-bom.mjs                          # 用 DSH_HOME，或 ~/.dsh
//   node tools/check-bom.mjs --dsh-home "C:\...\dsh-home"
//   node tools/check-bom.mjs --dsh-home ... --fix      # 剥 BOM（原子替换）
//   node tools/check-bom.mjs --dsh-home ... --json     # 机器可读
//
// 退出码：0 = 无 BOM（或 --fix 后已全部修好）；1 = 存在 BOM（未修或修不动）；2 = 参数/路径错误

import { existsSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf("--" + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes("--" + name);

const home = resolve(opt("dsh-home", process.env.DSH_HOME || join(homedir(), ".dsh")));
if (!existsSync(home)) {
  console.error(`[check-bom] DSH_HOME 不存在：${home}`);
  process.exit(2);
}

/** 需要检查的文件：home 根下 .json、profiles/<p>/ 下的 manifest 与 patch、state/ 与 storages/ 下的 json。 */
function targets() {
  const out = [];
  const push = (p) => {
    try {
      if (existsSync(p) && statSync(p).isFile()) out.push(p);
    } catch {
      /* 权限/竞态：跳过 */
    }
  };
  const walk = (dir, filter, depth) => {
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const p = join(dir, entry.name);
      if (entry.isFile() && filter(entry.name)) out.push(p);
      else if (entry.isDirectory() && depth > 0 && !entry.name.startsWith(".") && entry.name !== "node_modules") walk(p, filter, depth - 1);
    }
  };

  // home 根：.dsh-infinite-gen-n.json / .dsh-armor2.json / .env 不动，只查 json
  walk(home, (n) => n.endsWith(".json"), 0);
  for (const dir of ["state", "storages", "config"]) walk(join(home, dir), (n) => n.endsWith(".json"), 1);

  // profiles：manifest + cordis patch（yml 也要查，BOM 同样会让 yaml 解析出脏键）
  let profiles = [];
  try {
    profiles = readdirSync(join(home, "profiles"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    /* 没有 profiles 目录 */
  }
  for (const name of profiles) {
    const dir = join(home, "profiles", name);
    push(join(dir, "package.json"));
    push(join(dir, "cordis.yml"));
    push(join(dir, "cordis.patch.yml"));
    push(join(dir, "pnpm-workspace.yaml"));
    walk(dir, (n) => /^cordis.*\.ya?ml$/.test(n) || n === "package.json", 1);
  }
  return [...new Set(out)];
}

function hasBom(file) {
  try {
    const fd = readFileSync(file);
    return fd.length >= 3 && fd[0] === BOM[0] && fd[1] === BOM[1] && fd[2] === BOM[2];
  } catch {
    return false;
  }
}

function stripBom(file) {
  const buf = readFileSync(file);
  const before = buf.length;
  const next = buf.subarray(3);
  const tmp = file + ".tmp-bomfix-" + process.pid;
  writeFileSync(tmp, next);
  try {
    renameSync(tmp, file);
  } catch (error) {
    try {
      unlinkSync(tmp);
    } catch {
      /* 清理失败不影响结论 */
    }
    throw error;
  }
  // 修完回读，确认首字节不再是 EF
  const check = readFileSync(file);
  if (check.length >= 3 && check[0] === 0xef && check[1] === 0xbb && check[2] === 0xbf) {
    throw new Error("剥离后仍有 BOM");
  }
  // .json 顺手验一次可解析
  let jsonOk = null;
  if (/\.json$/i.test(file)) {
    try {
      JSON.parse(check.toString("utf8"));
      jsonOk = true;
    } catch (error) {
      jsonOk = String((error && error.message) || error);
    }
  }
  return { before, after: check.length, jsonOk };
}

const files = targets();
const found = files.filter(hasBom);
const fix = flag("fix");
const json = flag("json");
const report = { dshHome: home, scanned: files.length, bom: [], fixed: [], failed: [], jsonBroken: [] };

for (const file of found) {
  report.bom.push({ path: file, bytes: statSync(file).size });
  if (fix) {
    try {
      const r = stripBom(file);
      report.fixed.push({ path: file, before: r.before, after: r.after });
      if (r.jsonOk !== null && r.jsonOk !== true) report.jsonBroken.push({ path: file, error: r.jsonOk });
    } catch (error) {
      report.failed.push({ path: file, error: String((error && error.message) || error) });
    }
  }
}

// 无 BOM 的 .json 一律做一次解析体检（可能不是 BOM 引起，仍会导致启动失败）；
// 有 BOM 的交给上面 --fix 分支处理，避免重复报告
{
  const withBom = new Set(found);
  for (const file of files.filter((f) => /\.json$/i.test(f) && !withBom.has(f))) {
    try {
      JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      report.jsonBroken.push({ path: file, error: String((error && error.message) || error) });
    }
  }
}

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`[check-bom] DSH_HOME = ${home}`);
  console.log(`[check-bom] 扫描 ${report.scanned} 个文件`);
  for (const b of report.bom) console.log(`BOM    ${b.path}  ${b.bytes}B`);
  for (const f of report.fixed) console.log(`FIXED  ${f.path}  ${f.before}B -> ${f.after}B`);
  for (const f of report.failed) console.log(`FAIL   ${f.path}  ${f.error}`);
  for (const j of report.jsonBroken) console.log(`BADJSON ${j.path}  ${j.error}`);
  if (!report.bom.length && !report.jsonBroken.length) console.log("[check-bom] OK  no BOM found");
  else if (!report.bom.length) console.log(`[check-bom] 无 BOM，但有 ${report.jsonBroken.length} 个 JSON 解析失败（见上）`);
  else if (!fix) console.log("[check-bom] 加 --fix 就地剥离（原子替换，先写 .tmp-<pid> 再 rename）");
  else if (!report.failed.length) console.log("[check-bom] 全部已修；重启 DSH 生效");
}

process.exit(report.failed.length || (!fix && report.bom.length) || report.jsonBroken.length ? 1 : 0);
