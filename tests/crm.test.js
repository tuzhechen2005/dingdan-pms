'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const crm = require('../backend/domains/crm')

function fixture() {
  let next = 0
  const today = '2026-12-16'
  const s = { ...crm.seed(today), orders: [], payments: [], logs: [] }
  const staff = {
    today, now: '2026-12-16T03:00:00.000Z', role: 'staff', customerId: null,
    id: prefix => prefix + '-' + (++next),
    log: (action, detail) => s.logs.push({ action, detail })
  }
  const guest = { ...staff, role: 'guest', customerId: 'c1' }
  function call(name, payload = {}, who = staff) {
    return crm.actions[name](s, payload, who)
  }
  const newOrder = (fields = {}) => {
    const order = {
      id: staff.id('o'), customerId: 'c1', paymentStatus: 'unpaid', paid: 0, total: 300,
      kind: 'stay', status: 'reserved', checkIn: today, channel: '微官网', ...fields
    }
    s.orders.push(order)
    return order
  }
  return { s, staff, guest, call, newOrder }
}

test('C01 散客资料、标签去重、会员注册和赠券绑定同一档案', () => {
  const { s, call, guest, newOrder } = fixture()
  const p = { name: '周小舟', phone: '13900000020', tags: [' 亲子 ', '自驾', '亲子'] }
  const created = call('saveCustomer', p)
  assert.equal(created.level, 0)
  assert.deepEqual(created.tags, ['亲子', '自驾'])
  assert.throws(() => call('saveCustomer', p), /手机/)
  assert.throws(() => call('saveCustomer', { ...p, phone: '风景' }), /手机/)
  const order = newOrder({ customerId: created.id })
  call('saveCustomer', { ...p, id: created.id, tags: ['熟客'] })
  const member = call('joinMember', { customerId: created.id })
  assert.equal(member.id, order.customerId)
  assert.deepEqual(member.tags, ['熟客'])
  assert.ok(member.cardNo)
  assert.equal(member.level, 1)
  assert.throws(() => call('joinMember', { customerId: created.id }), /会员/)
  const coupons = s.coupons.filter(x => x.customerId === created.id)
  assert.equal(coupons.length, 1)
  assert.ok(coupons[0].registration)
  assert.throws(() => call('joinMember', { customerId: 'c2' }, guest), /本人/)
  const visitor = { ...guest, customerId: 'c2' }
  const joined = call('joinMember', { name: '林小溪', phone: '13900000021' }, visitor)
  assert.equal(joined.level, 1)
  assert.equal(joined.name, '林小溪')
  assert.equal(joined.phone, '13900000021')
})

test('C02 房价按当前协议取优；未付不升级，实付达标升级且奖励幂等', () => {
  const { s, call, staff, guest, newOrder } = fixture()
  const customerId = 'c1'
  const member = s.customers.find(x => x.id === customerId)
  const price = 380
  assert.equal(crm.roomRate(s, { customerId, price }), 361)
  assert.equal(crm.roomRate(s, { customerId, price, companyId: 'b1' }), 342)
  assert.equal(crm.roomRate(s, { price, customerId: 'c2' }), 380)
  assert.throws(() => crm.roomRate(s, { price, companyId: 'b999' }), /企业/)
  const order = newOrder({ total: 2000 })
  const points = member.points
  crm.reward(s, order, staff)
  assert.equal(member.level, 1)
  assert.equal(member.points, points)
  Object.assign(order, { paymentStatus: 'paid', paid: 2000, method: 'wechat' })
  crm.reward(s, order, staff)
  crm.reward(s, order, staff)
  assert.equal(member.level, 2)
  assert.equal(member.points, points + 2000)
  assert.equal(member.spent, 2000)
  assert.throws(() => call('setLevel', { customerId, level: 3 }, guest), /员工/)
  call('setLevel', { customerId, level: 3 })
  crm.reward(s, newOrder({ paymentStatus: 'paid', paid: 100 }), staff)
  assert.equal(member.level, 3)
  assert.equal(crm.roomRate(s, { customerId, price }), 323)
  assert.throws(() => call('setLevel', { customerId, level: 0 }), /等级/)
})

