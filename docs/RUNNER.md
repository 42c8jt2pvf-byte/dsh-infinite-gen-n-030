# self-hosted runner（宿主层判据）

`ci-host.yml` 需要一台装了 DSH 的机器，因为那 5 项判据要读真实 `app.asar` 与 profile 装态：

```
tools/test-all.mjs --layer=host
  engines-all.mjs        钉住的 DSH 版本 == app.asar 里 dsh-base 的版本
  seams.mjs              8 条接缝与宿主源码一致
  wiring.mjs             roster / 描述 / 索引 / patch / asar 包名五处咬合
  host-compat.mjs        26 条契约与宿主实物一致
  installed-parity.mjs   装态 vs 仓库（sha / 版本 / REVISION / tarball / 导出）
```

托管 runner 上没有这些东西，硬跑只会得到「文件不存在」。所以这一层单独一个 workflow，
label 是 `dsh-host`。

## 注册（Windows，一次性）

```powershell
# 1 拿注册令牌（1 小时有效）
#    https://github.com/<owner>/<repo>/settings/actions/runners/new
#    或者 API：POST /repos/{owner}/{repo}/actions/runners/registration-token

# 2 下载 runner（版本以 releases/latest 为准）
$dir = 'C:\DDDD\Agent Work\ops\gh-runner'
New-Item -ItemType Directory $dir -Force | Out-Null
curl.exe -sL -o "$env:TEMP\runner.zip" `
  https://github.com/actions/runner/releases/download/v2.339.1/actions-runner-win-x64-2.339.1.zip
Expand-Archive "$env:TEMP\runner.zip" -DestinationPath $dir -Force

# 3 配置（labels 必须含 dsh-host）
cd $dir
.\config.cmd --url https://github.com/<owner>/<repo> `
  --token <注册令牌> --labels "dsh-host,windows" --name "dsh-host-01" --unattended --replace
```

启动：

```powershell
# 前台（调试用）
.\run.cmd

# 后台（注意：不要用 Start-Process，见下面那条坑）
cd /d "C:\DDDD\Agent Work\ops\gh-runner" && start "gh-runner" /b run.cmd > runner.out.log 2> runner.err.log
```

装成服务（需要管理员，掉线自动重启）：

```powershell
.\svc.cmd install
.\svc.cmd start
```

## 踩过的坑

**`Start-Process` 启动会崩**：

```
Start-Process : 已添加项。字典中的关键字:"NO_PROXY"所添加的关键字:"no_proxy"
```

原因：这台机器的环境里同时有 `NO_PROXY`/`no_proxy`、`HTTP_PROXY`/`http_proxy`、
`HTTPS_PROXY`/`https_proxy` 三组大小写重复的变量。PowerShell 的 `Start-Process` 复制环境块时
按大小写不敏感处理，撞键直接抛。`config.cmd`/`run.cmd` 走 `cmd.exe` 不受影响，
所以用 `cmd /c start /b run.cmd` 绕过。

**注册成功但一直 offline**：就是上面那条——`config.cmd` 报 `Runner successfully added` 只说明
注册完成，进程没起来仍然是 `offline`。以 `GET /actions/runners` 的 `status` 为准：

```
name=dsh-host-01 status=online busy=False labels=self-hosted,Windows,X64,dsh-host
进程：Runner.Listener（pid 会变）
日志：Listening for Jobs
```

## 这台机器的现状

| 项 | 值 |
| --- | --- |
| runner 目录 | `C:\DDDD\Agent Work\ops\gh-runner`（工作区 `ops/` 下，不入仓库） |
| 名称 / 标签 | `dsh-host-01` / `self-hosted, Windows, X64, dsh-host` |
| 版本 | 2.339.1 |
| 状态 | online（进程启动方式：`cmd /c start /b run.cmd`） |
| 判据默认路径 | `app.asar` = `C:\DDDD\app\deepseek\resources\app.asar`；`DSH_HOME` = `C:\DDDD\app\DSH-data\dsh-home` |

工作目录会在 runner 目录下生成 `_work/`，每次 checkout 一份仓库副本。

## ci-host.yml 的触发

| 触发 | 条件 |
| --- | --- |
| `workflow_run` | `ci` 完成后，且 `conclusion == success`（检出主 CI 那个 commit） |
| `workflow_dispatch` | 手动，始终跑 |
| `schedule` | 每天 20:00 UTC（04:00 +08） |

宿主层**不允许**带 `--allow-no-host`：这台机器就是宿主，缺环境就该红。
