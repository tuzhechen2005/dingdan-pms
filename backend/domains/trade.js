'use strict'

const { randomInt } = require('node:crypto')
const { money, assert, date } = require('../common')

const kinds = ['dining', 'shop', 'activity', 'venue', 'package']
const services = ['activity', 'venue', 'package']
const limit = 1000000

function seed() {
  const products = [
    {id:'d1', kind:'dining', name:'荔枝木烧鸡', price:128, unit:'份', weighted:false, description:'整只斩件，配姜葱蘸料'},
    {id:'d2', kind:'dining', name:'清蒸山泉鲩鱼', price:68, unit:'斤', weighted:true, description:'按鲜重计价，豉油葱丝清蒸'},
    {id:'d3', kind:'dining', name:'蒜蓉迟菜心', price:32, unit:'份', weighted:false},
    {id:'d4', kind:'dining', name:'荔枝蜜柠檬茶', price:18, unit:'杯', weighted:false},
    {id:'d5', kind:'dining', name:'吕田焖大肉', price:88, unit:'份', weighted:false},
    {id:'d6', kind:'dining', name:'山水豆腐花', price:12, unit:'碗', weighted:false},
    {id:'s1', kind:'shop', name:'山泉水', price:5, unit:'瓶', stock:48},
    {id:'s2', kind:'shop', name:'从化荔枝蜜礼盒', price:168, unit:'盒', stock:12, description:'双罐装，前台自提'},
    {id:'s3', kind:'shop', name:'竹编风铃', price:38, unit:'个', stock:8},
    {id:'s4', kind:'shop', name:'轻便溯溪鞋', price:68, unit:'双', stock:24},
    {id:'s5', kind:'shop', name:'山泉浴巾', price:48, unit:'条', stock:36},
    {id:'a1', kind:'activity', name:'溪畔自然寻宝', price:58, unit:'次', billing:'once', description:'溪边步道集合，含自然观察手册和带队讲解'},
    {id:'a2', kind:'activity', name:'松林温泉私汤', price:120, unit:'小时', billing:'hour', description:'独立汤池，预约时段内专享，含毛巾和茶水'},
    {id:'a3', kind:'activity', name:'竹影温泉私汤', price:160, unit:'小时', billing:'hour', description:'竹林庭院汤池，含茶水和果盘'},
    {id:'a4', kind:'activity', name:'山谷温泉日票', price:98, unit:'张', billing:'once', description:'预约当日入场，公共泡池通用'},
    {id:'a5', kind:'activity', name:'溪石彩绘工坊', price:68, unit:'次', billing:'once', description:'溪畔工坊手作体验，含画材与纪念盒'},
    {id:'v1', kind:'venue', name:'听溪会议厅', price:380, unit:'小时', billing:'hour', description:'80 人会议厅，含投影和音响'},
    {id:'v2', kind:'venue', name:'荔林草坪包场', price:1200, unit:'场', billing:'once', description:'溪边草坪，适合团建和户外聚会'},
    {id:'v3', kind:'venue', name:'山景宴会厅', price:1800, unit:'场', billing:'once', description:'可摆 20 桌，餐费另计'},
    {id:'p1', kind:'package', name:'双人山野下午茶', price:198, unit:'套', description:'溪畔双人茶席、时令果盘与手作茶点'},
    {id:'p2', kind:'package', name:'亲子溪畔体验', price:268, unit:'套', description:'两大一小，含自然寻宝、溪石彩绘与轻食'},
    {id:'p3', kind:'package', name:'温泉双人晚餐套票', price:398, unit:'套', description:'山谷温泉日票两张，含荔枝木烧鸡和双人晚餐配菜'}
  ]
  return { products:products.map(p => ({...p, discount:1, soldOut:false})), stockLogs:[] }
}

function text(value = '', max = 100) {
  assert(typeof value === 'string' && value.trim().length <= max, '文本格式或长度不合规')
  return value.trim()
}

function numeric(value, label, max = limit, scale = 1, allowZero = false) {
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)) value = Number(value)
  assert(Number.isFinite(value) && value <= max && (allowZero ? value >= 0 : value > 0)
    && Math.round(value * scale) / scale === value, label + '超出范围或精度不正确')
  return value
}

const price = value => numeric(value, '价格', limit, 100)
const discount = value => numeric(value, '折扣', 1, 10000)
function flag(value) {
  assert(typeof value === 'boolean', '请传入布尔值')
  return value
}

function product(s, id, kind) {
  const found = s.products.find(x => x.id === id)
  assert(found && (!kind || found.kind === kind), '商品不存在或所属业态不符')
  return found
}

