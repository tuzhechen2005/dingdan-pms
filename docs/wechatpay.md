# 微信小程序支付服务端适配

适用普通商户、人民币、微信支付 API v3 公钥模式。默认不开通。小程序和服务端对接路径见[支付接口](payment.md)，服务端需先按[微信身份配置](wechat.md)启用微信模式。正式接入需由商户自行开通支付能力，将商户号绑定到小程序。详见[微信支付小程序开发接入准备](https://pay.wechatpay.cn/doc/v3/merchant/4015459512)。

## 仅服务端配置

|环境变量|用途|
|---|---|
|WX_APP_ID|同登录服务的小程序 AppID|
|WECHAT_PAY_MCHID|已绑定的普通商户号|
|WECHAT_PAY_SERIAL_NO|商户 API 证书序列号|
|WECHAT_PAY_PRIVATE_KEY_PATH|商户 RSA 私钥 PEM 文件的路径|
|WECHAT_PAY_PUBLIC_KEY_ID|微信支付平台公钥 ID，格式为 PUB_KEY_ID_ 后接数字|
|WECHAT_PAY_PUBLIC_KEY_PATH|与该 ID 匹配的微信支付公钥 PEM 文件路径|
|WECHAT_PAY_API_V3_KEY|32 字节 APIv3 密钥，仅用于解密回调资源|
|WECHAT_PAY_NOTIFY_URL|转发到 POST /api/payment/notify 的公网 HTTPS 完整地址，不带查询参数|

将密钥文件放在仓库外，限制为服务进程可读。不要把密钥、完整回调报文、OpenID 或授权头写进日志、客户端或 Git。未设置任何 WECHAT_PAY_ 变量时返回 null。配置不完整会阻止通道启动。更换平台公钥时同步更新公钥 ID 和文件，重启服务并核验查单。单实例仅接受配置的一个公钥 ID，尚未支持轮换期间双公钥验签或平台证书模式。反向代理应保留原始通知请求体和 Wechatpay 系列签名头，系统时钟应保持准确。参阅[公钥验签](https://pay.wechatpay.cn/doc/v3/merchant/4013053249)和[通知配置](https://pay.wechatpay.cn/doc/v3/merchant/4012075420)。

## 订单与网关边界

`backend/wechatpay.js` 导出 `fromEnv(env)` 和 `createWechatPay(options)`。后者在测试中可注入 fetch、毫秒时钟 now 和随机串函数 nonce。服务端冻结订单、核对凭据、更新账本和幂等控制由 `backend/payment.js` 负责。

1. `await prepay({outTradeNo, description, total, openid})` 接收服务端生成的商户单号、商户描述、整数分和登录态取得的 OpenID。商户单号长 6 至 32 个字符，描述不超过 127 个字符。验签成功后返回 `{prepayId, payment}`，仅把 payment 交给小程序调用 wx.requestPayment。流程按[小程序下单](https://pay.wechatpay.cn/doc/v3/merchant/4012791897)、[请求签名](https://pay.wechatpay.cn/doc/v3/merchant/4012365336)和[调起签名](https://pay.wechatpay.cn/doc/v3/merchant/4012365341)实现。
2. `notify(headers, rawBody)` 接收原始 Buffer 或 UTF-8 字符串，检查平台公钥 ID、五分钟时间偏差和原文签名，再解密回调资源。仅接受本应用和商户的 JSAPI 人民币成功交易。返回 `{outTradeNo, transactionId, tradeState, total, openid, successTime}`，total 取订单总额的整数分。商户应按[支付成功通知](https://pay.wechatpay.cn/doc/v3/merchant/4012791902)和[解密说明](https://pay.wechatpay.cn/doc/v3/merchant/4012071382)处理重复通知与失败重试。
3. `await query(outTradeNo)` 主动查询该商户单号。结果字段与通知一致，未支付时部分字段可为空。仅 SUCCESS 可进入入账校验。请求超时、平台错误、验签失败都保留未确认状态，由业务层继续查单。参阅[商户订单号查询订单](https://pay.wechatpay.cn/doc/v3/merchant/4012791859)和[查询串签名](https://pay.wechatpay.cn/doc/v3/merchant/4012365337)。

验签成功的通知和查单结果使用 success_time 所含时区计算付款时刻。非法日期和缺少时区的时间字符串会被拒绝。字段缺失时按[首次确认时间](payment.md)记账。营业日归属与网关签名的五分钟时钟检查相互独立。

## 离线验收

在仓库根目录执行 `node scripts/run.cjs --test tests/wechatpay.test.js`。测试在运行时生成临时密钥，用内存应答替代商户请求，不向外部平台发单。该测试未验证真实商户权限、设备收银台、回调公网可达性、实扣、清算或退款。

|编号|观察点|
|---|---|
|WP01|配置加载，错误密钥、无效商户配置及非 HTTPS 地址被拒绝|
|WP02|独立验算下单签名和调起参数签名，检查金额单位和付款人|
|WP03|时间偏差、被改写的应答、错误公钥、签名探测及网络失败不会返回调起参数|
|WP04|完整验签和解密，拒绝无效密文、其他商户、其他应用和非成功通知|
|WP05|按商户单号查单，区分未支付、成功、错单和伪造应答|
