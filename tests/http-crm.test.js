'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { createServer } = require('../backend/server')

async function openProperty(t) {
  const server = createServer({ file: ':memory:' })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())))
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  async function request(actor, path, params, status = 200, key) {
    const headers = { Authorization: 'Bearer demo-' + actor }
    if (params) headers['Content-Type'] = 'application/json'
    if (key) headers['Idempotency-Key'] = key
    const response = await fetch(base + path, {
      method: params ? 'POST' : 'GET', headers, body: JSON.stringify(params)
    })
    const body = await response.json()
    assert.equal(response.status, status, [actor, path, body.error].join(' '))
    assert.equal(body.ok, status === 200)
    if (!body.ok) {
      assert.equal(typeof body.error, 'string')
      assert.equal('data' in body, false)
      assert.equal('result' in body, false)
    }
    return body
  }
  const get = async (actor = 'staff', path = 'state') => (await request(actor, path)).data
  const post = (actor, action, params, status, key) => request(actor, 'actions/' + action, params, status, key)
  return { get, post }
}

function tomorrow(day) {
  return new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10)
}

test('HTTP C01/C02/C03/C04/C06/C07/C08 员工建档、转会员、调级、充值、赠券领券和分销预售', async t => {
  const { get, post } = await openProperty(t)
  const { today } = await get()
  const staff = async (action, params) => (await post('staff', action, params)).result
  const profile = { name: '唐悦', phone: '13900000081', tags: ['亲子'] }
  const customer = await staff('saveCustomer', profile)
  const customerId = customer.id
  assert.equal(customer.level, 0)
  await post('staff', 'saveCustomer', profile, 400)
  await staff('saveCustomer', { ...profile, id: customerId, tags: ['自驾', '亲子'] })
  const member = await staff('joinMember', { customerId })
  assert.ok(member.cardNo)
  await post('staff', 'joinMember', { customerId }, 400)
  await staff('setLevel', { customerId, level: 3 })
  await staff('recharge', { customerId, amount: 250.75 })
  const activity = await staff('saveCouponTemplate', {
    name: '周末九折', type: 'discount', value: 0.9, minSpend: 150,
    start: tomorrow(today), end: tomorrow(tomorrow(today))
  })
  const claimed = await staff('claimCoupon', { customerId, templateId: activity.id })
  await post('staff', 'claimCoupon', { customerId, templateId: activity.id }, 400)
  const affiliate = await staff('applyDistributor', { customerId })
  await staff('applyReferral', { customerId: 'c1', code: affiliate.code })
  const voucher = await staff('issueVoucher', { customerId: 'c1', amount: 180 })

  const state = await get()
  const saved = state.customers.find(x => x.id === customerId)
  assert.deepEqual(saved.tags, ['自驾', '亲子'])
  assert.equal(saved.level, 3)
  assert.equal(saved.discount, 0.85)
  assert.equal(saved.balance, 250.75)
  assert.equal(state.walletEntries.find(x => x.customerId === customerId).amount, 250.75)
  const cards = state.coupons.filter(x => x.customerId === customerId)
  assert.equal(cards.length, 2)
  assert.ok(cards.some(x => x.registration))
  assert.equal(cards.find(x => x.id === claimed.id).start, tomorrow(today))
  const source = state.distributors.find(x => x.id === affiliate.id)
  assert.equal(source.visits, 1)
  assert.equal(source.sales, 180)
  assert.equal(source.commission, 9)
  assert.equal(state.commissions[0].sourceId, voucher.id)
  const guest = await get('guest')
  assert.equal(guest.customers[0].referred, true)
  assert.ok(guest.vouchers.some(x => x.code === voucher.code))
  assert.ok(!JSON.stringify(guest).includes(profile.phone))
  assert.deepEqual(guest.commissions, [])
})

test('HTTP C05 企业协议计价、签单预警、充值、按单结算与收款复读', async t => {
  const { get, post } = await openProperty(t)
  const { today } = await get()
  const company = await post('staff', 'saveCompany', { name: '远山会展', limit: 460, discount: 0.8 })
  const companyId = company.result.id
  const booking = await post('staff', 'room.book', {
    companyId, guest: '张先生', phone: '13900000082',
    checkIn: tomorrow(today), checkOut: tomorrow(tomorrow(today)), roomIds: ['r101']
  })
  assert.equal(booking.result.total, 374.4)
  const params = { companyId, orderId: booking.result.id }
  await post('staff', 'order.pay', { ...params, method: 'credit' })
  const open = (await get()).companies.find(x => x.id === companyId)
  assert.equal(open.receivable, 374.4)
  assert.equal(open.warning, true)
  assert.equal((await get('staff', 'reports')).received, 0)
  await post('staff', 'settleCompany', params, 400)
  await post('staff', 'recharge', { companyId, amount: 400 })
  await post('guest', 'settleCompany', params, 403)
  await post('staff', 'settleCompany', params, 200, 'enterprise-1')
  const retry = await post('staff', 'settleCompany', params, 200, 'enterprise-1')
  assert.equal(retry.replayed, true)
  await post('staff', 'settleCompany', params, 400)
  const final = await get()
  const settled = final.companies.find(x => x.id === companyId)
  assert.equal(settled.receivable, 0)
  assert.equal(settled.warning, false)
  assert.equal(settled.balance, 25.6)
  assert.equal(final.payments.length, 1)
  assert.equal(final.payments[0].method, 'company')
  assert.equal(final.payments[0].amount, 374.4)
  assert.equal((await get('staff', 'reports')).received, 374.4)
  assert.equal((await get('staff', 'orders?kind=stay'))[0].paymentStatus, 'paid')
  const visitor = await get('new')
  for (const field of ['companies', 'walletEntries', 'payments', 'orders']) {
    assert.deepEqual(visitor[field], [], field)
  }
})

