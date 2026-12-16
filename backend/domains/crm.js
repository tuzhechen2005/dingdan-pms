'use strict'

const { randomBytes } = require('node:crypto')
const { assert, money, date, addDays } = require('../common')

const guestActions = ['joinMember', 'claimCoupon', 'recharge', 'issueVoucher', 'applyDistributor', 'applyReferral']

function seed(today) {
  const memberLevels = [
    { level: 0, name: '散客', threshold: 0, discount: 1 },
    { level: 1, name: '银卡', threshold: 0, discount: 0.95 },
    { level: 2, name: '金卡', threshold: 2000, discount: 0.9 },
    { level: 3, name: '黑金卡', threshold: 8000, discount: 0.85 }
  ]
  const customers = [
    { id: 'c1', name: '李沐', phone: '13800000001', tags: ['亲子'], level: 1, cardNo: 'M1001', balance: 3000, points: 60000 },
    { id: 'c2', name: '林溪', phone: '13800000002', tags: [], level: 0, cardNo: '', balance: 0, points: 0 },
    { id: 'c3', name: '陈舟', phone: '13800000003', tags: ['自驾'], level: 2, cardNo: 'M1003', balance: 500, points: 1200 }
  ].map(x => ({ ...x, spent: 0, discount: memberLevels[x.level].discount }))
  const couponTemplates = [
    { id: 'welcome', name: '新会员礼券', type: 'cash', value: 30, minSpend: 100, registration: true },
    { id: 'holiday', name: '度假立减券', type: 'cash', value: 50, minSpend: 300, registration: false },
    { id: 'escape', name: '山居九折券', type: 'discount', value: 0.9, minSpend: 100, registration: false }
  ].map(x => ({ ...x, start: today, end: addDays(today, 90) }))
  return {
    memberLevels, customers, couponTemplates,
    companies: [{ id: 'b1', name: '云岭会展', discount: 0.9, balance: 1000, limit: 10000, receivable: 0, warning: false }],
    coupons: [{ ...couponTemplates[0], id: 'cp1', templateId: 'welcome', customerId: 'c1', usedOrderId: null }],
    vouchers: [{ id: 'v1', code: 'PRE2026', customerId: 'c1', amount: 100, end: addDays(today, 90), usedOrderId: null }],
    distributors: [{ id: 'd1', customerId: 'c3', code: 'LAKE', visits: 0, sales: 0, commission: 0 }],
    commissions: [], walletEntries: []
  }
}

function guestProfile(customer) {
  const { id, name, phone, level, cardNo, discount, balance, points, spent } = customer
  return { id, name, phone, level, cardNo, discount, balance, points, spent, referred: !!customer.distributorId }
}

function guestView(s, c) {
  const own = x => x.customerId === c.customerId
  const distributors = s.distributors.filter(own)
  return {
    memberLevels: s.memberLevels,
    customers: s.customers.filter(x => x.id === c.customerId).map(guestProfile),
    companies: [],
    couponTemplates: s.couponTemplates,
    coupons: s.coupons.filter(own),
    vouchers: s.vouchers.filter(own),
    walletEntries: s.walletEntries.filter(own),
    distributors,
    commissions: s.commissions.filter(x => distributors.some(d => d.id === x.distributorId))
      .map(({ id, distributorId, source, amount, createdAt }) => ({ id, distributorId, source, amount, createdAt }))
  }
}

function staffOnly(c) {
  assert(c.role === 'staff', '仅员工可操作')
}

function customerFor(s, id, c) {
  if (c.role === 'guest') {
    assert(!id || id === c.customerId, '仅限本人操作')
    id = c.customerId
  }
  const customer = s.customers.find(x => x.id === id)
  assert(customer, '请选择有效客户')
  return customer
}

function companyFor(s, id) {
  const company = s.companies.find(x => x.id === id)
  assert(company, '请选择有效企业')
  return company
}

