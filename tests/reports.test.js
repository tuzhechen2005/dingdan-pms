'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createState, context } = require('../backend/core')
const { dispatch } = require('../backend/actions')
const { daily } = require('../backend/domains/stay')
const { reports } = require('../backend/reports')

const first = '2026-12-16'
const second = '2026-12-17'
const third = '2026-12-18'
const booking = { roomIds: ['r101'], guest: '李沐', phone: '13800000001', checkIn: second, checkOut: third }

function property() {
  const s = createState(first)
  // 取上海凌晨，确保所有流水按门店日期而非 UTC 切日。
  const staff = day => ({ role: 'staff', now: new Date(day + 'T01:30:00+08:00').toISOString() })
  const run = (day, action, params) => dispatch(s, staff(day), action, params)
  const guest = (day, action, params) => dispatch(s, { ...staff(day), role: 'guest', customerId: 'c1' }, action, params)
  const report = (start, end = start, asOf = end) => reports(s, { start, end }, context(s, staff(asOf)))
  return { s, run, guest, report }
}

test('A04 跨日挂房按各自消费日列未付和应收，签单与结算均不重复计入门店余额', () => {
  const { run, report } = property()
  const stay = run(first, 'room.book', {
    ...booking, roomIds: ['r201'], checkIn: first, checkOut: second, customerId: 'c3', channel: '携程'
  })
  assert.equal(stay.total, 601.2)
  run(first, 'room.checkIn', { orderId: stay.id })
  const meal = run(second, 'trade.create', { kind: 'dining', items: [{ productId: 'd1', quantity: 1 }] })
  assert.equal(meal.total, 128)
  run(second, 'trade.attach', { orderId: meal.id, roomOrderId: stay.id })
  const checkBalances = (day, sales, unpaid, credit, totalUnpaid, totalCredit) => {
    const r = report(day, day, third)
    assert.equal(r.sales, sales, day + ' 下单金额')
    assert.equal(r.unpaid, unpaid, day + ' 未付')
    assert.equal(r.receivable, credit, day + ' 应收')
    assert.equal(r.outstandingUnpaid, totalUnpaid, '全店未付')
    assert.equal(r.outstandingCredit, totalCredit, '全店应收')
  }
  checkBalances(first, 601.2, 601.2, 0, 729.2, 0)
  checkBalances(second, 128, 128, 0, 729.2, 0)
  checkBalances(third, 0, 0, 0, 729.2, 0)
  const charge = { orderId: stay.id, companyId: 'b1' }
  run(second, 'order.pay', { ...charge, method: 'credit' })
  run(second, 'room.checkOut', { orderId: stay.id })
  checkBalances(first, 601.2, 0, 601.2, 0, 729.2)
  checkBalances(second, 128, 0, 128, 0, 729.2)
  checkBalances(third, 0, 0, 0, 0, 729.2)
  assert.equal(report(first, second).receivable, 729.2)
  run(third, 'settleCompany', charge)
  checkBalances(first, 601.2, 0, 0, 0, 0)
  checkBalances(second, 128, 0, 0, 0, 0)
  checkBalances(third, 0, 0, 0, 0, 0)
  assert.equal(report(first, second).received, 0)
  assert.equal(report(third).received, 729.2)
  assert.deepEqual(report(second).byChannel, [{ name: '前台', count: 1, amount: 128 }])
  assert.deepEqual(report(second).byChannelReceived, [])
  assert.deepEqual(report(third).byChannelReceived, [{ name: '携程', count: 1, amount: 729.2 }])
})

test('A04/S10 新增客房仅从启用日起计入房情和可用总房晚', () => {
  const { s, run, report } = property()
  const stay = run(first, 'room.book', { ...booking, checkIn: first, checkOut: third })
  run(first, 'room.checkIn', { orderId: stay.id })
  assert.equal(report(first).occupancy, 12.5)
  const room = run(second, 'room.save', { name: '403', type: '山景双床房', building: '云竹楼', price: 499 })
  assert.equal(report(first).occupancy, 12.5)
  assert.equal(room.createdOn, second)
  assert.equal(daily(s, first).rooms.length, 8)
  assert.equal(daily(s, second).rooms.length, 9)
  assert.equal(report(second).occupancy, 11.11)
  // 两个房晚除以 8 + 9 个实际库存房晚，不能使用最新库存回算。
  assert.equal(report(first, second).occupancy, 11.76)
  run(third, 'room.save', { id: room.id, price: 599 })
  assert.equal(report(second).occupancy, 11.11)
  assert.equal(report(first).occupancy, 12.5)
})

test('A04/C07 预售券全额抵房的发行额、核销额和当前在外余额可分别核对', () => {
  const { guest, report } = property()
  // 种子券 PRE2026 面值 100，不计入本期发行额。
  const voucher = guest(first, 'issueVoucher', { amount: 444.6 })
  const issued = report(first)
  assert.equal(issued.voucherIssued, 444.6)
  assert.equal(issued.voucherRedeemed, 0)
  assert.equal(issued.voucherOutstanding, 544.6)
  const order = guest(second, 'room.book', { ...booking, voucher: voucher.code })
  assert.equal(order.total, 0)
  assert.equal(order.paymentStatus, 'paid')
  const previous = report(first, first, second)
  assert.equal(previous.voucherIssued, 444.6)
  assert.equal(previous.voucherRedeemed, 0)
  assert.equal(previous.voucherOutstanding, 100)
  const used = report(second)
  assert.equal(used.voucherIssued, 0)
  assert.equal(used.voucherRedeemed, 444.6)
  assert.equal(used.voucherOutstanding, 100)
  assert.equal(used.received, 0)
  assert.equal(used.outstandingUnpaid, 0)
})

test('A04/C07 预订取消撤回核销，已过期的未用券不计入当前在外余额', () => {
  const { guest, report } = property()
  const voucher = guest(first, 'issueVoucher', { amount: 80, end: second })
  const order = guest(second, 'room.book', { ...booking, voucher: voucher.code })
  assert.equal(report(second).voucherRedeemed, 80)
  guest(second, 'room.cancel', { orderId: order.id })
  assert.equal(report(second).voucherRedeemed, 0)
  assert.equal(report(second).voucherOutstanding, 180)
  assert.equal(report(first, second, third).voucherOutstanding, 100)
  assert.equal(report(first, second, third).voucherIssued, 80)
  assert.equal(report(first, second, third).outstandingUnpaid, 0)
})

test('A04/C03/C06 充值、用券支付减免与分销佣金按各自发生日入表', () => {
  const { guest, run, report } = property()
  guest(first, 'applyReferral', { code: 'LAKE' })
  guest(first, 'recharge', { amount: 100 })
  run(first, 'recharge', { companyId: 'b1', amount: 75.25 })
  const voucher = guest(first, 'issueVoucher', { amount: 80 })
  const order = guest(first, 'room.book', { ...booking, voucher: voucher.code })
  assert.equal(order.total, 364.6)
  guest(second, 'order.pay', { orderId: order.id, method: 'balance', couponId: 'cp1', expectedDue: 334.6 })
  const sales = report(first)
  assert.equal(sales.recharged, 175.25)
  assert.equal(sales.received, 0)
  assert.equal(sales.paymentDiscount, 0)
  assert.equal(sales.commission, 4)
  const payment = report(second)
  assert.equal(payment.recharged, 0)
  assert.equal(payment.received, 334.6)
  assert.equal(payment.paymentDiscount, 30)
  assert.equal(payment.commission, 16.73)
  assert.equal(report(first, second).commission, 20.73)
})