test('C03 充值、透支保护、余额折扣、积分兑换和个人账本隔离', () => {
  const { s, call, guest, staff, newOrder } = fixture()
  const member = s.customers.find(x => x.id === 'c1')
  const starting = member.balance
  call('recharge', { amount: 100.01 }, guest)
  assert.equal(member.balance, starting + 100.01)
  for (const amount of [null, true, -1, 0.001, '1e9', '五十', 0]) {
    assert.throws(() => call('recharge', { amount }, guest), /金额/)
  }
  assert.throws(() => call('recharge', { customerId: 'c2', amount: 1 }, guest), /本人/)
  assert.throws(() => call('recharge', { companyId: 'b1', amount: 1 }, guest), /员工/)
  assert.throws(() => call('recharge', { customerId: 'c2', amount: 1 }), /会员/)
  assert.throws(() => crm.debit(s, newOrder({ total: member.balance + 1 }), { method: 'balance' }, guest), /余额/)
  assert.equal(member.balance, starting + 100.01)
  const order = newOrder({ kind: 'shop', total: 100 })
  const quote = crm.quote(s, order, { method: 'balance' }, guest)
  assert.equal(quote.due, 95)
  assert.equal(quote.discount, 5)
  assert.equal(member.balance, starting + 100.01)
  const beforeRetry = structuredClone(s)
  assert.throws(() => crm.debit(s, order, { method: 'balance', expectedDue: 90 }, guest),
    { message: /金额已变化/, status: 409 })
  assert.deepEqual(s, beforeRetry)
  assert.deepEqual(crm.debit(s, order, { method: 'balance' }, guest), quote)
  assert.equal(member.balance, starting + 5.01)
  assert.throws(() => crm.debit(s, order, { method: 'balance' }, guest))
  const pointsOrder = newOrder({ total: 8.01 })
  const prior = member.points
  const pointsQuote = crm.debit(s, pointsOrder, { method: 'points' }, guest)
  assert.equal(pointsQuote.pointsUsed, 801)
  assert.equal(member.points, prior - 801)
  Object.assign(pointsOrder, { method: 'points', paid: 8.01, paymentStatus: 'paid' })
  crm.reward(s, pointsOrder, guest)
  assert.equal(member.points, prior - 801)
  assert.throws(() => crm.debit(s, newOrder({ total: 100000 }), { method: 'points' }, staff), /积分/)
  call('recharge', { companyId: 'b1', amount: 900 })
  const view = crm.guestView(s, guest)
  assert.deepEqual(view.customers.map(x => x.id), ['c1'])
  assert.ok(!view.customers[0].tags || view.customers[0].tags.length === 0)
  assert.deepEqual(view.companies || [], [])
  assert.deepEqual(view.walletEntries.map(x => [x.amount, x.points]), [[100.01, 0], [-95, 0], [0, -801]])
  assert.ok(view.walletEntries.every(x => x.customerId === guest.customerId))
})

test('C04 限期券按入住日判定、不可重复领取核销或跨客户使用', () => {
  const { s, call, guest, staff, newOrder } = fixture()
  const cash = s.couponTemplates.find(x => !x.registration && x.type === 'cash')
  const percent = s.couponTemplates.find(x => !x.registration && x.type === 'discount')
  const coupon = call('claimCoupon', { templateId: cash.id }, guest)
  const p = { method: 'wechat', couponId: coupon.id }
  const second = call('claimCoupon', { templateId: percent.id }, guest)
  assert.throws(() => call('claimCoupon', { templateId: cash.id }, guest), /已领取/)
  const welcome = s.couponTemplates.find(x => x.registration)
  assert.throws(() => call('claimCoupon', { templateId: welcome.id }, guest), /注册/)
  assert.throws(() => crm.debit(s, newOrder({ customerId: 'c2' }), p, staff), /优惠券/)
  assert.throws(() => crm.debit(s, newOrder({ customerId: 'c2' }), p, guest), /本人/)
  assert.throws(() => crm.debit(s, newOrder({ checkIn: '2028-01-01' }), p, guest), /有效期/)
  assert.throws(() => crm.debit(s, newOrder({ total: cash.minSpend - 0.01 }), p, guest), /门槛/)
  assert.equal(coupon.usedOrderId, null)
  const order = newOrder({ checkIn: coupon.end })
  assert.equal(crm.quote(s, order, p, guest).due, 300 - cash.value)
  assert.equal(coupon.usedOrderId, null)
  crm.debit(s, order, p, guest)
  assert.equal(coupon.usedOrderId, order.id)
  assert.throws(() => crm.debit(s, newOrder(), p, guest), /已使用/)
  assert.equal(crm.debit(s, newOrder(), { ...p, couponId: second.id }, guest).due, 300 * percent.value)
})

test('C05 企业授信、预警、充值和按单结算形成一笔资金流水', () => {
  const { s, staff, call, newOrder } = fixture()
  const company = call('saveCompany', { name: '山水旅游', discount: 0.8, limit: 1000 })
  const params = { method: 'credit', companyId: company.id }
  const order = newOrder({ total: 800 })
  const q = crm.quote(s, order, params, staff)
  assert.equal(q.due, 800)
  assert.equal(company.receivable, 0)
  crm.debit(s, order, params, staff)
  Object.assign(order, { paymentStatus: 'credit', companyId: company.id })
  assert.equal(company.receivable, 800)
  assert.equal(company.warning, true)
  assert.throws(() => crm.debit(s, newOrder({ total: 201 }), params, staff), /授信/)
  assert.throws(() => call('saveCompany', { ...company, limit: 799 }), /欠款/)
  const settle = { companyId: company.id, orderId: order.id }
  assert.throws(() => call('settleCompany', { ...settle, companyId: 'b1' }), /挂账/)
  assert.throws(() => call('settleCompany', settle), /余额/)
  assert.equal(company.balance, 0)
  assert.equal(company.receivable, 800)
  call('recharge', { companyId: company.id, amount: 810 })
  call('settleCompany', settle)
  assert.equal(company.receivable, 0)
  assert.equal(company.balance, 10)
  assert.equal(company.warning, false)
  assert.equal(order.paid, 800)
  assert.equal(order.paymentStatus, 'paid')
  assert.throws(() => call('settleCompany', settle), /挂账/)
  assert.equal(s.payments.length, 1)
  assert.equal(s.payments[0].amount, 800)
  assert.equal(s.payments[0].method, 'company')
  assert.equal(s.payments[0].orderId, order.id)
})

