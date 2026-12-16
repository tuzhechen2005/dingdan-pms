const test = require('node:test')
const assert = require('node:assert/strict')
const { actions, guestView } = require('../backend/domains/stay')
const { createState, context } = require('../backend/core')

const day = '2027-04-16' // Friday
const sat = '2027-04-17'
const sun = '2027-04-18'
const mon = '2027-04-19'
const single = { roomIds: ['r101'], checkIn: day, checkOut: sat, guest: '林女士', phone: '13800000001', breakfast: 2 }

function sample() {
  const s = createState(day)
  const actor = (today = day, guest = false) => context(s, {
    role: guest ? 'guest' : 'staff', customerId: guest ? 'c1' : null, now: today + 'T02:30:00.000Z'
  })
  const run = (name, p, today, guest) => actions['room.' + name](s, p, actor(today, guest))
  return { s, actor, run }
}

test('S01 预订按房晚互斥，试算不占房，畸形日期、过长房晚和重复房号被拒绝', () => {
  const { s, run } = sample()
  const price = s.rooms.find(r => r.id === 'r101').price
  const preview = run('quote', { roomIds: ['r101'], checkIn: day, checkOut: sat })
  assert.equal(preview.roomTotal, price)
  assert.equal(s.orders.length, 0)
  for (const invalid of [
    { checkIn: sat }, { checkIn: '2027-04-15' }, { checkOut: '2027-04-31' },
    { checkOut: '2028-01-01' }, { roomIds: ['r101', 'r101'] }, { guest: ' ' },
    { phone: '+------' }, { breakfast: 1.1 }
  ]) assert.throws(() => run('book', { ...single, ...invalid }))
  assert.equal(s.orders.length, 0)
  const old = run('book', single)
  assert.equal(old.total, price)
  run('book', { ...single, checkIn: sat, checkOut: sun })
  assert.throws(() => run('book', { ...single, checkOut: sun }))
  assert.equal(s.orders.length, 2)
})

test('S02 团队和包栋共享库存，住客只能操作本人，投影不泄漏住客信息', () => {
  const { s, actor, run } = sample()
  const block = { ...single, roomIds: undefined, building: '听竹楼' }
  const staff = run('book', { ...single, roomIds: ['r101', 'r102'], group: '同学会' })
  assert.throws(() => run('book', block, day, true))
  const visible = guestView(s, actor(day, true))
  assert.equal(visible.availability.length, 2)
  assert.equal(JSON.stringify(visible).includes(single.phone), false)
  assert.throws(() => run('cancel', { orderId: staff.id }, day, true))
  run('cancel', { orderId: staff.id })
  const booked = run('book', block, day, true)
  assert.deepEqual(booked.roomIds.slice().sort(), ['r101', 'r102', 'r103'])
  assert.equal(booked.customerId, 'c1')
  assert.equal(booked.channel, '微官网')
  assert.throws(() => run('book', single))
  assert.throws(() => run('book', { ...single, roomIds: ['r201'], customerId: 'c2' }, day, true))
  assert.throws(() => run('book', { ...single, roomIds: ['r201'], companyId: 'b1' }, day, true))
  run('cancel', { orderId: booked.id }, day, true)
  assert.equal(guestView(s, actor(day, true)).availability.length, 0)
})

test('S03 维修、保留、脏房、入住、结账和交接', () => {
  const { s, run } = sample()
  const roomId = 'r101'
  const change = status => run('status', { roomId, status })
  for (const status of ['repair', 'hold']) {
    change(status)
    assert.throws(() => run('book', single))
  }
  change('dirty')
  const first = run('book', single)
  const next = run('book', { ...single, checkIn: sat, checkOut: sun })
  const ref = { orderId: first.id }
  assert.throws(() => run('checkIn', { orderId: next.id }))
  assert.throws(() => run('checkIn', ref))
  assert.throws(() => change('repair'))
  change('clean')
  run('checkIn', ref)
  assert.equal(first.status, 'active')
  assert.throws(() => run('cancel', ref))
  assert.throws(() => run('checkOut', ref))
  assert.throws(() => run('checkIn', { orderId: next.id }, sat))
  first.paid = first.total
  first.paymentStatus = 'paid'
  run('checkOut', ref, sat)
  assert.equal(first.status, 'completed')
  assert.equal(s.rooms.find(r => r.id === roomId).status, 'dirty')
  assert.throws(() => run('checkIn', { orderId: next.id }, sat))
  change('clean')
  run('checkIn', { orderId: next.id }, sat)
})

