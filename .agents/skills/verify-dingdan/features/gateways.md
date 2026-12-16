# 外部支付网关

## 入口

收银台的受支持支付方式以及服务商回调。backend/payment.js 的 payments、wechatpay.js 的 createWechatPay、alipay.js 的 makeAlipay。见 [服务商协议](../../../../docs/payment.md)。

## 操作

W02。用 tests/payment.test.js、tests/wechatpay.test.js 和 tests/alipay.test.js 的临时密钥、内存网关、伪造失败回执以及签名正确的成功样本。冻结待结订单后尝试改价和取消，核对错误金额和重复通知。全程不触发真实收款。

## 预期

POST /api/payment/create 发起交易，POST /api/payment/query 查证结果，POST /api/payment/notify 接收微信原始签名通知。仅验证成功且商户订单、付款人和金额匹配时更新收款流水。重放不重复结算。

## 边界

服务端未配置时不启用。网络中断后保留支付锁，应先核验平台状态。模拟支付、测试密钥与本地成功通知不能证明商户权限、外网可达、真实扣款、清分和退款。
