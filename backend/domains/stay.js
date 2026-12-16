'use strict'

const { money, assert, date, addDays, localDay } = require('../common')
const { roomRate, redeemVoucher, releaseVoucher } = require('./crm')

const KINDS = ['stay', 'dining', 'shop', 'activity', 'venue', 'package']
const BLOCKED = ['repair', 'hold']

function seed() {
  const rooms = [
    ['101', '听竹楼', '庭院大床房', 468],
    ['102', '听竹楼', '庭院大床房', 468],
    ['103', '听竹楼', '庭院双床房', 498],
    ['201', '望湖楼', '湖景大床房', 668],
    ['202', '望湖楼', '湖景大床房', 668],
    ['203', '望湖楼', '湖景双床房', 698],
    ['301', '松风院', '山景家庭套房', 888],
    ['302', '松风院', '山景家庭套房', 888]
  ].map(([name, building, type, price]) => ({
    id: 'r' + name, name, type, building, price, status: 'clean'
  }))
  return {
    rooms, rates: [], channelBlocks: [], cleaners: [{ id: 'cl1', name: '陈姐' }],
    tasks: [], breakfasts: [], owners: [], withdrawals: [], audits: []
  }
}

function isOpenStay(o) {
  return o.kind === 'stay' && ['reserved', 'active'].includes(o.status)
}

// Occupancy is intentionally projected without names, order IDs, rates or guest counts.
function guestView(s, c) {
  const availability = []
  for (const o of s.orders) {
    if (!isOpenStay(o) || o.checkOut <= c.today) continue
    for (const roomId of o.roomIds) availability.push({ roomId, start: o.checkIn, end: o.checkOut })
  }
  for (const b of s.channelBlocks) {
    if (b.channel === '微官网' && b.date >= c.today) {
      availability.push({ roomId: b.roomId, start: b.date, end: addDays(b.date, 1) })
    }
  }
  return { rooms: s.rooms, rates: s.rates.filter(r => r.date >= c.today), availability }
}

function text(value, label, limit = 40, required = true) {
  if (value == null && !required) return ''
  assert(typeof value === 'string' && (!required || value.trim()) && value.trim().length <= limit,
    label + '填写有误，最多 ' + limit + ' 字')
  return value.trim()
}

function amount(n, label) {
  if (typeof n === 'string' && /^\d+(\.\d{1,2})?$/.test(n)) n = Number(n)
  assert(Number.isFinite(n) && n > 0 && n <= 1000000 && money(n) === n, label + '应为有效正金额，最多两位小数')
  return n
}

function portions(n, min = 0) {
  if (typeof n === 'string' && /^\d+$/.test(n)) n = Number(n)
  assert(Number.isInteger(n) && n >= min && n <= 100, '早餐份数应为 ' + min + ' 至 100 的整数')
  return n
}

function find(list, id, label) {
  const item = list.find(x => x.id === id)
  assert(item, label + '不存在')
  return item
}

function pickRooms(s, ids) {
  assert(Array.isArray(ids) && ids.length && ids.length <= s.rooms.length &&
    new Set(ids).size === ids.length, '请选择房间且房号不能重复')
  return ids.map(id => find(s.rooms, id, '房间'))
}

// A half-open interval permits a reservation to start on another guest's departure date.
function days(start, end, max = 366) {
  assert(date(start) < date(end), '结束日期应晚于开始日期')
  const result = []
  for (let d = start; d < end; d = addDays(d, 1)) {
    assert(result.length < max, '所选日期跨度不能超过 ' + max + ' 天')
    result.push(d)
  }
  return result
}