function amountOf(value, allowZero = false) {
  const valid = typeof value === 'number' || (typeof value === 'string' && /^\d+(\.\d{1,2})?$/.test(value))
  const amount = valid ? Number(value) : NaN
  assert(Number.isFinite(amount) && amount === money(amount) && amount <= 10000000 &&
    (amount > 0 || (allowZero && amount === 0)), '金额需在允许范围内且最多两位小数')
  return amount
}

function label(value, max, field) {
  assert(typeof value === 'string' && value.trim() && value.trim().length <= max, field + '格式有误')
  return value.trim()
}

function contact(s, fields, existing) {
  const name = label(fields.name ?? existing?.name, 40, '姓名')
  const phone = label(fields.phone ?? existing?.phone, 20, '手机号码')
  assert(/^1[3-9]\d{9}$/.test(phone), '请填写 11 位手机号码')
  assert(!s.customers.some(x => x.id !== existing?.id && x.phone === phone), '该手机号已建档')
  return { name, phone }
}

function saveCustomer(s, p, c) {
  staffOnly(c)
  const current = p.id ? customerFor(s, p.id, c) : null
  const profile = contact(s, p, current)
  const tags = p.tags ?? current?.tags ?? []
  assert(Array.isArray(tags) && tags.length <= 20, '每位客户最多设置 20 个标签')
  profile.tags = [...new Set(tags.map(x => label(x, 20, '标签')))]
  const customer = current || {
    id: c.id('customer'), level: 0, discount: 1, cardNo: '', balance: 0, points: 0, spent: 0
  }
  Object.assign(customer, profile)
  if (!current) s.customers.push(customer)
  c.log('saveCustomer', customer.id)
  return customer
}

function assignLevel(s, customer, level) {
  const rule = s.memberLevels.find(x => x.level === level && level > 0)
  assert(rule, '会员等级无效')
  Object.assign(customer, { level: rule.level, discount: rule.discount })
}

function setLevel(s, p, c) {
  staffOnly(c)
  const customer = customerFor(s, p.customerId, c)
  assert(customer.level, '请先注册会员')
  assignLevel(s, customer, p.level)
  c.log('setLevel', customer.id + ' 等级 ' + customer.level)
  return customer
}

function grant(s, template, customer, c) {
  const coupon = { ...template, id: c.id('coupon'), templateId: template.id, customerId: customer.id, usedOrderId: null }
  s.coupons.push(coupon)
  return coupon
}

function joinMember(s, p, c) {
  const customer = customerFor(s, p.customerId, c)
  assert(!customer.level, '已注册会员')
  const profile = contact(s, p, customer)
  Object.assign(customer, profile, { cardNo: c.id('M') })
  assignLevel(s, customer, 1)
  for (const template of s.couponTemplates.filter(x => x.registration)) {
    grant(s, { ...template, start: c.today, end: addDays(c.today, 90) }, customer, c)
  }
  c.log('joinMember', customer.id)
  return c.role === 'guest' ? guestProfile(customer) : customer
}

function saveCouponTemplate(s, p, c) {
  staffOnly(c)
  const current = p.id ? s.couponTemplates.find(x => x.id === p.id) : null
  assert(!p.id || (current && !current.registration), '请选择可编辑的领券活动')
  const name = label(p.name, 60, '活动名称')
  assert(['cash', 'discount'].includes(p.type), '请选择现金券或折扣券')
  const value = amountOf(p.value)
  const minSpend = amountOf(p.minSpend, true)
  if (p.type === 'discount') assert(value < 1, '折扣须大于 0 且小于 1')
  const start = date(p.start)
  const end = date(p.end)
  assert(start <= end && end >= c.today, '优惠券日期范围无效')
  const template = current || { id: c.id('template'), registration: false }
  Object.assign(template, { name, type: p.type, value, minSpend, start, end })
  if (!current) s.couponTemplates.push(template)
  c.log('saveCouponTemplate', template.id)
  return template
}

