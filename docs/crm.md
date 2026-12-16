# 客户、企业账与分销

## 数据

金额单位为元。下列动作均使用 [统一请求格式](contract.md)，例如 `POST /api/actions/joinMember`。成功后直接用 `data` 刷新。日期边界均含当天。住客通过登录身份识别自己的档案，省略 `customerId`，不能指定他人。

- `customers[]` 含 `{id,name,phone,tags:string[],level,cardNo,discount,balance,points,spent}`。等级 0 散客、1 银卡、2 金卡、3 黑金卡。参考 `memberLevels[]` 的 `{level,name,discount,threshold}`。消费记录按 `orders[].customerId` 过滤。示例 c1 李沐为银卡，c2 林溪为散客。
- `companies[]` 含 `{id,name,discount,balance,limit,receivable,warning}`，示例 b1。按 `orders[].companyId` 过滤企业消费，`paymentStatus==='credit'` 为待结算。欠款达授信额度的 80% 即预警。
- `couponTemplates[]` 含 `{id,name,type:'cash'|'discount',value,minSpend,start,end,registration}`。现金券 value 为金额，折扣券 0.9 表示九折。registration 为 true 的仅办卡赠送。钱包 `coupons[]` 额外含 `{customerId,templateId,usedOrderId}`，id 为券实例 ID。有效期按入住日或非房单的支付日判定。
- `walletEntries[]` 含 `{id,customerId?,companyId?,orderId?,type,amount,points,createdAt}`，正数为增加，负数为减少。`vouchers[]` 含 `{id,customerId,code,amount,end,usedOrderId}`，示例 c1 的 PRE2026 可抵 100 元。
- `distributors[]` 含 `{id,customerId,code,visits,sales,commission}`，`commissions[]` 含 `{id,distributorId,source,amount,createdAt}`，预售或微官网订单的 5% 佣金只做本地记账。测试邀请码 LAKE。
- 住客只见本人的档案、券、账本、分销信息，以及公开等级和可领券规则，无企业数据。所有充值、售券、佣金均为演示记账，不发生资金往来。

## 住客与员工均可操作

| 动作 | 参数 | 结果 |
| --- | --- | --- |
| joinMember | `{customerId,name?,phone?}` | 已有档案转会员，自动发放注册券 |
| recharge | `{customerId,amount}` 或员工 `{companyId,amount}` | 会员卡或企业余额充值 |
| claimCoupon | `{customerId,templateId}` | 每人每活动限一张 |
| applyDistributor | `{customerId}` | 会员开通分销并取得邀请码 |
| applyReferral | `{customerId,code}` | 首次绑定推荐人并计入有效引流；不可自荐 |
| issueVoucher | `{customerId,amount,end?}` | 模拟购买预售券，默认有效 90 天；以 code 随 room.book 提交 |

## 仅员工操作

| 动作 | 参数 | 结果 |
| --- | --- | --- |
| saveCustomer | `{id?,name,phone,tags?:string[]}` | 新增散客或更新资料 |
| setLevel | `{customerId,level}` | 手动调整已有会员等级，1 至 3 |
| saveCompany | `{id?,name,discount,limit}` | 新增或更新客户、协议房价和授信上限 |
| settleCompany | `{companyId,orderId}` | 从企业余额结清一笔挂账，生成 company 收款流水 |

## 订单联动

住宿按会员或企业协议价取优，直接反映在房单报价内。非住宿选择 `method:'balance'` 可享会员卡折扣。通用 `order.quote` 和 `order.pay` 参数见接口总表，返回报价含 `due`、`discount`。积分按 100 分抵 1 元，需足额。累计实付每满 1 元积 1 分，达到消费门槛自动升级。积分兑换不再赠分。企业挂账不支持同时用券。

## 验收样本

从隔离的初始数据运行。每次写入后读回客户、企业或订单对应的变更，并检查受影响的明细。

| 编号 | 操作和读回 | 反例 |
| --- | --- | --- |
| C01 | 新建散客、更新标签、转会员，查会员卡、赠券及历史消费 | 同一手机号不能重复建档，重复注册不能重复赠券 |
| C02 | 调整会员等级，读回房价折扣。订单付款累计达到门槛后检查自动升级 | 未付订单不能升级，自动升级不能降低已授予的等级 |
| C03 | 会员充值后部分余额付款，核对充值、消费与积分流水 | 不允许跨客户消费、透支或重复扣款 |
| C04 | 领取现金券与折扣券，选择合规入住日期完成消费，核对券的使用记录 | 同一活动重复领取、越界入住、冒用他人券或重复核销时不变更余额 |
| C05 | 创建企业并设置协议房价，充值、挂账至预警，按单结算后读回应收 | 超额挂账、跨企业结算和同一笔重复结算不能生效 |
| C06 | 使用邀请码引流，完成订单后核对来源、成交及佣金 | 不能自我推荐，未支付或重复提交不能多记佣金 |
| C07 | 发行预售券、预订抵扣、取消未付款预订后再核销，核对券和房单 | 他人券、过期券、重复使用或已付款后释放均不能生效 |
