# 息壤金融助手

息壤的源码、测试和设计文档统一在 `home-center/financial-assistant` 维护。

- 宽基 ETF 资金雷达提供盘中监测、分时复核、指数宏观视角、份额与规模变化。
- 证券关注提供股票与 ETF 观察池、持仓管理、分红日历和年度收息估算。
- 大资金持仓按股票汇总定期报告和增减持公告。

## 本地启动

在本目录使用 Node.js 22.13 或更高版本，自带 SQLite。首次安装需能访问 SheetJS CDN。

```sh
npm ci --ignore-scripts
npm test
npm start
```

打开 [本机工作台](http://127.0.0.1:8766/)。Windows 也可使用 `./start-etf-monitor.ps1 -NoBrowser` 启动。

默认数据库为 `etf-monitor/data/monitor.sqlite`，首次启动自动创建。可用 `ETF_MONITOR_DB` 指定独立数据库，`ETF_MONITOR_PORT` 修改端口，`ETF_MONITOR_AUTOSYNC=0` 关闭自动采集。仓库不含运行数据，更新代码时保留原数据目录。

## 维护

修改前先阅读 [协作规则](AGENTS.md)、[功能设计](docs/FUNCTIONAL-DESIGN.md) 和 [业务设计](docs/BUSINESS-DESIGN.md)，先更新设计，再实现和验证。