function claimCoupon(s, p, c) {
  const customer = customerFor(s, p.customerId, c)
  assert(customer.level, '请先注册会员')
  const template = s.couponTemplates.find(x => x.id === p.templateId)
  assert(template, '优惠券活动不存在')
  assert(!template.registration, '注册赠券不能手动领取')
  // 可提前领取未来入住日期的券。在付款试算和结账时按相同的条件验券。
  assert(c.today <= template.end, '已超出领券有效期')
  assert(!s.coupons.some(x => x.customerId === customer.id && x.templateId === template.id), '该优惠券已领取')
  const coupon = grant(s, template, customer, c)
  c.log('claimCoupon', coupon.id)
  return coupon
}

// 资金与积分只在这一处变更。退回的历史明细可与余额独立核对。
function post(s, c, owner, type, amount, points = 0, orderId = null) {
  const isCompany = Object.hasOwn(owner, 'receivable')
  const account = isCompany ? { companyId: owner.id } : { customerId: owner.id }
  const balance = money(owner.balance + amount)
  assert(balance >= 0, '账户余额不足')
  assert(isCompany || owner.points + points >= 0, '积分不足')
  owner.balance = balance
  if (!isCompany) owner.points += points
  const entry = { id: c.id('wallet'), ...account, type, amount, points, orderId, createdAt: c.now }
  s.walletEntries.push(entry)
  return entry
}

function recharge(s, p, c) {
  const amount = amountOf(p.amount)
  let owner
  if (p.companyId) {
    staffOnly(c)
    assert(!p.customerId, '一次只能给一个账户充值')
    owner = companyFor(s, p.companyId)
  } else {
    owner = customerFor(s, p.customerId, c)
    assert(owner.level, '请先注册会员')
  }
  post(s, c, owner, 'recharge', amount)
  c.log('recharge', owner.id + ' +' + amount)
  return c.role === 'guest' ? guestProfile(owner) : owner
}

function updateCredit(company, delta) {
  const receivable = money(company.receivable + delta)
  assert(receivable >= 0 && receivable <= company.limit, '挂账超出企业授信额度')
  company.receivable = receivable
  company.warning = receivable > 0 && receivable >= money(company.limit * 0.8)
}

function saveCompany(s, p, c) {
  staffOnly(c)
  const current = p.id ? companyFor(s, p.id) : null
  const name = label(p.name, 60, '企业名称')
  assert(!s.companies.some(x => x.id !== p.id && x.name === name), '该企业已建档')
  const limit = amountOf(p.limit, true)
  const discount = amountOf(p.discount)
  assert(discount <= 1, '协议折扣应在 0 与 1 之间')
  const company = current || { id: c.id('company'), balance: 0, receivable: 0 }
  assert(limit >= company.receivable, '新授信额度不能低于现有欠款')
  Object.assign(company, { name, discount, limit })
  updateCredit(company, 0)
  if (!current) s.companies.push(company)
  c.log('saveCompany', company.id)
  return company
}

function roomRate(s, { price, customerId, companyId }) {
  const customer = customerId ? customerFor(s, customerId, { role: 'staff' }) : null
  const company = companyId ? companyFor(s, companyId) : null
  return money(price * Math.min(customer?.discount ?? 1, company?.discount ?? 1))
}

