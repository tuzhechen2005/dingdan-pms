# 客户、企业与营销

## 入口

员工店务中的客户与会员、企业客户、优惠与分销，预订和开单选择客户，住客个人中心和钱包。见 miniprogram/pages/members、member、companies、distribution、wallet、guest 与 backend/domains/crm.js 的 actions。

## 操作

C01–C08。按 [CRM 用例](../../../../docs/crm.md) 新建散客及标签，转会员并升级。切换至新客试注册，领券并查余额。用邀请码 LAKE 绑定并在微官网预订。新增企业、充值、下单挂账、按单结算。用 tests/http-crm.test.js、tests/crm-integration.test.js 核对交易前后余额与应收。

## 预期

saveCustomer、joinMember、setLevel 正确更新档案，recharge 增加余额。saveCouponTemplate 设定适用时间，claimCoupon 写入本人券包，issueVoucher 可抵一次房费。applyDistributor、applyReferral 记录推荐关系与订单佣金。saveCompany、settleCompany 分别写入协议策略和签单还款。

## 边界

不能重复注册或自荐、跨人领券或越额挂账。取消合规的未付单后退回预售券。演示充值与分佣不发生真实资金流动。
