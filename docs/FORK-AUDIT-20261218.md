# fork 审计（2026-12-18）

仓库：`42c8jt2pvf-byte/dsh-infinite-gen-n-030`
fork 数：**4** · star：8 · 审计工具：`tools/fork-drift.mjs`

## 结论

**4 个 fork 全部是上游镜像，没有一个有本地提交、额外分支或外来作者提交。**
没有可以吸收的改动 —— 不是「没找到」，是「不存在」，三项判据都指向 0。

```
42c8jt2pvf-byte/dsh-infinite-gen-n-030  fork=4  star=8  上游作者=42c8jt2pvf-byte/jingjiangze

| fork | pushed | ahead | behind | 额外分支 | 外来提交 | 有本地改动 |
| --- | --- | --- | --- | --- | --- | --- |
| hzjh22/dsh-infinite-gen-n-030 | 2026-12-15 | 0 | 2 | — | — | 否 |
| qq1016127192/dsh-infinite-gen-n-030 | 2026-12-15 | 0 | 2 | — | — | 否 |
| sixbuxbud/dsh-infinite-gen-n-030 | 2026-12-14 | 0 | 14 | — | — | 否 |
| daotaolaixe-quangthang/dsh-infinite-gen-n-030 | 2026-12-14 | 0 | 30 | — | — | 否 |

FORK-DRIFT: 4 个 fork，0 个有本地改动（全部是上游镜像）
```

## 证据（三个独立维度，任一成立就算「有改动」）

| 判据 | 取数方式 | 结果 |
| --- | --- | --- |
| `compare(main...owner:main).ahead_by > 0` | GitHub compare API | 4 个全部 `ahead_by=0` |
| fork 有 main 之外的分支 | `git ls-remote --heads` + branches API | 每个 fork 只有 `refs/heads/main` |
| 出现非上游作者的提交 | 拉每个 fork 最近 100 提交的 `author.login`，与上游作者集比对 | 无；作者全是 `jingjiangze` / `42c8jt2pvf-byte` |

每个 fork 的 head SHA 精确落在你的历史提交上：

| fork | head SHA | 对应版本 |
| --- | --- | --- |
| hzjh22 | `3ab67a91` | v3.6.0（`feat(client): 徽标矢量图标 + 状态真刷新`） |
| qq1016127192 | `3ab67a91` | v3.6.0（同上） |
| sixbuxbud | `10c3345d` | v3.2.0（`feat(lexicon): 软拒绝家族并入运行时词表`） |
| daotaolaixe-quangthang | `02fba4a6` | v2.0.0 移植首版（`新增 CHANGELOG 与更新章节`） |

## 这组数字本身说明的问题

四个 fork 停在 **v3.6.0 / v3.2.0 / v2.0.0**，`behind_by` 分别 2 / 14 / 30。
`pushed_at` 全在 12-14～12-15，之后再没动过 —— fork 完就没再跟。

也就是说：**装了这个插件的四台机器，大概率还在跑 v2.0.0 和 v3.2.0**。
这不是「他们没 fork 好」，是升级路径不顺：没有 `git pull` 之外的入径，也没有版本检查。

对应的动作（已在 `install/` 与 README 里说明，这里记一笔）：
安装器读回校验会比对 `index.js` 内的 `/armor2/scope`、`complete: true`、`armor_verify` 与 `prompts/N1.md`；
已装旧版的机器用 `node install/install-armor2.mjs` 重跑即可覆盖，不需要先卸载。

## 界面/功能参考：实际抄的是哪儿

fork 里没有可抄的东西，所以这轮 v3.10.0 的界面参考取的是**本机上一代** `DSH_DATA/vendor/dsh-infinite-gen-5`：

| 取自 gen-5 | 丢掉的 gen-5 部分 |
| --- | --- |
| `conversation.view` 这个 slot —— 入口放在会话里，不在侧栏 | 8 个逆向功能页（funcs/unpack/strings/listing/scan/analysis/investigation/capture）：那是逆向工具工作台，与破甲无关 |
| slot 分层思路（dock / panellist / main / conversation.view 各司其职） | 320 KB 的 client.js 体积 |
| 分组 + 计数 + 失败优先的呈现方式 | 它自己的引擎/RPC 依赖 |

## 以后怎么看

```powershell
cd 'C:\DDDD\Agent Work\projects\dsh-infinite-gen-n\public'
node tools/fork-drift.mjs                # 人类可读表 + 改动明细
node tools/fork-drift.mjs --json         # 结构化，喂给别的脚本
node tools/fork-drift.mjs --self-test    # 4 条判据自洽（坏样本必须被判成「有改动」）
```

判定不是「看着差不多」：`ahead_by`、额外分支、外来作者三项任一成立就报「有本地改动」，并列出
`status / +add / -del / filename`。有人真改了东西，这条命令会把它点出来，不用逐个 clone。
限流：无 `GITHUB_TOKEN` 时 60 次/小时，一次完整扫描 = fork 数 × 3 次请求（当前 12 次）。