function quote(s, p, c) {
  const { checkIn, checkOut } = p
  const nights = days(checkIn, checkOut, 90)
  assert(checkIn >= c.today, '不能预订过去日期')
  const building = text(p.building, '楼栋', 40, false)
  assert(!building || p.roomIds == null || (Array.isArray(p.roomIds) && !p.roomIds.length),
    '请在包栋和按房间预订中选择一种方式')
  const selected = building ? s.rooms.filter(r => r.building === building) : pickRooms(s, p.roomIds)
  assert(selected.length, '找不到指定楼栋')
  const roomIds = selected.map(r => r.id)
  const roomNames = selected.map(r => r.name)
  const guest = c.role === 'guest'
  const customerId = guest ? c.customerId : p.customerId || null
  const companyId = p.companyId || null
  const channel = guest ? '微官网' : p.channel || '前台'
  if (guest) {
    assert(customerId && (!p.customerId || p.customerId === customerId), '仅可使用本人的会员档案')
    assert(!companyId, '企业协议房价限前台使用')
  }
  if (customerId) find(s.customers, customerId, '客户')
  if (companyId) find(s.companies, companyId, '企业')
  assert(s.channels.includes(channel), '客源渠道不存在')

  const conflicting = s.orders.find(o => isOpenStay(o) &&
    o.checkIn < checkOut && checkIn < o.checkOut && o.roomIds.some(id => roomIds.includes(id)))
  assert(!conflicting, '所选日期内已有预订或住客，请更换房间或日期')
  assert(!s.channelBlocks.some(b => b.channel === channel && roomIds.includes(b.roomId) &&
    checkIn <= b.date && b.date < checkOut), '所选房间在该渠道已关房')
  const rates = new Map(s.rates.map(r => [r.roomId + '/' + r.date, r.price]))
  const lines = selected.map(room => {
    assert(!BLOCKED.includes(room.status), room.name + ' 房当前保留或维修中')
    let originalTotal = 0
    let total = 0
    for (const night of nights) {
      const price = rates.get(room.id + '/' + night) || room.price
      originalTotal = money(originalTotal + price)
      total = money(total + roomRate(s, { customerId, companyId, price }))
    }
    return { roomId: room.id, name: room.name, type: room.type, building: room.building, originalTotal, total }
  })
  const originalTotal = money(lines.reduce((sum, line) => sum + line.originalTotal, 0))
  const roomTotal = money(lines.reduce((sum, line) => sum + line.total, 0))
  return {
    roomIds, roomNames, checkIn, checkOut, nights: nights.length, building, channel,
    customerId, companyId, originalTotal, roomTotal, lines
  }
}

function book(s, p, c) {
  const q = quote(s, p, c)
  const guest = text(p.guest, '联系人')
  const phone = text(p.phone, '联系电话', 20)
  assert(/^\+?[\d -]+$/.test(phone) && phone.replace(/\D/g, '').length >= 6, '请填写有效联系电话')
  const breakfast = portions(p.breakfast ?? 0)
  const group = text(p.group, '团队名称', 60, false)
  const note = text(p.note, '备注', 500, false)
  const code = text(p.voucher, '预售券码', 100, false)
  const title = (q.building ? q.building + '包栋' : q.roomNames.join('、') + ' 房') + ' · ' + q.nights + ' 晚'
  const order = c.order({
    ...q, kind: 'stay', title, total: q.roomTotal, guest, phone, breakfast, group, note, voucherDiscount: 0
  })
  if (code) {
    const discount = redeemVoucher(s, { customerId: q.customerId, code, orderId: order.id, amount: q.roomTotal }, c)
    order.voucherDiscount = discount
    order.roomTotal = order.total = money(q.roomTotal - discount)
  }
  if (order.total === 0) order.paymentStatus = 'paid'
  c.log('room.book', title + ' ' + q.checkIn + ' 至 ' + q.checkOut + ' · ' + q.channel)
  return order
}

function stay(s, p, status) {
  const o = find(s.orders, p.orderId, '住宿订单')
  assert(o.kind === 'stay' && o.status === status, '当前订单状态不允许该操作')
  return o
}

function cancel(s, p, c) {
  const o = stay(s, p, 'reserved')
  assert(c.role === 'staff' || (c.customerId && c.customerId === o.customerId), '只能取消本人的预订')
  assert(o.paymentStatus === 'unpaid' && o.paid === 0, '已结算订单不能直接取消')
  releaseVoucher(s, o.id, c)
  o.status = 'cancelled'
  o.cancelledAt = c.now
  c.log('room.cancel', o.title + ' 取消预订')
  return o
}

function occupied(s, roomId) {
  return s.orders.some(o => o.kind === 'stay' && o.status === 'active' && o.roomIds.includes(roomId))
}

function checkIn(s, p, c) {
  const o = stay(s, p, 'reserved')
  assert(o.checkIn <= c.today && c.today < o.checkOut, '今天不在预订入住时段内')
  for (const room of pickRooms(s, o.roomIds)) {
    assert(room.status === 'clean', room.name + ' 房未就绪，请先处理房态')
    assert(!occupied(s, room.id), room.name + ' 房尚未退房')
  }
  o.status = 'active'
  o.checkedInAt = c.now
  o.arrivedOn = c.today
  c.log('room.checkIn', o.title + ' 办理入住')
  return o
}

