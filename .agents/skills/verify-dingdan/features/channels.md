# 渠道接口与关房

## 入口

店务的渠道订单、房价与开关房。见 miniprogram/pages/channels、rates，backend/actions.js 的 channel 和 backend/channel.js 的 makeChannelHandler。授权第三方可走独立的 [入站渠道协议](../../../../docs/channel.md)。

## 操作

A05、W03。员工对 101 房关闭携程，再导入该日订单，重开后重试。核对前台和其他渠道的可订性。再用 tests/channel.test.js 运行两个渠道凭据的同号订单并发测试。不要访问真实 OTA 商户。

## 预期

channel.import、channel.cancel 关联渠道外部单号。GET /api/channel/inventory 只返回可售房晚，POST /api/channel/order 与 POST /api/channel/cancel 逐渠道幂等，撤销后恢复库存。

## 边界

默认未配置返回 404。不能伪造售价或撤销其他渠道订单。当前为本地入站适配器，客源渠道名称不能证明平台签约和实际互通。