test('S04 星期调价、渠道隔离、历史价格及变更日志', () => {
  const { s, run, actor } = sample()
  const params = { roomIds: ['r101', 'r102'], start: day, end: mon }
  const old = run('book', single)
  const original = old.total
  assert.equal(run('rate', { ...params, price: 222, weekdays: [5, 6] }).count, 4)
  assert.equal(s.rates.length, 4)
  assert.equal(old.total, original)
  assert.throws(() => run('rate', { ...params, price: 0 }))
  assert.throws(() => run('rate', { ...params, price: 198, weekdays: [9] }))
  const modified = { ...single, roomIds: ['r102'], checkOut: mon }
  const base = s.rooms.find(r => r.id === 'r102').price
  assert.equal(run('quote', modified).roomTotal, 222 * 2 + base)
  const channel = { ...params, channel: '微官网' }
  run('channel', { ...channel, open: false })
  assert.equal(s.channelBlocks.length, 6)
  assert.throws(() => run('book', modified, day, true))
  assert.equal(run('quote', modified).roomTotal, 444 + base)
  assert.ok(guestView(s, actor(day, true)).availability.some(a => a.roomId === 'r102'))
  run('channel', { ...channel, open: true })
  assert.equal(s.channelBlocks.length, 0)
  const booked = run('book', modified, day, true)
  assert.equal(booked.originalTotal, 444 + base)
  assert.ok(s.logs.some(l => l.action === 'room.rate'))
  assert.equal(s.logs.filter(l => l.action === 'room.channel').length, 2)
})

test('S05 房务任务一次只能派一人，完工才转净房', () => {
  const { s, run } = sample()
  const cleanerId = run('cleaner', { name: '孙小晨' }).id
  const roomId = 'r101'
  const assignment = { cleanerId, roomId }
  assert.throws(() => run('assign', assignment))
  run('status', { roomId, status: 'dirty' })
  const taskId = run('assign', assignment).id
  assert.throws(() => run('assign', assignment))
  assert.throws(() => run('status', { roomId, status: 'clean' }))
  run('clean', { taskId })
  assert.equal(s.tasks.find(t => t.id === taskId).status, 'done')
  assert.equal(s.rooms.find(r => r.id === roomId).status, 'clean')
  assert.throws(() => run('clean', { taskId }))
})

test('S06 早餐限入住次日至离店日，限每日套餐数，重复超额无记录', () => {
  const { s, run } = sample()
  const orderId = run('book', { ...single, checkOut: sun }).id
  const meal = { orderId, count: 2 }
  assert.throws(() => run('breakfast', meal, sat))
  run('checkIn', { orderId })
  assert.throws(() => run('breakfast', meal))
  run('breakfast', meal, sat)
  assert.throws(() => run('breakfast', { orderId, count: 1 }, sat))
  run('breakfast', meal, sun)
  assert.throws(() => run('breakfast', meal, mon))
  assert.deepEqual(s.breakfasts.map(b => [b.date, b.count]), [[sat, 2], [sun, 2]])
})

test('S07 离店按房间分账，附加消费不分成，余额防止超提', () => {
  const { s, run } = sample()
  const owner = run('owner', { roomIds: ['r101'], name: '田先生', percent: 25 })
  assert.throws(() => run('owner', { roomIds: ['r101'], name: '张女士', percent: 50 }))
  const order = run('book', { ...single, roomIds: ['r101', 'r102'] })
  run('checkIn', { orderId: order.id })
  order.total += 80
  order.paid = order.total
  order.paymentStatus = 'paid'
  run('checkOut', { orderId: order.id }, sat)
  assert.throws(() => run('checkOut', { orderId: order.id }, sat))
  const earnings = s.rooms.find(r => r.id === 'r101').price / 4
  assert.equal(owner.balance, earnings)
  assert.throws(() => run('withdraw', { ownerId: owner.id, amount: earnings + 1 }))
  assert.equal(run('withdraw', { ownerId: owner.id, amount: earnings }).status, 'pending')
  assert.equal(owner.balance, 0)
  assert.throws(() => run('withdraw', { ownerId: owner.id, amount: earnings }))
  assert.equal(s.withdrawals.length, 1)
})

test('S07 预售券按两间房分摊，遇半分尾差时不超出房费', () => {
  const { s, run } = sample()
  const roomIds = ['r101', 'r102']
  const owner = run('owner', { roomIds, name: '孙女士', percent: 100 })
  run('rate', { roomIds, start: day, end: sat, price: 100 })
  s.vouchers[0].amount = 100.01
  const order = run('book', { ...single, roomIds, voucher: 'PRE2026' }, day, true)
  run('checkIn', { orderId: order.id })
  order.paymentStatus = 'paid'
  order.paid = order.total
  run('checkOut', { orderId: order.id }, sat)
  assert.equal(order.roomTotal, 89.99)
  assert.equal(owner.balance, 89.99)
})