function saveProduct(s, p, c) {
  const old = p.id ? product(s, p.id) : null
  const kind = p.kind ?? old?.kind
  assert(kinds.includes(kind) && (!old || old.kind === kind), '业态无效或不可更改')
  const next = {
    id: old?.id || c.id('product'), kind,
    name: text(p.name ?? old?.name, 50), unit: text(p.unit ?? old?.unit, 10),
    price: price(p.price ?? old?.price), description: text(p.description ?? old?.description, 300),
    discount: discount(p.discount ?? old?.discount ?? 1),
    soldOut: flag(p.soldOut ?? old?.soldOut ?? false)
  }
  assert(next.name && next.unit, '请填写名称和计量单位')
  if (kind === 'dining') next.weighted = flag(p.weighted ?? old?.weighted ?? false)
  if (kind === 'shop') next.stock = old?.stock ?? 0
  if (kind === 'activity' || kind === 'venue') {
    next.billing = p.billing ?? old?.billing ?? 'once'
    assert(['once','hour'].includes(next.billing), '计费方式无效')
  }
  if (old) Object.assign(old, next)
  else s.products.push(next)
  c.log('product.save', next.name + (next.soldOut ? ' 已沽清' : ' ¥' + next.price))
  return next
}

// 先校验整批变动，再统一入账。商品销售时将同一商品的多行数量合并。
function movement(s, {productId, type, quantity, note}, orderId) {
  const sku = product(s, productId, 'shop')
  assert(['in','out','count'].includes(type), '库存操作类型错误')
  quantity = numeric(quantity, '库存数量', limit, 1, type === 'count')
  const before = sku.stock
  const after = type === 'count' ? quantity : before + (type === 'in' ? quantity : -quantity)
  assert(after >= 0, sku.name + '库存不足')
  assert(after <= limit, '超出库存上限')
  return {productId, name:sku.name, type, quantity, before, after, note:text(note, 300), orderId}
}

function postStock(s, change, c) {
  const log = {...change, id:c.id('stock'), createdAt:c.now}
  product(s, change.productId, 'shop').stock = change.after
  s.stockLogs.push(log)
  return log
}

function importStock(s, p, c) {
  assert(Array.isArray(p.rows) && p.rows.length && p.rows.length <= s.products.length, '导入行数不合规')
  const seen = new Set()
  const changes = p.rows.map(row => {
    assert(row && !seen.has(row.productId), '导入商品缺失或重复')
    seen.add(row.productId)
    return movement(s, {productId:row.productId, quantity:row.quantity, type:'count', note:'批量导入'})
  })
  for (const change of changes) postStock(s, change, c)
  c.log('stock.import', '批量盘点 ' + changes.length + ' 件商品')
  return {count:changes.length}
}

function saleChanges(s, items, type) {
  const sums = new Map()
  for (const line of items) {
    sums.set(line.productId, (sums.get(line.productId) || 0) + line.quantity)
  }
  return Array.from(sums, ([productId, quantity]) =>
    movement(s, {productId, quantity, type, note:type === 'out' ? '销售' : '撤销销售'}))
}

function minuteOfDay(start) {
  assert(typeof start === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(start), '开始时间应为 HH:mm')
  return Number(start.slice(0,2)) * 60 + Number(start.slice(3))
}

function schedule(s, p, sku, c) {
  const timed = sku.billing === 'hour' || sku.kind === 'venue'
  const booked = timed || sku.kind === 'activity' || p.source === 'reserve'
  const day = p.direct ? c.today : (p.date || '')
  let start = p.start || ''
  if (booked || day) {
    assert(day && date(day) >= c.today, '请选择今天或之后的预约日期')
  }
  if (p.direct && timed) {
    // 系统统一使用上海营业日。即时使用从当前分钟开始占用。
    start = new Date(Date.parse(c.now) + 8 * 3600000).toISOString().slice(11,16)
  }
  if (start || timed || p.source === 'reserve' && sku.kind === 'dining') {
    assert(day, '请同时选择预约日期')
    minuteOfDay(start)
  }
  if (!timed) return {date:day, start, minutes:0}

  const minutes = numeric(p.minutes, '使用分钟数', 1440)
  const from = minuteOfDay(start)
  assert(from + minutes <= 1440, '场次不能跨日')
  const conflict = s.orders.some(order => {
    if (order.status === 'cancelled' || order.date !== day || !order.minutes ||
      order.items?.[0].productId !== sku.id) return false
    const startMinute = minuteOfDay(order.start)
    return startMinute < from + minutes && from < startMinute + order.minutes
  })
  assert(!conflict, '该时段已被占用')
  return {date:day, start, minutes}
}

