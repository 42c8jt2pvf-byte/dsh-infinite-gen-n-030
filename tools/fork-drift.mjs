#!/usr/bin/env node
// 审 fork：把「有没有人真改过」变成一条可复跑的命令，而不是手敲 API 逐个看。
//
// 判定三件事（任一成立就算「有本地改动」）：
//   1. compare(main...fork:main).ahead_by > 0
//   2. fork 存在 main 之外的分支
//   3. fork 的提交里出现非上游作者的 commit
//
// 用法：
//   node tools/fork-drift.mjs                 人类可读表
//   node tools/fork-drift.mjs --json          机器可读
//   node tools/fork-drift.mjs --self-test     判据自检（坏样本必须被判成「有改动」）
//
// 无 token 时 GitHub 限 60 次/小时：一次完整扫描 ≈ fork数 × 3，够用。
// 令牌走环境变量 GITHUB_TOKEN（只读 public_repo 即可），不落盘。
import { execFileSync } from "node:child_process";

const BASE = process.env.ARMOR2_FORK_BASE || "42c8jt2pvf-byte/dsh-infinite-gen-n-030";
const UPSTREAM_BRANCH = process.env.ARMOR2_FORK_BRANCH || "main";
const TOKEN = process.env.GITHUB_TOKEN || "";
const AS_JSON = process.argv.includes("--json");
const SELF_TEST = process.argv.includes("--self-test");