test('S08 多业态夜审按营业日统计，批量重试无重复，未来日禁止', () => {
  const { s, run } = sample()
  const first = run('book', single)
  first.total += 32
  s.orders.push({ id: 'd1', kind: 'dining', status: 'completed', createdAt: first.createdAt, total: 88 })
  s.orders.push({ id: 'd2', kind: 'dining', status: 'cancelled', createdAt: first.createdAt, total: 100 })
  s.orders.push({ id: 'd3', kind: 'dining', status: 'completed', createdAt: day + 'T16:00:00Z', total: 32, roomOrderId: first.id })
  s.payments.push({ orderId: 'd1', date: day, amount: 88, kind: 'dining', method: 'cash' })
  s.payments.push({ orderId: first.id, date: sat, amount: first.total, kind: 'stay', method: 'cash' })
  const request = { start: day, end: sun, kinds: ['stay', 'dining'] }
  assert.throws(() => run('audit', request, day))
  const rows = run('audit', request, sun)
  assert.equal(rows.length, 4)
  const dining = rows.find(a => a.kind === 'dining' && a.date === day)
  assert.equal(dining.sales, 88)
  assert.equal(dining.paid, 88)
  assert.equal(dining.orders, 1)
  assert.equal(rows.find(a => a.kind === 'stay' && a.date === day).sales, first.roomTotal)
  assert.equal(rows.find(a => a.kind === 'dining' && a.date === sat).sales, 32)
  assert.equal(rows.find(a => a.kind === 'stay' && a.date === sat).paid, first.total)
  assert.equal(run('audit', request, sun).length, 0)
  assert.equal(s.audits.length, 4)
})

test('S09 会员及企业房价，预售券绑定预订，未付取消释放', () => {
  const { s, run } = sample()
  const price = s.rooms.find(r => r.id === 'r101').price
  const company = run('quote', { ...single, companyId: 'b1' })
  assert.equal(company.roomTotal, Math.round(price * 90) / 100)
  const input = { ...single, voucher: 'PRE2026' }
  const order = run('book', input, day, true)
  const v = s.vouchers.find(x => x.code === input.voucher)
  assert.equal(order.total, Math.round(price * 95) / 100 - 100)
  assert.equal(v.usedOrderId, order.id)
  run('cancel', { orderId: order.id }, day, true)
  assert.ok(!v.usedOrderId)
  const second = run('book', input, day, true)
  assert.equal(v.usedOrderId, second.id)
  second.paymentStatus = 'paid'
  second.paid = second.total
  assert.throws(() => run('cancel', { orderId: second.id }, day, true))
  assert.equal(v.usedOrderId, second.id)
})

test('S10 维护房间档案，避免重名、破坏包栋或重写历史价格', () => {
  const { s, run } = sample()
  const room = run('save', { name: '401', building: '清风院', type: '云景双床', price: '528.5' })
  assert.equal(room.status, 'clean')
  assert.equal(room.price, 528.5)
  assert.throws(() => run('save', { ...room, id: undefined }))
  const order = run('book', { ...single, roomIds: undefined, building: room.building })
  run('save', { id: room.id, price: 618 })
  assert.equal(order.total, 528.5)
  assert.throws(() => run('save', { id: room.id, building: '听竹楼' }))
  assert.throws(() => run('save', { name: '402', building: room.building, type: '云景大床', price: 418 }))
  run('cancel', { orderId: order.id })
  run('save', { id: room.id, name: '402', building: '听竹楼' })
  assert.deepEqual(order.roomNames, ['401'])
  assert.equal(s.rooms.find(r => r.id === room.id).name, '402')
})

test('S11 远期、当日房情与早餐房务统计，离店后历史可追', () => {
  const { daily } = require('../backend/domains/stay')
  const { s, run } = sample()
  const roomId = 'r101'
  const order = run('book', single)
  const dateRoom = day => daily(s, day).rooms.find(r => r.id === roomId)
  assert.deepEqual(daily(s, day).arrivals, [order.id])
  assert.equal(dateRoom(day).occupancy, 'reserved')
  assert.equal(dateRoom(sat).occupancy, 'available')
  run('rate', { roomIds: [roomId], start: sat, end: sun, price: 490 })
  assert.equal(dateRoom(sat).price, 490)
  run('checkIn', { orderId: order.id })
  assert.equal(dateRoom(day).occupancy, 'active')
  assert.deepEqual(daily(s, day).staying, [order.id])
  assert.deepEqual(daily(s, sat).departures, [order.id])
  run('breakfast', { orderId: order.id, count: 1 }, sat)
  assert.deepEqual(daily(s, sat).breakfast, { expected: 2, used: 1, remaining: 1 })
  order.paymentStatus = 'credit'
  run('checkOut', { orderId: order.id }, sat)
  assert.equal(dateRoom(day).occupancy, 'active')
  assert.equal(daily(s, sat).counts.dirty, 1)
  const cleanerId = s.cleaners[0].id
  const task = run('assign', { roomId, cleanerId }, sat)
  assert.equal(daily(s, sat).housekeeping[0].pending, 1)
  run('clean', { taskId: task.id }, sun)
  assert.equal(daily(s, sat).housekeeping[0].pending, 1)
  assert.equal(daily(s, sun).housekeeping[0].completed, 1)
  assert.equal(daily(s, sun).housekeeping[0].pending, 0)
  assert.equal(daily(s, sun).counts.dirty, 0)
})
