# 支付宝当面付网关

前台用[第三方支付接口](payment.md)创建收款码，服务端通过主动查单确认收款。当前实现支持单个直连收款商户、人民币和普通 RSA 公钥模式。未配置真实商户，未测试平台联通或资金到账。

## 配置

只在服务端注入以下变量。四项均未配置时不启用该网关，部分配置或密钥错误会阻止初始化。密钥不要写入仓库、小程序或日志。

| 环境变量 | 值 |
| --- | --- |
| `ALIPAY_APP_ID` | 签约应用的 16 位数字编号 |
| `ALIPAY_SELLER_ID` | 该应用收款商户的 16 位支付宝用户编号，以 2088 开头 |
| `ALIPAY_PRIVATE_KEY` | 应用 RSA 私钥，PEM 文本 |
| `ALIPAY_PUBLIC_KEY` | 支付宝平台 RSA 公钥，PEM 文本，与应用公钥不同 |

密钥至少 2048 位，可使用实际换行或转义换行。网关仅使用 Node 内置 `crypto` 和 `fetch`。初始化和本机测试不会产生外部请求。实际启用后，预创建和查单向支付宝正式网关发起 HTTPS 请求。不要将真实配置用于自动测试。

## 服务端契约

`alipayConfig(env)` 返回配置或 null。将配置交给 `makeAlipay(config)`，获得下面两个异步方法。业务锁单和账务确认由支付服务统一处理。

- `precreate({outTradeNo,amount,subject})` 通过 `alipay.trade.precreate` 返回 `{outTradeNo,qrCode}`。预单和二维码设置 5 分钟相对超时。码串只供展示，不能当作付款凭证。
- `query({outTradeNo,amount})` 通过 `alipay.trade.query` 发起一次查询，返回 `{outTradeNo,amount,status,tradeNo?,successTime?}`。业务层可以对同一锁单重复查询。等待买家支付或卖家尚未收款时为 pending，确认关闭且未发现付款记录时为 closed。通过核对的成功或完成交易才返回 paid 和支付宝交易号 tradeNo。
- 验签通过后，按北京时间解析 send_pay_date 的年月日和时分秒，若使用带时区的 ISO 时间则保留该时区。非法日期拒绝入账。缺少此字段时按[首次确认时间](payment.md)记账。
- 金额为人民币元，精确到分。商户单号限定 1 至 64 位英文字母、数字或下划线，必须由服务端生成。标题最长 256 字，避免斜杠、等号、与号及控制字符。

两项动作采用[支付宝 OpenAPI V3 交易接口](https://github.com/alipay/alipay-sdk-java-all/blob/master/v3/docs/AlipayTradeApi.md)。签名覆盖请求方法、路径和正文，验签使用响应原始字节，依据[官方 Node SDK 的 V3 实现](https://github.com/alipay/alipay-sdk-nodejs-all/blob/master/src/alipay.ts)。响应签名缺失、时间戳偏差超过 5 分钟、请求超时或返回无法解析时，均不确认入账。服务器时钟需准确。

## 商户核对与联调边界

[预单请求模型](https://github.com/alipay/alipay-sdk-java-all/blob/master/v3/src/main/java/com/alipay/v3/model/AlipayTradePrecreateModel.java)支持指定卖方和回传参数。每次预单由签约应用签入 `seller_id`，同时将应用、卖方、订单号和金额的 SHA-256 摘要放入 `passback_params`。查询时先验签，再核对订单号和金额。若回传应用、商户或摘要，所有已返回的值都必须匹配。

[查单响应模型](https://github.com/alipay/alipay-sdk-java-all/blob/master/v3/src/main/java/com/alipay/v3/model/AlipayTradeQueryResponseModel.java)未保证回传 `seller_id`。缺少该字段时，必须能核对签名响应的 `passback_params`，否则拒绝自动确认。摘要用于关联本店预单，无法单独证明实际收款账户。正式启用前应验证签约应用和收款账户对应关系、回传行为、关闭状态及平台账单。不支持多商户代理、分账、授信或退款对账。网关异常或缺字段时保持待确认，不能仅凭本地时间到期重新收款。

## 离线验收

运行 `node scripts/run.cjs --test tests/alipay.test.js`。测试进程为应用和平台分别生成临时密钥，注入本地传输函数并独立验签。覆盖创建码、等待付款、确认收款、交易关闭、身份与金额不符、验签异常、时钟偏差及传输错误。只验证本地协议处理，不使用真实商户或发起支付。
