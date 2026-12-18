# fork 同步

主仓库：`https://github.com/42c8jt2pvf-byte/dsh-infinite-gen-n-030`
当前版本：**v3.13.0**（tag `v3.13.0`，`engines.dsh = "0.3.0-rc.4"`）

## 一条命令跟上

fork 之后没改过东西（纯镜像），直接快进：

```bash
git remote add upstream https://github.com/42c8jt2pvf-byte/dsh-infinite-gen-n-030.git
git fetch upstream --tags --force
git checkout main
git merge --ff-only upstream/main
git push origin main
git push origin --tags
```

想直接拿指定版本：

```bash
git fetch upstream tag v3.13.0
git checkout -B main v3.13.0
git push --force-with-lease origin main
```

## 装到 DSH 里

```powershell
node install\install-armor2.mjs --app "C:\Path\To\DeepSeek Harness" --profile desktop
# 或者用手上的发布包
# releases/v3.13.0/local-dsh-infinite-gen-n-3.13.0.tgz
```

装完在 DSH 里硬刷新一次页面（Ctrl+Shift+R），侧栏盾牌 → 工作台「概览」应当显示
`v3.13.0`、`rev 20261218-genn2-059-one-dsh-version`。

## 版本约定：一个 DSH 版本对应一个插件版本

`bundle/package.json` 的 `engines.dsh` 是**精确版本串**，不是区间：

```json
"engines": { "dsh": "0.3.0-rc.4" },
"dsh": {
  "compat": {
    "policy": "one-dsh-version",
    "tested": ["0.3.0-rc.4"]
  }
}
```

| 你的宿主 | 结果 |
| --- | --- |
| 0.3.0-rc.4 | 加载 |
| 其它任何版本 | `incompatible-version` 拒绝加载 |

宿主换版本时插件直接装不上，而不是「装上了但功能少一块」。换宿主后要做的：

1. `node tools/upgrade-audit.mjs --asar=<新宿主 asar>` 看 8 条接缝是否还一致
2. `node test/seams.mjs`、`node test/host-compat.mjs` 复跑
3. 把 `engines.dsh` 与 `dsh.compat.tested` 都改成新版本号
4. `node tools/release.mjs --prune` 重新打包（旧的发布包会被删掉，只留新版本）
5. `git tag -f -m "vX.Y.Z" vX.Y.Z && git push origin vX.Y.Z`

`test/engines-all.mjs` 会守住这条约定：精确串、自满足、其余 8 个探测版本必须全部被拒、
`compat.tested` 恰好 1 条且等于声明、声明必须等于宿主实物版本。

## 旧版本已删除

远端 tag 从 20 个（`v2.0.0` → `v3.6.0`）清到只剩 `v3.13.0`；
`releases/` 目录同样只保留当前版本，`node tools/release.mjs --prune` 每次都会删掉旧的。

要装旧版本就从 commit 历史取，不要指望 tag：

```bash
git log --oneline --all | head -30      # 找目标 commit
git show <commit>:bundle/package.json   # 看那一版的 version 与 engines
```
