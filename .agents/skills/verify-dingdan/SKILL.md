---
name: verify-dingdan
description: 复验栖湖山居 PMS 微信小程序与 Node 服务端，覆盖住宿、消费挂房、会员、收银、报表与渠道接口。使用微信开发者工具自动化及独立 HTTP 读回。
---

# 验收订单来了

从项目根目录运行。先读 [功能地图](features/README.md) 和 [验收基线](../../../docs/spec.md)，记录 Git 版本及本地改动。Node 版本按 .nvmrc。前端变动交给 VS Code 的 Claude Code 插件，服务端维护接口及测试。

1. 运行 `npm ci --ignore-scripts`。执行 `npm run check`、`npm test`、`npm run verify:api`。Node 测试用内存或独立临时目录，HTTP 验收随机监听本机端口，启动新进程验证数据持久化。看退出码和 artifacts/api.json。核算会员 444.60 元房单加 128 元消费减 50 元券，重复提交实收仍为 522.60 元。
2. 自动化需本机微信开发者工具已登录且本机服务端口可用。macOS 自动查找系统及用户 Applications 目录，可设 WX_CLI 覆盖路径。通过 WX_TEST_APPID 或本机忽略文件 .data/wx-test-appid 指定开发者工具测试号，游客模式可能返回 APPID_ERROR。只在获得授权后临时调整安全设置，结束恢复原状。检查 3789 和 39681 未被占用。只停止本次验收自己启动的进程。
3. 运行 `npm run verify:wx`。驱动复制原包到临时目录并启动独立内存门店。观察微信页面、真实输入、点击与额外 HTTP 读回。预期 101 房 468 元挂 128 元，收现 596 元，退房后脏房再完工为净房。再用会员领券、按 444.60 元预订并撤销，用扫码参数进入点单页。截图和 trace.json 按轮次存到 WX_ARTIFACTS 指定目录或默认 artifacts/wechat，脚本清理临时副本和验收服务。若首处偏差为开发工具登录、端口、编译或依赖，记录原始错误并分开排查。无需连接外部支付或调用上传。
4. 手动抽验用 `npm start`，检查 `curl -fsS http://127.0.0.1:3789/api/health` 显示 demo。微信开发者工具导入本仓库根目录，按功能地图操作。另开样本可用 `PMS_DB=.data/manual-acceptance.sqlite npm start`。结束按 Ctrl+C。勿重置现有数据库。个人信息、开发者配置、截图和真实交易凭据不可提交。
5. 输出版本、样本、通过/失败/未验证数量及证据。接口成功与页面打开须分别计数。新增入口要同步更新地图、脚本和验收结论。
