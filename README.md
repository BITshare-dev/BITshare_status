# BITshare 运行状态页

BITshare 主站的状态页：当前状态、最近 90 天可用率、故障日历。线上地址为 https://status.bitshare.com.cn 。

纯静态页面，没有构建步骤。数据来自同域名下的两个接口，由 `status-worker`（Cloudflare Worker）提供：

- `/status`：当前状态和最后检查时间
- `/history`：最近 90 天的每日检测次数，以及故障起止时间

## 发布

页面由 `status-worker` 作为静态资源一起发布，两个目录需要放在同一级：

```text
BITshare/
├── BITshare_status/   # 本仓库
└── status-worker/
```

改完页面后，在 `status-worker` 目录运行 `npx wrangler deploy`。只推送到 GitHub 不会更新线上页面。