// 价格转分、折扣转万分比，数量按千分位或按分钟计。行价和整单各四舍五入一次。
function discounted(cents, rate, units = 1, scale = 1) {
  const divisor = BigInt(scale) * 10000n
  const value = cents * BigInt(units) * BigInt(Math.round(rate * 10000))
  return Number((value + divisor / 2n) / divisor) / 100
}

function orderTotal(lines, rate) {
  const cents = lines.reduce((sum, l) => sum + BigInt(Math.round(l.amount * 100)), 0n)
  const total = discounted(cents, rate)
  assert(total <= 100000000 && (total > 0 || lines.every(l => l.gift)), '订单金额超出范围')
  return total
}

function bill(s, kind, items, orderDiscount, minutes, c) {
  assert(Array.isArray(items) && items.length >= 1 && items.length <= 100, '请添加 1 至 100 条商品明细')
  if (kind === 'activity' || kind === 'venue') assert(items.length === 1, '每次仅可预订一个项目')
  const canChange = c.role === 'staff' && kind === 'dining'
  assert(canChange || orderDiscount === undefined, '无权修改整单折扣')
  const rate = discount(orderDiscount ?? 1)
  const lines = items.map(line => {
    const sku = product(s, line?.productId, kind)
    assert(!sku.soldOut, sku.name + '已沽清')
    assert(canChange || (line.price === undefined && line.gift === undefined && line.discount === undefined),
      '无权修改商品价格或赠送商品')
    const count = numeric(line.quantity, '商品数量', limit, sku.weighted ? 1000 : 1)
    if (minutes) assert(count === 1, '按时项目或场地数量须为一')
    const unitPrice = price(line.price ?? sku.price)
    const gift = flag(line.gift ?? false)
    const lineRate = discount(line.discount ?? sku.discount)
    const cents = BigInt(Math.round(unitPrice * 100))
    const [units, scale] = sku.billing === 'hour' ? [minutes, 60] : [Math.round(count * 1000), 1000]
    const amount = gift ? 0 : discounted(cents, lineRate, units, scale)
    assert(gift || amount > 0, '非赠品金额不足一分')
    return {productId:sku.id, name:sku.name, price:unitPrice, unit:sku.unit, quantity:count,
      gift, discount:lineRate, amount}
  })
  const total = orderTotal(lines, rate)
  const title = lines[0].name + (lines.length > 1 ? ' 等' + lines.length + '项' : '')
  return {title, items:lines, discount:rate, total}
}

function findTrade(s, id, c) {
  const o = s.orders.find(x => x.id === id && kinds.includes(x.kind))
  assert(o && (c.role === 'staff' || o.customerId === c.customerId), '消费订单不存在')
  return o
}

function roomFor(s, roomId, order) {
  assert(order.status !== 'cancelled' && order.paymentStatus === 'unpaid' && !order.paid && !order.roomOrderId,
    '此订单不可挂房')
  const room = s.orders.find(x => x.id === roomId && x.kind === 'stay')
  assert(room && room.status === 'active' && room.paymentStatus === 'unpaid' && !room.paid,
    '请选未结算的在住房')
  assert(!order.customerId || !room.customerId || order.customerId === room.customerId, '客户归属不一致')
  return room
}

function attach(room, order, c) {
  room.total = money(room.total + order.total)
  order.roomOrderId = room.id
  order.paymentStatus = 'attached'
  if (!order.customerId) order.customerId = room.customerId || null
  if (order.status === 'active') order.status = 'completed'
  c.log('trade.attach', order.id + ' 挂房 ' + room.id + ' ¥' + order.total)
  return order
}

