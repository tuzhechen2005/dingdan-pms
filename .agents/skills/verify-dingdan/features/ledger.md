# 收银、账单与经营分析

## 入口

员工订单筛选、订单详情、收银台、店务的营业报表与操作记录，住客历史订单和付款。见 miniprogram/pages/staff/orders、pages/order、cashier、reports、logs，backend/billing.js 的 checkout 及 backend/reports.js 的 orders、reports。

## 操作

A02、A04、A06。运行 npm run verify:api，再按 [验收技能](../SKILL.md) 跑小程序。选择含挂房消费的房单，试算后结算。按类型、状态、时间、客源渠道交叉筛选。从报表按下单日和收款日分别回查同一账单。另用 tests/reports.test.js 检验跨营业日和新增房间。

## 预期

order.quote 不扣款，order.pay 只结算主体订单。GET /api/orders 按条件返回，GET /api/reports 结算额、未收、应收、余额和业态合计可复算。收现、扫码记账、会员余额、积分、抵扣和企业签单各有独立记录。

## 边界

重复请求、失效报价、他人券和已挂账子单不能再次扣款。已取消订单不入营业额。收款日与销售日可以不同，预收券和会员充值单列。