test('C06 分销来源隔离，预售券和微官网各记一次，排除无效交易与循环推荐', () => {
  const { s, call, guest, newOrder } = fixture()
  const own = call('applyDistributor', {}, guest)
  assert.throws(() => call('applyReferral', { code: own.code }, guest), /本人/)
  const source = s.distributors.find(x => x.code === 'LAKE')
  call('applyReferral', { code: 'LAKE' }, guest)
  assert.throws(() => call('applyReferral', { code: 'LAKE' }, guest), /绑定/)
  assert.throws(() => call('applyReferral', { customerId: source.customerId, code: own.code }), /循环/)
  assert.equal(source.visits, 1)
  call('issueVoucher', { amount: 100 }, guest)
  const order = newOrder()
  crm.reward(s, order, guest)
  assert.equal(source.commission, 5)
  Object.assign(order, { paymentStatus: 'paid', paid: 300 })
  crm.reward(s, order, guest)
  crm.reward(s, order, guest)
  crm.reward(s, newOrder({ channel: '前台', paymentStatus: 'paid', paid: 500 }), guest)
  assert.equal(source.commission, 20)
  assert.equal(source.sales, 400)
  assert.equal(s.commissions.length, 2)
  assert.deepEqual(crm.guestView(s, guest).commissions, [])
  assert.equal(crm.guestView(s, { ...guest, customerId: source.customerId }).commissions.length, 2)
})

test('C07 预售券随预订核销，未付取消可归还，已支付不可释放', () => {
  const { s, guest, staff, newOrder, call } = fixture()
  const order = newOrder()
  const p = { amount: 300, customerId: 'c1', orderId: order.id, code: 'PRE2026' }
  assert.throws(() => crm.redeemVoucher(s, { ...p, customerId: 'c2' }, staff))
  assert.throws(() => crm.redeemVoucher(s, p, { ...guest, today: '2030-01-01' }), /有效期/)
  assert.equal(crm.redeemVoucher(s, p, guest), 100)
  assert.throws(() => crm.redeemVoucher(s, p, guest), /已使用/)
  crm.releaseVoucher(s, '没有券的订单', staff)
  order.status = 'cancelled'
  crm.releaseVoucher(s, order.id, staff)
  const next = newOrder({ total: 80 })
  assert.equal(crm.redeemVoucher(s, { ...p, amount: 80, orderId: next.id }, guest), 80)
  next.paymentStatus = 'paid'
  assert.throws(() => crm.releaseVoucher(s, next.id, staff), /已支付/)
  assert.throws(() => call('issueVoucher', { amount: 0 }, guest), /金额/)
  assert.throws(() => call('issueVoucher', { amount: 100, end: '2020-01-01' }, guest), /有效期/)
})

test('C08 自定义入住窗口可提前领券，修改活动不影响已领取条件', () => {
  const { s, call, guest, newOrder } = fixture()
  const rule = { name: '元旦假期', value: 0.85, minSpend: 199, type: 'discount', start: '2027-01-01', end: '2027-01-04' }
  assert.throws(() => call('saveCouponTemplate', rule, guest), /员工/)
  assert.throws(() => call('saveCouponTemplate', { ...rule, end: '2026-12-25' }), /日期/)
  assert.throws(() => call('saveCouponTemplate', { ...rule, value: 1.1 }), /折扣/)
  const t = call('saveCouponTemplate', rule)
  const coupon = call('claimCoupon', { templateId: t.id }, guest)
  call('saveCouponTemplate', { ...rule, id: t.id, value: 0.95, start: '2027-01-02' })
  const params = { method: 'wechat', couponId: coupon.id }
  assert.throws(() => crm.quote(s, newOrder({ checkIn: '2026-12-31' }), params, guest), /有效期/)
  assert.equal(crm.quote(s, newOrder({ checkIn: '2027-01-01' }), params, guest).due, 255)
  assert.equal(crm.quote(s, newOrder({ checkIn: '2027-01-04' }), params, guest).due, 255)
  assert.throws(() => crm.quote(s, newOrder({ checkIn: '2027-01-05' }), params, guest), /有效期/)
})