function quote(s, order, p, c) {
  assert(order.paymentStatus === 'unpaid' && !order.debited && order.status !== 'cancelled', '订单已结算或已取消')
  if (c.role === 'guest') assert(order.customerId === c.customerId, '仅限本人操作')
  const customer = order.customerId ? customerFor(s, order.customerId, c) : null
  let due = order.total
  let pointsUsed = 0
  if (p.method === 'credit') {
    staffOnly(c)
    assert(!p.couponId, '企业挂账不可使用优惠券')
    const company = companyFor(s, p.companyId)
    assert(!order.companyId || company.id === order.companyId, '协议企业与挂账企业不符')
    assert(money(company.receivable + due) <= company.limit, '挂账超出企业授信额度')
  }
  if (p.method === 'balance' || p.method === 'points') {
    assert(customer?.level, '请先绑定会员')
    // 房单已按预订时协议定价，不因后续会员级别变更重新打折。
    if (p.method === 'balance' && order.kind !== 'stay') due = money(due * customer.discount)
  }
  if (p.couponId) {
    const coupon = s.coupons.find(x => x.id === p.couponId && x.customerId === customer?.id)
    assert(coupon, '无效优惠券')
    assert(!coupon.usedOrderId, '优惠券已使用')
    assert(!coupon.reservedFor || coupon.reservedFor === order.id, '优惠券正在其他订单支付中',409)
    const day = order.kind === 'stay' ? order.checkIn : c.couponDay || c.today
    assert(day >= coupon.start && day <= coupon.end, '不在优惠券有效期内')
    assert(due >= coupon.minSpend, '未达到优惠券使用门槛')
    due = money(coupon.type === 'cash' ? Math.max(0, due - coupon.value) : due * coupon.value)
  }
  if (p.method === 'balance') assert(customer.balance >= due, '会员卡余额不足')
  if (p.method === 'points') {
    pointsUsed = Math.round(due * 100)
    assert(customer.points >= pointsUsed, '会员积分不足')
  }
  return { due, discount: money(order.total - due), pointsUsed, couponId: p.couponId || null }
}

// 与主收款操作共享同一个数据库事务。这里不生成收款流水。
function debit(s, order, p, c) {
  const q = quote(s, order, p, c)
  assert(p.expectedDue === undefined || p.expectedDue === q.due, '金额已变化，请重新试算', 409)
  if (p.method === 'balance' || p.method === 'points') {
    const customer = customerFor(s, order.customerId, c)
    post(s, c, customer, 'purchase', p.method === 'balance' ? -q.due : 0, -q.pointsUsed || 0, order.id)
  }
  if (p.method === 'credit') updateCredit(companyFor(s, p.companyId), q.due)
  if (q.couponId) s.coupons.find(x => x.id === q.couponId).usedOrderId = order.id
  order.debited = true
  return q
}

function settleCompany(s, p, c) {
  staffOnly(c)
  const company = companyFor(s, p.companyId)
  const order = s.orders.find(x => x.id === p.orderId && x.companyId === company.id)
  assert(order?.paymentStatus === 'credit' && order.status !== 'cancelled', '未找到该企业待结算的挂账订单')
  const amount = money(order.total - (order.paymentDiscount || 0))
  assert(company.receivable >= amount, '企业挂账金额不符')
  post(s, c, company, 'settle', -amount, 0, order.id)
  updateCredit(company, -amount)
  Object.assign(order, { paymentStatus: 'paid', paymentMethod: 'company', paid: amount, paidAt: c.now })
  s.payments.unshift({
    id: c.id('pay'), kind: order.kind, amount, method: 'company', companyId: company.id,
    customerId: order.customerId, orderId: order.id, createdAt: c.now, date: c.today
  })
  reward(s, order, c)
  c.log('settleCompany', order.id)
  return order
}

function reward(s, order, c) {
  if (order.paymentStatus !== 'paid' || order.status === 'cancelled' || !order.customerId ||
      order.rewarded || !order.paid || (order.paymentMethod || order.method) === 'points') return
  const customer = customerFor(s, order.customerId, c)
  customer.spent = money(customer.spent + order.paid)
  if (customer.level) {
    const points = Math.floor(order.paid)
    if (points) post(s, c, customer, 'reward', 0, points, order.id)
    for (const rule of s.memberLevels) {
      if (rule.threshold <= customer.spent && rule.level > customer.level) assignLevel(s, customer, rule.level)
    }
  }
  if (order.channel === '微官网') commission(s, c, customer, 'order', order.id, order.paid)
  order.rewarded = true
}

function code(prefix) {
  return prefix + randomBytes(5).toString('hex').toUpperCase()
}

