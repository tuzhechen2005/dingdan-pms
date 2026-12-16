'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { openStore } = require('../backend/storage')
const { createState, context } = require('../backend/core')
const { checkout } = require('../backend/billing')
const { reports } = require('../backend/reports')
const stay = require('../backend/domains/stay')
const trade = require('../backend/domains/trade')
const crm = require('../backend/domains/crm')

const day = '2026-12-17'
const arrival = {
  roomIds: ['r101'], checkIn: day, checkOut: '2026-12-18',
  guest: '李沐', phone: '13800000001'
}

function property(t) {
  const db = openStore(':memory:', () => createState(day))
  t.after(() => db.close())
  const roles = {
    staff: { role: 'staff' },
    member: { role: 'guest', customerId: 'c1' },
    visitor: { role: 'guest', customerId: 'c2' }
  }
  const actions = { ...stay.actions, ...trade.actions, ...crm.actions, 'order.pay': checkout }
  const who = (s, user) => context(s, { now: day + 'T02:00:00.000Z', ...roles[user] })
  function run(user, name, params, key) {
    if (name === 'order.quote') {
      const s = db.read()
      return checkout(s, params, who(s, user), true)
    }
    return db.write({ key, hash: JSON.stringify([user, name, params]) },
      s => actions[name](s, params, who(s, user))).result
  }
  const report = () => {
    const s = db.read()
    return reports(s, {}, who(s, 'staff'))
  }
  return { read: db.read, run, report }
}

test('C03/C04/C07 预售券、挂房和会员卡连用，试算、回滚与重试均不重复扣款', t => {
  const { run, read, report } = property(t)
  const req = { ...arrival, voucher: 'PRE2026' }
  const booked = run('member', 'room.book', req)
  const orderId = booked.id
  // 468 × 95% − 100，保留房单报价。重复使用券失败也须释放 r102。
  assert.equal(booked.total, 344.6)
  const bookedState = read()
  assert.throws(() => run('member', 'room.book', { ...req, roomIds: ['r102'] }), /已使用/)
  assert.deepEqual(read(), bookedState)
  run('staff', 'room.checkIn', { orderId })
  const meal = run('staff', 'trade.create', {
    kind: 'dining', items: [{ productId: 'd1', quantity: 1 }], roomOrderId: orderId
  })
  assert.equal(meal.total, 128)
  const params = { orderId, method: 'balance', couponId: 'cp1' }
  const initial = read()
  assert.throws(() => run('member', 'order.pay', { ...params, orderId: meal.id }), /挂房/)
  assert.throws(() => run('visitor', 'order.pay', params), /未找到/)
  assert.equal(run('member', 'order.quote', params).due, 442.6)
  assert.throws(() => run('member', 'order.pay', { ...params, expectedDue: 342.6 }), /金额已变化/)
  assert.deepEqual(read(), initial)
  const pay = () => run('member', 'order.pay', { ...params, expectedDue: 442.6 }, 'member:payment')
  assert.equal(pay().paid, 442.6)
  const settled = read()
  assert.equal(pay().paid, 442.6)
  assert.throws(() => run('member', 'order.pay', params), /已结算/)
  assert.deepEqual(read(), settled)
  run('staff', 'room.checkOut', { orderId })
  const s = read()
  const customer = s.customers.find(x => x.id === 'c1')
  assert.equal(customer.balance, 2557.4)
  assert.equal(customer.points, 60442)
  assert.equal(s.coupons.find(x => x.id === 'cp1').usedOrderId, orderId)
  assert.equal(s.vouchers.find(x => x.code === 'PRE2026').usedOrderId, orderId)
  assert.equal(s.rooms.find(x => x.id === 'r101').status, 'dirty')
  assert.equal(s.payments.length, 1)
  const daily = report()
  assert.equal(daily.sales, 472.6)
  assert.equal(daily.received, 442.6)
  assert.equal(daily.unpaid, 0)
})

test('C05 企业协议房价与签单、退房、按单结算共用一份应收', t => {
  const { run, read, report } = property(t)
  const company = run('staff', 'saveCompany', { name: '湖畔会务', discount: 0.8, limit: 460 })
  const companyId = company.id
  const order = run('staff', 'room.book', { ...arrival, companyId, customerId: 'c1' })
  assert.equal(order.total, 374.4)
  const orderId = order.id
  run('staff', 'room.checkIn', { orderId })
  assert.throws(() => run('staff', 'order.pay', { orderId, method: 'credit', companyId: 'b1' }), /协议企业/)
  run('staff', 'order.pay', { orderId, method: 'credit', companyId })
  run('staff', 'room.checkOut', { orderId })
  assert.equal(report().receivable, 374.4)
  assert.equal(report().received, 0)
  assert.ok(read().companies.find(x => x.id === companyId).warning)
  assert.throws(() => run('staff', 'settleCompany', { orderId, companyId }), /余额/)
  run('staff', 'recharge', { companyId, amount: 400 })
  run('staff', 'settleCompany', { orderId, companyId })
  const s = read()
  assert.equal(s.companies.find(x => x.id === companyId).balance, 25.6)
  assert.equal(s.companies.find(x => x.id === companyId).warning, false)
  assert.equal(s.orders[0].status, 'completed')
  assert.equal(s.payments[0].method, 'company')
  assert.equal(report().received, 374.4)
  assert.equal(report().receivable, 0)
})

test('C01/C02/C06/C08 住客开卡、领取假期券、带推荐下单、房费支付和会员升级', t => {
  const { run, read } = property(t)
  run('visitor', 'joinMember', {})
  run('visitor', 'applyReferral', { code: 'LAKE' })
  const template = run('staff', 'saveCouponTemplate', {
    name: '假期立减', type: 'cash', value: 50, minSpend: 1000, start: '2027-01-01', end: '2027-01-03'
  })
  const coupon = run('visitor', 'claimCoupon', { templateId: template.id })
  const order = run('visitor', 'room.book', {
    ...arrival, guest: '林溪', phone: '13800000002', checkIn: '2027-01-01', checkOut: '2027-01-06'
  })
  const params = { orderId: order.id, method: 'wechat', couponId: coupon.id }
  assert.equal(run('visitor', 'order.quote', params).due, 2173)
  const paid = run('visitor', 'order.pay', params)
  assert.equal(paid.paid, 2173)
  const s = read()
  const customer = s.customers.find(x => x.id === 'c2')
  assert.equal(customer.level, 2)
  assert.equal(customer.points, 2173)
  assert.equal(s.commissions.length, 1)
  assert.equal(s.commissions[0].amount, 108.65)
  assert.equal(s.distributors.find(x => x.code === 'LAKE').sales, 2173)
})