test('HTTP C01/C03/C04/C06/C07 住客开卡、充值、领券、分销、绑定推荐和购券后同单结算', async t => {
  const { get, post } = await openProperty(t)
  const { today } = await get('new')
  const sponsor = (await post('guest', 'applyDistributor', {})).result
  const joined = await post('new', 'joinMember', { name: '林悦', phone: '13900000083' })
  assert.equal(joined.result.id, 'c2')
  assert.equal(joined.result.level, 1)
  assert.equal('tags' in joined.result, false)
  assert.equal(joined.data.coupons.filter(x => x.registration).length, 1)
  await post('new', 'applyReferral', { code: sponsor.code })
  const fund = amount => post('new', 'recharge', { amount }, 200, 'topup-1')
  assert.equal((await fund(500)).replayed, false)
  assert.equal((await fund(500)).replayed, true)
  await post('new', 'recharge', { amount: 501 }, 409, 'topup-1')
  // Same key on a different guest must never replay the first customer's response.
  const separate = await post('guest', 'recharge', { amount: 10 }, 200, 'topup-1')
  assert.equal(separate.replayed, false)
  assert.equal(separate.result.id, 'c1')
  const coupon = (await post('new', 'claimCoupon', { templateId: 'holiday' })).result
  const voucher = (await post('new', 'issueVoucher', { amount: 80 })).result
  const booking = {
    guest: '林悦', phone: '13900000083', roomIds: ['r101'], voucher: voucher.code,
    checkIn: tomorrow(today), checkOut: tomorrow(tomorrow(today))
  }
  await post('guest', 'room.book', booking, 400)
  const order = (await post('new', 'room.book', booking)).result
  assert.equal(order.total, 364.6)
  const bill = { orderId: order.id, method: 'balance', couponId: coupon.id }
  assert.equal((await post('new', 'order.quote', bill)).result.due, 314.6)
  await post('new', 'order.pay', { ...bill, expectedDue: 300 }, 409)
  assert.equal((await get('new')).customers[0].balance, 500)
  await post('new', 'order.pay', { ...bill, expectedDue: 314.6 })
  const wallet = await get('new')
  assert.equal(wallet.customers[0].balance, 185.4)
  assert.equal(wallet.customers[0].points, 314)
  assert.equal(wallet.vouchers.find(x => x.id === voucher.id).usedOrderId, order.id)
  assert.equal(wallet.coupons.find(x => x.id === coupon.id).usedOrderId, order.id)
  assert.equal(wallet.payments.length, 1)
  assert.equal(wallet.payments[0].amount, 314.6)
  assert.deepEqual(wallet.commissions, [])
  assert.ok(wallet.walletEntries.every(x => x.customerId === 'c2'))
  const referrer = await get('guest')
  assert.deepEqual(referrer.customers.map(x => x.id), ['c1'])
  assert.equal(referrer.distributors[0].sales, 394.6)
  assert.equal(referrer.distributors[0].commission, 19.73)
  assert.deepEqual(referrer.commissions.map(x => x.source).sort(), ['order', 'voucher'])
  assert.ok(referrer.commissions.every(x => !Object.hasOwn(x, 'sourceId')))
  assert.ok(!JSON.stringify(referrer).includes(booking.phone))
  assert.ok(!JSON.stringify(referrer).includes(voucher.code))
  assert.deepEqual(referrer.orders, [])
  assert.deepEqual(referrer.payments, [])
})

test('HTTP C01–C08 住客不能调用五个员工动作或对他人执行六个自助动作', async t => {
  const { get, post } = await openProperty(t)
  const before = await get()
  const restricted = {
    saveCustomer: { name: '唐悦', phone: '13900000084' },
    setLevel: { customerId: 'c1', level: 3 },
    saveCouponTemplate: { name: '越权', type: 'cash', value: 10, minSpend: 0, start: before.today, end: tomorrow(before.today) },
    saveCompany: { name: '湖畔会务', limit: 5000, discount: 0.9 },
    settleCompany: { companyId: 'b1', orderId: 'unavailable' }
  }
  for (const [name, params] of Object.entries(restricted)) {
    await post('guest', name, params, 403)
  }
  const personal = {
    joinMember: {},
    recharge: { amount: 50 },
    claimCoupon: { templateId: 'holiday' },
    issueVoucher: { amount: 100 },
    applyDistributor: {},
    applyReferral: { code: 'LAKE' }
  }
  for (const [name, params] of Object.entries(personal)) {
    const body = await post('guest', name, { ...params, customerId: 'c2' }, 400)
    assert.match(body.error, /本人/)
  }
  await post('new', 'recharge', { companyId: 'b1', amount: 10 }, 400)
  await post('unknown', 'joinMember', {}, 401)
  const after = await get()
  for (const field of ['revision', 'customers', 'companies', 'distributors', 'coupons', 'vouchers', 'walletEntries', 'logs']) {
    assert.deepEqual(after[field], before[field], field + ' should be unchanged')
  }
})