function create(s, p, c) {
  assert(kinds.includes(p.kind), '请选择消费业态')
  const guest = c.role === 'guest'
  const source = p.source || (guest ? 'online' : 'front')
  assert(['front','online','table','reserve','qr'].includes(source), '下单来源不正确')
  const direct = flag(p.direct ?? false)
  if (guest) {
    assert(c.customerId && (!p.customerId || p.customerId === c.customerId), '不可代他人下单')
    assert(!direct && !p.roomOrderId && source !== 'front' && (!p.channel || p.channel === '微官网'),
      '住客不可使用前台下单方式或挂房')
  }
  assert(!direct || services.includes(p.kind), '仅娱乐、场地或套餐可直接使用')
  const channel = guest ? '微官网' : (p.channel || '前台')
  assert(s.channels.includes(channel), '客源渠道无效')
  const customerId = guest ? c.customerId : (p.customerId || null)
  const customer = s.customers.find(x => x.id === customerId)
  assert(!customerId || customer, '客户不存在')
  const table = text(p.table, 30)
  if (source === 'table') assert(p.kind === 'dining' && table, '桌码点餐请填写桌号')
  const sku = product(s, p.items?.[0]?.productId, p.kind)
  const slot = schedule(s, {...p, source, direct}, sku, c)
  const summary = bill(s, p.kind, p.items, p.discount, slot.minutes, c)
  const onsite = !guest && ['front','table','qr'].includes(source) && !services.includes(p.kind)
  const status = direct || (onsite && !summary.total) ? 'completed' : (onsite ? 'active' : 'reserved')
  const fields = {
    ...summary, ...slot, source, table, kind:p.kind, customerId, channel, status,
    paymentStatus:summary.total ? 'unpaid' : 'paid',
    guest:text(p.guest || customer?.name, 50), phone:text(p.phone || customer?.phone, 24),
    note:text(p.note, 300), code:String(randomInt(100000,1000000))
  }
  if (direct) fields.verifiedAt = c.now
  const room = p.roomOrderId && roomFor(s, p.roomOrderId, fields)
  const changes = p.kind === 'shop' ? saleChanges(s, summary.items, 'out') : []
  const order = c.order(fields)
  for (const change of changes) postStock(s, {...change,orderId:order.id}, c)
  c.log('trade.create', order.id + ' ' + order.title + ' ¥' + order.total)
  return room ? attach(room, order, c) : order
}

function edit(s, p, c) {
  const o = findTrade(s, p.orderId, c)
  assert(o.kind === 'dining' && o.paymentStatus === 'unpaid' && ['reserved','active'].includes(o.status),
    '仅可修改未结算且未完成的餐饮订单')
  const note = text(p.note ?? o.note, 300)
  const before = o.total
  if (p.items !== undefined) {
    Object.assign(o, bill(s, o.kind, p.items, p.discount ?? o.discount, 0, c))
  } else if (p.discount !== undefined) {
    // 即使原菜品已沽清，改备注、整单折扣也不重定价。
    const rate = discount(p.discount)
    const total = orderTotal(o.items, rate)
    Object.assign(o, {total, discount:rate})
  }
  if (o.total === 0) {
    o.paymentStatus = 'paid'
    if (o.status === 'active') o.status = 'completed'
  }
  o.note = note
  c.log('trade.edit', o.id + ' ' + o.title + ' ¥' + before + ' → ¥' + o.total)
  return o
}

function verify(s, p, c) {
  const o = findTrade(s, p.orderId, c)
  assert(['reserved','active'].includes(o.status) && !o.verifiedAt, '此订单不可核销')
  assert(typeof p.code === 'string' && p.code === o.code, '核销码不正确')
  assert(!o.date || o.date === c.today, '仅可在预约当日核销')
  o.status = 'completed'
  o.verifiedAt = c.now
  c.log('trade.verify', o.id + ' ' + o.title)
  return o
}

function cancel(s, p, c) {
  const o = findTrade(s, p.orderId, c)
  assert(o.paymentStatus === 'unpaid' && !o.paid && (o.status === 'reserved' ||
    (c.role === 'staff' && o.status === 'active')), '已结算、已完成或已撤销的订单不可取消')
  if (o.kind === 'shop') {
    for (const change of saleChanges(s, o.items, 'in')) postStock(s, {...change,orderId:o.id}, c)
  }
  o.status = 'cancelled'
  o.cancelledAt = c.now
  c.log('trade.cancel', o.id + ' ' + o.title)
  return o
}

const actions = {
  'product.save': saveProduct,
  'stock.move': (s,p,c) => postStock(s, movement(s,p), c),
  'stock.import': importStock,
  'stock.export': s => ({rows:s.products.filter(x => x.kind === 'shop')
    .map(x => ({productId:x.id, name:x.name, quantity:x.stock}))}),
  'trade.create': create,
  'trade.edit': edit,
  'trade.verify': verify,
  'trade.cancel': cancel,
  'trade.attach': (s,p,c) => {
    const order = findTrade(s, p.orderId, c)
    return attach(roomFor(s, p.roomOrderId, order), order, c)
  }
}

module.exports = {
  seed, actions,
  guestActions:['trade.create','trade.cancel'],
  guestView:s => ({products:s.products})
}
