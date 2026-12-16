# 订单来了功能地图

清点根目录微信小程序与服务端 v0.1。对照 app.json、project.config.json、页面导航、后端路由、动作表、需求编号及测试。每个公开页面模板计一次，员工与住客页各自的四个独立标签和扫码的桌码、统一码、预约码、线上码四种入口另计。后端每个动作和每条非动作 HTTP 路由按方法及路径计一次。角色、参数和失败分支写入功能页与测试，内部组件、同义按钮、辅助函数及测试命令不重复计数。公开入口的覆盖与实际操作结果分开记录。

- [身份、连接与住客入口](access.md) — 双端入口、切换身份和登录
- [住宿与房务](stay.md) — 房态、团队及包栋、入住、退房、保洁、夜审
- [多业态及扫码](trade.md) — 餐饮、商超、娱乐、场地、套餐和库存
- [会员与企业](crm.md) — 档案、会员卡、企业签单、券及分销
- [结算与报表](ledger.md) — 组合单、收银、营业日报与筛选
- [渠道库存及订单](channels.md) — 门店导入与授权渠道适配
- [支付网关](gateways.md) — 商户下单、结果查询和通知

## 入口对账

|功能|微信页面或附加入口|动作与其他 HTTP 路由|
|---|---|---|
|身份|staff、guest、settings，员工和住客各四标签|3 条健康、状态、登录|
|住宿|booking、housekeeping、rates、breakfast、owners、audit、rooms|16 个 room 动作，1 条 daily|
|多业态|pos、scan、codes、products、stock、verify，扫码四种场景|9 个 product、stock、trade 动作|
|客户|members、member、companies、distribution、wallet|11 个 CRM 动作|
|结算|order、cashier、reports、logs|2 个 order 动作，2 条 orders、reports|
|渠道|channels|2 个 channel 动作，3 条渠道路由|
|支付网关|共用 cashier|3 条支付路由|

7 个功能组，38 个微信入口（26 页及 12 个分支），52 个后端入口（40 个业务动作及 12 条其他路由）。合计 90 个，已映射 90 个，排除 0 个，待确认 0 个。外部商户、正式身份、相机相册、真机扫码及真实到账存在环境缺口，详见 [验收报告](../../../../docs/acceptance.md)。开发配置、沙箱调试和测试 CLI 只服务复验。每次新增页面或动作均须重查本表。
