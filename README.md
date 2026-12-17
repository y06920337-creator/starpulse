# 星速榜 · StarPulse

一个每天自动更新的 GitHub「周升星」排行榜：只统计近一年新建的项目，用真实 star 增量排名。

- 站点：GitHub Pages 静态页面（手机 / 桌面浏览器均可）
- 采集：GitHub Actions 每天北京时间 08:30 自动运行
- 周增：今日 star 数 − 7 天前 star 数
- 邮件：每周一北京时间 09:00 发送 Top 10 到邮箱
- 筛选：支持搜索、语言、最低总星、最低周增、创建时间，并可按周增 / 总星 / 创建时间排序；筛选条件会同步到 URL
- 分享：页面内一键生成当前筛选和排序结果前 10 个项目的图片

## 为什么需要等 7 天

GitHub 不提供历史 star 数。StarPulse 每天记录一次所有候选项目的 star 快照，存到 `data/snapshots/`；连续积累 7 天后，才会出现第一份完整周榜。首周页面会显示积累进度，之后每天更新。

## 目录结构

```text
starpulse/
├── config.json                      # 阈值、排除规则、时间窗口
├── scripts/build.py                 # 采集快照 + 生成榜单
├── scripts/send_email.py            # 发送每周邮件
├── data/snapshots/YYYY-MM-DD.json.gz # 每日 star 快照
├── docs/
│   ├── index.html                   # 页面
│   ├── assets/style.css
│   ├── assets/app.js
│   ├── data/leaderboard.json        # 前端读取的榜单数据
│   └── favicon.svg
└── .github/workflows/
    ├── update.yml                   # 每日采集
    └── weekly-email.yml             # 每周邮件
```

## 本地预览

在项目目录执行：

```bash
python3 -m http.server 8000 --directory docs
```

浏览器打开 <http://localhost:8000>。只需要 Python 3，不依赖 Node 或构建工具。

本地完整采集（需要 GitHub Token，令牌只放在环境变量里）：

```bash
export GITHUB_TOKEN=github_pat_xxx
python3 scripts/build.py
```

没有 Token 时会使用匿名限流，完整采集会很慢，建议只在 Actions 中跑完整版本。

## 部署到 GitHub Pages

1. 在 GitHub 新建一个 **Public** 仓库，例如 `starpulse`。
2. 把本项目推送到仓库的 `main` 分支。
3. 打开仓库 **Settings → Pages**：
   - Source 选择 **Deploy from a branch**
   - Branch 选择 `main`，目录选择 `/docs`
   - 保存。
4. 打开 **Settings → Actions → General → Workflow permissions**，选择 **Read and write permissions** 并保存。
5. 打开 **Actions** 标签页，等待或手动运行一次 `Update leaderboard`。
6. 页面地址通常是 `https://<你的用户名>.github.io/starpulse/`，部署后大约一分钟可访问。

> GitHub Pages 的部署和 Actions 的定时任务由 GitHub 调度，实际执行时间可能比设定时间晚几分钟。首次访问若还是旧页面，刷新一次即可。

## 邮件提醒配置

在仓库 **Settings → Secrets and variables → Actions → New repository secret** 中添加：

| Secret | 是否必填 | 说明 |
| --- | --- | --- |
| `SMTP_HOST` | 是 | SMTP 服务器，例如 `smtp.qq.com` |
| `SMTP_PORT` | 否 | 默认 `465`；587 通常配 starttls |
| `SMTP_USER` | 是 | 发件邮箱账号 |
| `SMTP_PASS` | 是 | SMTP 授权码 / 应用专用密码，不是邮箱登录密码 |
| `SMTP_SECURITY` | 否 | `ssl`、`starttls` 或 `none`；不填时按端口判断 |
| `MAIL_TO` | 是 | 收件邮箱，多个地址用英文逗号分隔 |
| `MAIL_FROM` | 否 | 发件人地址；不填时使用 `SMTP_USER` |
| `SITE_URL` | 否 | 覆盖邮件中的榜单链接 |

常见邮箱示例：

| 邮箱 | SMTP_HOST | 端口 | 安全方式 |
| --- | --- | --- | --- |
| QQ 邮箱 | `smtp.qq.com` | 465 | `ssl` |
| 163 邮箱 | `smtp.163.com` | 465 | `ssl` |
| Gmail | `smtp.gmail.com` | 465 | `ssl`（或 587 + `starttls`） |

> 授权码 / 应用专用密码只填写在 GitHub Secrets 中，不要提交到仓库，也不要发在聊天里。QQ、163、Gmail 都需要先在邮箱设置中开启 SMTP 并生成授权码。

配置好后，在 **Actions → Weekly email digest → Run workflow** 勾选 **发送一封 SMTP 测试邮件 (test_email)** 并运行一次。测试邮件不依赖周榜是否已经积累完成。也可以本地预览邮件内容：

```bash
python3 scripts/send_email.py --dry-run
```

## 筛选规则

在 `config.json` 中调整：

- `max_age_days`：只保留最近多少天创建的项目（默认 365）
- `min_stars_tracked`：采集门槛（默认 500，用于保证基准快照完整）
- `min_stars_visible`：上榜门槛（默认 1000）
- `window_days`：周增窗口（默认 7）
- `max_ranked_repos`：榜单最多保留条数（默认 8000）
- `snapshot_retention_days`：快照保留天数（默认 30）
- `exclude_orgs`：排除的大厂 / 知名组织
- `exclude_repo_patterns` / `exclude_text_patterns` / `exclude_topics`：排除 awesome、教程、镜像、合集等

「黑马」定义由 `max_age_days`、`min_stars_visible` 和排除名单共同决定：只保留近一年新建、达到门槛、且不是大厂/知名组织的项目。

## 注意

- 公开仓库的 Actions 和 Pages 免费；仓库必须公开才能使用免费 Pages。
- 每天采集会提交 `docs/data/leaderboard.json` 和 `data/snapshots/`，这样 GitHub Pages 才能读到最新数据。
- 采集只抓取 star 数、名称、简介、语言、创建日期等公开元数据，不抓取用户个人信息。
- 如果仓库连续 60 天没有任何提交，GitHub 可能暂停定时工作流；在 Actions 页面手动运行一次即可恢复。本项目每天会有一次数据提交，正常情况下不会触发暂停。