function checkOut(s, p, c) {
  const o = stay(s, p, 'active')
  assert(['paid', 'credit'].includes(o.paymentStatus), '请先结清房费及挂房消费或办理企业签单')
  const beforeVoucher = money(o.roomTotal + o.voucherDiscount)
  let cumulative = 0
  let allocated = 0
  for (const line of o.lines) {
    find(s.rooms, line.roomId, '房间').status = 'dirty'
    if (!beforeVoucher) continue
    // Round the cumulative allocation so two half-cents cannot overpay the owners.
    cumulative = money(cumulative + line.total)
    const target = money(cumulative / beforeVoucher * o.roomTotal)
    const net = money(target - allocated)
    allocated = target
    const owner = s.owners.find(x => x.roomIds.includes(line.roomId))
    if (!owner) continue
    const share = money(net * owner.percent / 100)
    owner.balance = money(owner.balance + share)
    c.log('room.share', line.name + ' 房 · ' + owner.name + ' 分成 ¥' + share + ' · ' + o.id)
  }
  o.status = 'completed'
  o.checkedOutAt = c.now
  c.log('room.checkOut', o.title + ' 办理离店，转为脏房')
  return o
}

function saveRoom(s, p, c) {
  const room = p.id ? find(s.rooms, p.id, '房间') : null
  const fields = {
    name: text(p.name ?? room?.name, '房号', 20),
    building: text(p.building ?? room?.building, '楼栋'),
    type: text(p.type ?? room?.type, '房型'),
    price: amount(p.price ?? room?.price, '房价')
  }
  assert(!s.rooms.some(r => r.id !== p.id && r.name === fields.name), '该房号已存在')
  const open = s.orders.filter(isOpenStay)
  if (room && ['name', 'building', 'type'].some(key => room[key] !== fields[key])) {
    assert(!open.some(o => o.roomIds.includes(room.id)), '已订或在住房间仅可调整基础价')
  }
  if (room?.building !== fields.building) {
    assert(!open.some(o => o.building === fields.building), '楼栋已被包栋预订，不能添加房间')
  }
  const saved = room || { id: c.id('room'), status: 'clean', createdOn:c.today }
  if (room && room.price !== fields.price) {
    c.log('room.rate', room.name + ' 房基础价 ¥' + room.price + ' 调整为 ¥' + fields.price)
  }
  Object.assign(saved, fields)
  if (!room) s.rooms.push(saved)
  c.log('room.save', (room ? '更新' : '新增') + fields.building + ' ' + fields.name + ' 房 · ' + fields.type)
  return saved
}

function status(s, p, c) {
  const room = find(s.rooms, p.roomId, '房间')
  assert(['clean', 'dirty', ...BLOCKED].includes(p.status), '请选择有效房态')
  assert(!occupied(s, room.id), '在住房不能手动更改状态')
  assert(!s.tasks.some(t => t.roomId === room.id && t.status === 'pending'), '请先完成保洁任务')
  if (BLOCKED.includes(p.status)) {
    assert(!s.orders.some(o => isOpenStay(o) && o.roomIds.includes(room.id) && o.checkOut > c.today),
      '已有预订，请先处理预订再停用房间')
  }
  room.status = p.status
  const names = { clean: '净房', dirty: '脏房', repair: '维修', hold: '保留' }
  c.log('room.status', room.name + ' 房设置为' + names[p.status])
  return room
}