function applyDistributor(s, p, c) {
  const customer = customerFor(s, p.customerId, c)
  assert(customer.level, '请先注册会员')
  assert(!s.distributors.some(x => x.customerId === customer.id), '已开通分销')
  const distributor = {
    id: c.id('dist'), customerId: customer.id, code: code('D'), visits: 0, sales: 0, commission: 0
  }
  s.distributors.push(distributor)
  c.log('applyDistributor', distributor.id)
  return distributor
}

function applyReferral(s, p, c) {
  const customer = customerFor(s, p.customerId, c)
  assert(!customer.distributorId, '已绑定推荐人')
  const invite = label(p.code, 32, '邀请码').toUpperCase()
  const distributor = s.distributors.find(x => x.code === invite)
  assert(distributor, '邀请码无效')
  assert(distributor.customerId !== customer.id, '不能使用本人的邀请码')
  // 沿推荐链向上检查，防止 A → B → C → A。
  const visited = new Set([customer.id])
  for (let d = distributor; d;) {
    assert(!visited.has(d.customerId), '禁止循环推荐')
    visited.add(d.customerId)
    const parentId = s.customers.find(x => x.id === d.customerId)?.distributorId
    d = s.distributors.find(x => x.id === parentId)
  }
  distributor.visits++
  customer.distributorId = distributor.id
  c.log('applyReferral', customer.id)
  return { referred: true }
}

function commission(s, c, customer, source, sourceId, sale) {
  const distributor = s.distributors.find(x => x.id === customer.distributorId)
  if (!distributor) return
  const amount = money(sale * 0.05)
  distributor.sales = money(distributor.sales + sale)
  distributor.commission = money(distributor.commission + amount)
  s.commissions.push({ id: c.id('fee'), distributorId: distributor.id, source, sourceId, amount, createdAt: c.now })
}

function issueVoucher(s, p, c) {
  const customer = customerFor(s, p.customerId, c)
  const amount = amountOf(p.amount)
  const end = p.end == null ? addDays(c.today, 90) : date(p.end)
  assert(end >= c.today, '预售券有效期已过')
  const voucher = {
    id: c.id('voucher'), customerId: customer.id, code: code('V'), amount, end, usedOrderId: null, createdAt: c.now
  }
  s.vouchers.push(voucher)
  commission(s, c, customer, 'voucher', voucher.id, amount)
  c.log('issueVoucher', voucher.id)
  return voucher
}

function redeemVoucher(s, { customerId, orderId, code, amount }, c) {
  const customer = customerFor(s, customerId, c)
  const order = s.orders.find(x => x.id === orderId)
  assert(order?.kind === 'stay' && order.customerId === customer.id, '预售券与房单客户不符')
  const token = label(code, 32, '预售券码').toUpperCase()
  const voucher = s.vouchers.find(x => x.code === token && x.customerId === customer.id)
  assert(voucher, '无效预售券')
  assert(!voucher.usedOrderId, '预售券已使用')
  assert(!s.vouchers.some(x => x.usedOrderId === orderId), '每单只限一张预售券')
  assert(c.today <= voucher.end && order.checkIn <= voucher.end, '不在预售券有效期内')
  assert(amount > 0, '订单金额需大于零')
  voucher.usedOrderId = orderId
  c.log('redeemVoucher', orderId)
  return Math.min(voucher.amount, amount)
}

function releaseVoucher(s, orderId, c) {
  const voucher = s.vouchers.find(x => x.usedOrderId === orderId)
  if (!voucher) return
  const order = s.orders.find(x => x.id === orderId)
  assert(order?.paymentStatus === 'unpaid', '已支付订单不能退回预售券')
  voucher.usedOrderId = null
  c.log('releaseVoucher', orderId)
}

module.exports = {
  seed, guestActions, guestView, roomRate, quote, debit, reward, redeemVoucher, releaseVoucher,
  actions: {
    saveCustomer, joinMember, setLevel, recharge, claimCoupon, saveCouponTemplate,
    saveCompany, settleCompany, applyDistributor, applyReferral, issueVoucher
  }
}
