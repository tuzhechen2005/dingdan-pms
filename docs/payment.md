# 第三方支付接口

只在服务端微信身份模式且配置对应商户时启用，默认演示模式继续使用 order.pay。GET /api/health 的 providers 为已配置网关名数组。小程序正式微信支付使用住客本人令牌，支付宝为前台展示收款码。所有请求均须授权，金额单位为元。

1. 先用 order.quote 试算，再 POST /api/payment/create 传 {orderId,method:"wechat"或"alipay",couponId?,expectedDue}。成功返回 {ok:true,data:{orderId,outTradeNo,method,due,payment?,qrCode?}}。微信的 payment 对象可直接传入 wx.requestPayment，支付宝的 qrCode 供前台编码展示。支付发起不能当作成功。
2. POST /api/payment/query 传 {orderId}，返回 {ok:true,data:{orderId,status:"pending"或"paid"或"closed"}}。实际收款后再刷新 /api/state，查询未成功时保留原单。门店也可查询住客订单的支付结果。
3. 服务接收微信 POST /api/payment/notify 的原始签名通知。商户交易单号和金额使用服务端的锁单记录校验。未确认交易保留锁定，避免重复扣款。超时后先查询，平台确认关闭后才允许重新支付。

本地自动化只使用隔离网关样本。接入实际商户前需分别完成商户签约、证书与密钥管理、回调地址审核、外网联调及对账。收款码指门店业务单的收款凭据，不复用其他产品的商业收款账号。