// Replacing a bounded set of dates makes repeating a rate or channel change idempotent.
function calendarChange(s, p, c, isRate) {
  const selected = pickRooms(s, p.roomIds)
  const span = days(p.start, p.end)
  assert(p.start >= c.today, '不能修改过去日期')
  let dates = span
  let price
  if (isRate) {
    price = amount(p.price, '房价')
    if (p.weekdays != null) {
      assert(Array.isArray(p.weekdays) && p.weekdays.length && p.weekdays.every(d => Number.isInteger(d) && d >= 0 && d <= 6),
        '请选择有效星期')
      dates = span.filter(day => p.weekdays.includes(new Date(day + 'T00:00:00Z').getUTCDay()))
      assert(dates.length, '所选日期内没有匹配的星期')
    }
  } else {
    assert(s.channels.includes(p.channel), '渠道不存在')
    assert(typeof p.open === 'boolean', '请选择开放或关闭')
  }
  const field = isRate ? 'rates' : 'channelBlocks'
  const chosen = new Set(dates)
  const records = s[field].filter(r => !p.roomIds.includes(r.roomId) ||
    !chosen.has(r.date) || (!isRate && r.channel !== p.channel))
  for (const roomId of p.roomIds) {
    for (const date of dates) {
      if (isRate) records.push({ roomId, date, price })
      else if (!p.open) records.push({ roomId, date, channel: p.channel })
    }
  }
  s[field] = records
  const summary = isRate ? '调整为 ¥' + price + (p.weekdays ? ' 周期 ' + p.weekdays.join(',') : '')
    : p.channel + (p.open ? ' 开房' : ' 关房')
  c.log(isRate ? 'room.rate' : 'room.channel',
    selected.map(r => r.name).join('、') + ' · ' + p.start + ' 至 ' + p.end + ' 前 · ' + summary)
  return { count: dates.length * selected.length }
}

function cleaner(s, p, c) {
  const name = text(p.name, '保洁员姓名')
  assert(!s.cleaners.some(person => person.name === name), '保洁员已存在')
  const person = { id: c.id('cleaner'), name }
  s.cleaners.push(person)
  c.log('room.cleaner', '新增保洁员 ' + name)
  return person
}

function assign(s, p, c) {
  const room = find(s.rooms, p.roomId, '房间')
  const person = find(s.cleaners, p.cleanerId, '保洁员')
  assert(room.status === 'dirty' && !occupied(s, room.id), '只能给空闲脏房派单')
  assert(!s.tasks.some(t => t.roomId === room.id && t.status === 'pending'), '该房已经派单')
  const task = {
    id: c.id('task'), roomId: room.id, cleanerId: person.id,
    status: 'pending', createdAt: c.now, completedAt: null
  }
  s.tasks.push(task)
  c.log('room.assign', room.name + ' 房派给 ' + person.name)
  return task
}

function clean(s, p, c) {
  const task = find(s.tasks, p.taskId, '保洁任务')
  assert(task.status === 'pending', '任务已完成')
  const room = find(s.rooms, task.roomId, '房间')
  assert(room.status === 'dirty' && !occupied(s, room.id), '请核实房间状态')
  room.status = 'clean'
  task.status = 'done'
  task.completedAt = c.now
  c.log('room.clean', room.name + ' 房保洁完成')
  return task
}

function breakfast(s, p, c) {
  const o = stay(s, p, 'active')
  assert(o.arrivedOn < c.today && c.today <= o.checkOut, '不在早餐使用日期内')
  const count = portions(p.count, 1)
  const used = s.breakfasts.reduce((n, row) => n + (row.orderId === o.id && row.date === c.today ? row.count : 0), 0)
  assert(used + count <= o.breakfast, '超过订单今日剩余份数')
  const row = { orderId: o.id, date: c.today, count, createdAt: c.now }
  s.breakfasts.push(row)
  c.log('room.breakfast', o.title + ' 核销早餐 ' + count + ' 份')
  return row
}

function owner(s, p, c) {
  const name = text(p.name, '房东姓名')
  const rooms = pickRooms(s, p.roomIds)
  assert(!s.owners.some(x => x.roomIds.some(id => p.roomIds.includes(id))), '所选房间已有房东')
  const percent = amount(p.percent, '分成比例')
  assert(percent <= 100, '分成比例应大于 0 且不超过 100')
  const item = { id: c.id('owner'), name, roomIds: rooms.map(r => r.id), percent, balance: 0 }
  s.owners.push(item)
  c.log('room.owner', name + ' 绑定 ' + rooms.map(r => r.name).join('、') + ' 房')
  return item
}

function withdraw(s, p, c) {
  const person = find(s.owners, p.ownerId, '房东')
  const value = amount(p.amount, '提现金额')
  assert(person.balance >= value, '房东可提现余额不足')
  const record = { id: c.id('withdrawal'), ownerId: person.id, amount: value, status: 'pending', createdAt: c.now }
  person.balance = money(person.balance - value)
  s.withdrawals.push(record)
  c.log('room.withdraw', person.name + ' 申请提现 ¥' + value)
  return record
}