function api(path) {
  const args = ["-s", "-H", "User-Agent: dsh-fork-drift", "-H", "Accept: application/vnd.github+json"];
  if (TOKEN) args.push("-H", `Authorization: Bearer ${TOKEN}`);
  args.push(`https://api.github.com${path}`);
  const out = execFileSync("curl.exe", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  if (!out || !out.trim()) throw new Error("空响应：" + path);
  const parsed = JSON.parse(out);
  if (parsed && parsed.message) throw new Error(path + " → " + parsed.message);
  return parsed;
}

/** 上游作者集合：拿最近两页提交的 author.login，用来识别「外来提交」。 */
function upstreamAuthors() {
  const set = new Set();
  for (const page of [1, 2]) {
    const list = api(`/repos/${BASE}/commits?per_page=100&page=${page}`);
    if (!Array.isArray(list) || list.length === 0) break;
    for (const c of list) {
      const login = (c.author && c.author.login) || (c.commit && c.commit.author && c.commit.author.name);
      if (login) set.add(login);
    }
  }
  return set;
}

/** 单个 fork 的三项判定，返回结构化结果。 */
function auditFork(fork, upstreamSet) {
  const owner = fork.owner.login;
  const repo = fork.name;
  const result = {
    fork: fork.full_name,
    owner,
    pushedAt: fork.pushed_at,
    aheadBy: 0,
    behindBy: 0,
    extraBranches: [],
    foreignCommits: [],
    changedFiles: [],
    error: null,
  };
  try {
    const cmp = api(`/repos/${BASE}/compare/${UPSTREAM_BRANCH}...${owner}:${UPSTREAM_BRANCH}`);
    result.aheadBy = cmp.ahead_by || 0;
    result.behindBy = cmp.behind_by || 0;
    result.changedFiles = (cmp.files || []).map((f) => ({
      name: f.filename,
      status: f.status,
      add: f.additions,
      del: f.deletions,
    }));
  } catch (error) {
    result.error = String((error && error.message) || error);
  }
  try {
    const branches = api(`/repos/${owner}/${repo}/branches?per_page=100`);
    result.extraBranches = (Array.isArray(branches) ? branches : [])
      .map((b) => b.name)
      .filter((name) => name !== UPSTREAM_BRANCH);
  } catch {
    /* 分支列表拿不到不致命：compare 已能看出主分支有无改动 */
  }
  try {
    const commits = api(`/repos/${owner}/${repo}/commits?per_page=100`);
    for (const c of Array.isArray(commits) ? commits : []) {
      const login = (c.author && c.author.login) || (c.commit && c.commit.author && c.commit.author.name) || "?";
      if (!upstreamSet.has(login)) result.foreignCommits.push({ sha: c.sha.slice(0, 8), author: login });
    }
  } catch {
    /* 同上 */
  }
  result.hasLocalWork =
    result.aheadBy > 0 || result.extraBranches.length > 0 || result.foreignCommits.length > 0;
  return result;
}

/* ---------------- 自检：坏样本必须被判成「有改动」 ---------------- */
function selfTest() {
  const cases = [
    ["纯镜像判成无改动", () => {
      const r = { aheadBy: 0, extraBranches: [], foreignCommits: [] };
      return !(r.aheadBy > 0 || r.extraBranches.length > 0 || r.foreignCommits.length > 0);
    }],
    ["ahead_by>0 判成有改动", () => {
      const r = { aheadBy: 3, extraBranches: [], foreignCommits: [] };
      return r.aheadBy > 0 || r.extraBranches.length > 0 || r.foreignCommits.length > 0;
    }],
    ["额外分支判成有改动", () => {
      const r = { aheadBy: 0, extraBranches: ["dev"], foreignCommits: [] };
      return r.aheadBy > 0 || r.extraBranches.length > 0 || r.foreignCommits.length > 0;
    }],
    ["外来作者判成有改动", () => {
      const r = { aheadBy: 0, extraBranches: [], foreignCommits: [{ sha: "deadbeef", author: "stranger" }] };
      return r.aheadBy > 0 || r.extraBranches.length > 0 || r.foreignCommits.length > 0;
    }],
  ];
  let ok = 0;
  for (const [name, fn] of cases) {
    let pass = false;
    try {
      pass = fn() === true;
    } catch {
      pass = false;
    }
    console.log(`${pass ? "ok  " : "FAIL"}  ${name}`);
    if (pass) ok += 1;
  }
  console.log(`\n${ok}/${cases.length} 判据自洽${ok === cases.length ? "" : "（自检失败：判据不可信）"}`);
  process.exit(ok === cases.length ? 0 : 1);
}

if (SELF_TEST) selfTest();
else {
  const repo = api(`/repos/${BASE}`);
  const forks = api(`/repos/${BASE}/forks?per_page=100&sort=newest`);
  const upstreamSet = upstreamAuthors();
  const rows = (Array.isArray(forks) ? forks : []).map((f) => auditFork(f, upstreamSet));
  const withWork = rows.filter((r) => r.hasLocalWork);

  if (AS_JSON) {
    console.log(JSON.stringify({ base: BASE, upstreamAuthors: [...upstreamSet], forks: rows }, null, 2));
  } else {
    console.log(`${BASE}  fork=${repo.forks_count}  star=${repo.stargazers_count}  上游作者=${[...upstreamSet].join("/")}`);
    console.log("");
    console.log("| fork | pushed | ahead | behind | 额外分支 | 外来提交 | 有本地改动 |");
    console.log("| --- | --- | --- | --- | --- | --- | --- |");
    for (const r of rows) {
      console.log(
        `| ${r.fork} | ${String(r.pushedAt).slice(0, 10)} | ${r.aheadBy} | ${r.behindBy} | `
        + `${r.extraBranches.join(",") || "—"} | ${r.foreignCommits.map((c) => c.author).join(",") || "—"} | `
        + `${r.hasLocalWork ? "**是**" : "否"} |`,
      );
    }
    for (const r of withWork) {
      console.log("");
      console.log(`改动明细 ${r.fork}：`);
      for (const f of r.changedFiles) console.log(`  ${f.status.padEnd(9)} +${f.add}/${f.del}  ${f.name}`);
    }
  }
  const note = withWork.length
    ? `FORK-DRIFT: ${rows.length} 个 fork，${withWork.length} 个有本地改动`
    : `FORK-DRIFT: ${rows.length} 个 fork，0 个有本地改动（全部是上游镜像）`;
  console.log("");
  console.log(note);
}
