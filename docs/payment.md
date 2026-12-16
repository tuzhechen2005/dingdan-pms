# 第三方支付接口

只在服务端微信身份模式且配置对应商户时启用，默认演示模式继续使用 order.pay。GET /api/health 的 providers 为已配置网关名数组。小程序正式微信支付使用住客本人令牌，支付宝为前台展示收款码。所有请求均须授权，金额单位为元。

1. 先用 order.quote 试算，再 POST /api/payment/create 传 {orderId,method:"wechat"或"alipay",couponId?,expectedDue}。成功返回 {ok:true,data:{orderId,outTradeNo,method,due,payment?,qrCode?}}。微信的 payment 对象可直接传入 wx.requestPayment，支付宝的 qrCode 供前台编码展示。支付发起不能当作成功。
2. POST /api/payment/query 传 {orderId}，返回 {ok:true,data:{orderId,status:"pending"或"paid"或"closed"}}。实际收款后再刷新 /api/state，查询未成功时保留原单。门店也可查询住客订单的支付结果。
3. 服务接收微信 POST /api/payment/notify 的原始签名通知。商户交易单号和金额使用服务端的锁单记录校验。未确认交易保留锁定，避免重复扣款。超时后先查询，平台确认关闭后才允许重新支付。

本地自动化只使用隔离网关样本。接入实际商户前需分别完成商户签约、证书与密钥管理、回调地址审核、外网联调及对账。收款码指门店业务单的收款凭据，不复用其他产品的商业收款账号。

## 跨日收款与补查

微信和支付宝交易优先按验签后的付款时间记入上海营业日。订单 paidAt 与收款流水 createdAt 使用该时刻，流水 confirmedAt 记录本机首次确认成功的时刻。timeSource 为 gateway 时使用平台时间，平台未提供付款时间时设为 confirmation，按首次确认时间记账。时间格式或日期无效时拒绝入账并保留待确认订单。重复通知不重复收款，也不改变已记录的时间。

例如 23 时 59 分付款，次日零时 2 分收到通知，日报按前一天统计。夜审是执行时的快照，迟到交易不会改写原快照。对账时应按流水 date 和 confirmedAt 检查夜审后到达的款项，并用最新日报核实差额。

若首次下单未确认，按原渠道、原单号、原券和原金额重试。非住宿优惠券按首次锁单的上海日期校验，住宿仍按入住日。新订单不得沿用此前锁单的优惠资格。锁单金额或渠道不符时拒绝再次请求平台。