function audit(s, p, c) {
  const span = days(p.start, p.end, 90)
  assert(p.end <= c.today, '只能夜审已经结束的营业日')
  const kinds = p.kinds == null ? KINDS : p.kinds
  assert(Array.isArray(kinds) && kinds.length && kinds.every(k => KINDS.includes(k)), '请选择有效业态')
  const pending = new Map()
  const existing = new Set(s.audits.map(row => row.date + row.kind))
  for (const date of span) {
    for (const kind of new Set(kinds)) {
      if (existing.has(date + kind)) continue
      pending.set(date + kind, { date, kind, orders: 0, sales: 0, paid: 0, createdAt: c.now })
    }
  }
  // Sales belong to the business providing each item, cash to the collecting order.
  for (const o of s.orders) {
    if (o.status === 'cancelled') continue
    const row = pending.get(localDay(o.createdAt) + o.kind)
    if (!row) continue
    row.orders++
    row.sales = money(row.sales + (o.kind === 'stay' ? o.roomTotal : o.total))
  }
  for (const payment of s.payments) {
    const row = pending.get(payment.date + payment.kind)
    if (row) row.paid = money(row.paid + payment.amount)
  }
  const created = [...pending.values()]
  s.audits.push(...created)
  if (created.length) c.log('room.audit', p.start + ' 至 ' + p.end + ' 前，新增夜审 ' + created.length + ' 项')
  return created
}

function daily(s, day) {
  date(day)
  const arrivals = [], departures = [], staying = []
  const inventory = new Map()
  let expected = 0
  for (const o of s.orders) {
    if (o.kind !== 'stay' || o.status === 'cancelled') continue
    const start = o.arrivedOn || o.checkIn
    const end = o.checkedOutAt ? localDay(o.checkedOutAt) : o.checkOut
    if (o.status === 'reserved' && day === start) arrivals.push(o.id)
    if (isOpenStay(o) && day === end) departures.push(o.id)
    if (start < day && day <= end && day <= o.checkOut) expected += o.breakfast
    if (start <= day && day < end) {
      if (o.status !== 'reserved') staying.push(o.id)
      for (const id of o.roomIds) inventory.set(id, o)
    }
  }
  const rates = new Map(s.rates.filter(r => r.date === day).map(r => [r.roomId, r.price]))
  const counts = { available: 0, reserved: 0, active: 0, repair: 0, hold: 0, dirty: 0 }
  const rooms = s.rooms.filter(room => !room.createdOn || room.createdOn <= day).map(room => {
    const o = inventory.get(room.id)
    const empty = BLOCKED.includes(room.status) ? room.status : 'available'
    const occupancy = o ? (o.status === 'reserved' ? 'reserved' : 'active') : empty
    counts[occupancy]++
    if (room.status === 'dirty') counts.dirty++
    return { ...room, price: rates.get(room.id) ?? room.price, occupancy, orderId: o?.id || null }
  })
  const used = s.breakfasts.reduce((n, b) => n + (b.date === day ? b.count : 0), 0)
  const breakfast = { expected, used, remaining: Math.max(0, expected - used) }
  const housekeeping = s.cleaners.map(({ id, name }) => {
    const stats = { cleanerId: id, name, assigned: 0, completed: 0, pending: 0 }
    for (const task of s.tasks) {
      if (task.cleanerId !== id) continue
      const assigned = localDay(task.createdAt)
      const completed = task.completedAt && localDay(task.completedAt)
      if (assigned === day) stats.assigned++
      if (completed === day) stats.completed++
      if (assigned <= day && (!completed || completed > day)) stats.pending++
    }
    return stats
  })
  return { date: day, rooms, counts, arrivals, departures, staying, breakfast, housekeeping }
}

const actions = {
  'room.save': saveRoom,
  'room.quote': quote,
  'room.book': book,
  'room.cancel': cancel,
  'room.checkIn': checkIn,
  'room.checkOut': checkOut,
  'room.status': status,
  'room.rate': (s, p, c) => calendarChange(s, p, c, true),
  'room.channel': (s, p, c) => calendarChange(s, p, c, false),
  'room.cleaner': cleaner,
  'room.assign': assign,
  'room.clean': clean,
  'room.breakfast': breakfast,
  'room.owner': owner,
  'room.withdraw': withdraw,
  'room.audit': audit
}

module.exports = { seed, actions, guestActions: ['room.quote', 'room.book', 'room.cancel'], guestView, daily }
