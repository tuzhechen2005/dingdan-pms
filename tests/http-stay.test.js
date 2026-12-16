'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { createServer } = require('../backend/server')
const { demoState } = require('../backend/actions')
const { addDays } = require('../backend/common')

// Each case gets a separate SQLite memory database and an ephemeral loopback port.
async function open(t, seed) {
  const server = createServer({ seed })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
  }))
  const url = 'http://127.0.0.1:' + server.address().port + '/api/'
  async function send(path, role, payload, status) {
    const response = await fetch(url + path, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer demo-' + role, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
    const result = await response.json()
    assert.equal(response.status, status, role + ' ' + path + ' ' + (result.error || ''))
    assert.equal(result.ok, status === 200)
    if (!result.ok) {
      assert.equal(typeof result.error, 'string')
      assert.ok(result.error && !('data' in result) && !('result' in result))
    }
    return result
  }
  const get = async (path = 'state', role = 'staff', status = 200) =>
    (await send(path, role, undefined, status)).data
  const post = async (name, p, role = 'staff', status = 200) =>
    (await send('actions/' + name, role, p, status)).result
  const { today } = await get()
  const tomorrow = addDays(today, 1)
  const booking = {
    roomIds: ['r101'], guest: '测试旅客', phone: '13900009991',
    checkIn: today, checkOut: tomorrow, breakfast: 2
  }
  return { get, post, today, tomorrow, booking }
}

test('HTTP S01/S02/S04/S09/S10 房间档案、报价、渠道关房、员工和会员预订及取消', async t => {
  const { get, post, today, tomorrow, booking } = await open(t)
  const room = await post('room.save', { name: '601', building: '茶山楼', type: '亲子房', price: 590 })
  const roomIds = [room.id]
  const request = { roomIds, start: today, end: tomorrow }
  await post('room.rate', { ...request, price: 520 })
  await post('room.channel', { ...request, channel: '微官网', open: false })
  const input = { ...booking, roomIds }
  assert.equal((await post('room.quote', input)).roomTotal, 520)
  await post('room.book', input, 'guest', 400)
  const closed = await get('state', 'guest')
  assert.deepEqual(closed.availability, [{ roomId: room.id, start: today, end: tomorrow }])
  const staffOrder = await post('room.book', { ...input, channel: '携程' })
  assert.equal(staffOrder.total, 520)
  assert.equal((await get('daily?date=' + today)).rooms.find(r => r.id === room.id).orderId, staffOrder.id)
  await post('room.cancel', { orderId: staffOrder.id })
  await post('room.channel', { ...request, channel: '微官网', open: true })
  const before = await get()
  assert.equal(before.orders[0].status, 'cancelled')
  assert.equal(before.channelBlocks.length, 0)
  const quote = await post('room.quote', input, 'guest')
  assert.equal(quote.originalTotal, 520)
  assert.equal(quote.roomTotal, 494)
  assert.equal((await get()).revision, before.revision)
  const order = await post('room.book', { ...input, voucher: 'PRE2026' }, 'guest')
  assert.equal(order.channel, '微官网')
  assert.equal(order.customerId, 'c1')
  assert.equal(order.total, 394)
  const active = await get()
  assert.equal(active.vouchers.find(v => v.code === 'PRE2026').usedOrderId, order.id)
  const other = await get('state', 'new')
  assert.deepEqual(other.orders, [])
  assert.equal(JSON.stringify(other).includes(input.phone), false)
  assert.deepEqual(await get('orders?kind=stay', 'new'), [])
  await post('room.cancel', { orderId: order.id }, 'new', 400)
  await post('room.book', { ...booking, roomIds: ['r102'], voucher: 'PRE2026' }, 'guest', 400)
  const afterRefusal = await get()
  assert.equal(afterRefusal.revision, active.revision)
  assert.deepEqual(afterRefusal.orders, active.orders)
  await post('room.cancel', { orderId: order.id }, 'guest')
  const final = await get('state', 'guest')
  assert.equal(final.orders.length, 1)
  assert.equal(final.orders[0].status, 'cancelled')
  assert.equal(final.vouchers[0].usedOrderId, null)
  assert.deepEqual(final.availability, [])
})

test('HTTP S03/S05/S07/S11 脏净房、入住收银、离店、派单统计及房东提现', async t => {
  const { get, post, today, tomorrow, booking } = await open(t)
  const roomId = booking.roomIds[0]
  const owner = await post('room.owner', { name: '吴女士', roomIds: [roomId], percent: 25 })
  await post('room.status', { roomId, status: 'hold' })
  await post('room.book', booking, 'staff', 400)
  await post('room.status', { roomId, status: 'clean' })
  const order = await post('room.book', booking)
  const ref = { orderId: order.id }
  await post('room.checkIn', ref)
  assert.deepEqual((await get('daily?date=' + today)).staying, [order.id])
  assert.deepEqual((await get('daily?date=' + tomorrow)).departures, [order.id])
  await post('room.checkOut', ref, 'staff', 400)
  const active = await get()
  assert.equal(active.orders[0].status, 'active')
  assert.equal(active.owners[0].balance, 0)
  await post('order.pay', { ...ref, method: 'cash' })
  await post('room.checkOut', ref)
  const out = await get()
  assert.equal(out.orders[0].status, 'completed')
  assert.equal(out.daily.counts.dirty, 1)
  assert.equal(out.owners[0].balance, 117)
  await post('room.withdraw', { ownerId: owner.id, amount: 118 }, 'staff', 400)
  await post('room.withdraw', { ownerId: owner.id, amount: 100 })
  const cleaner = await post('room.cleaner', { name: '田女士' })
  const assignment = { roomId, cleanerId: cleaner.id }
  const task = await post('room.assign', assignment)
  await post('room.assign', assignment, 'staff', 400)
  await post('room.clean', { taskId: task.id })
  await post('room.clean', { taskId: task.id }, 'staff', 400)
  const final = await get()
  assert.equal(final.owners[0].balance, 17)
  assert.equal(final.withdrawals.length, 1)
  assert.equal(final.withdrawals[0].status, 'pending')
  assert.equal(final.rooms.find(r => r.id === roomId).status, 'clean')
  assert.equal(final.tasks.length, 1)
  assert.equal(final.tasks[0].status, 'done')
  const daily = await get('daily')
  assert.deepEqual(daily, final.daily)
  assert.deepEqual(daily.housekeeping.find(x => x.cleanerId === cleaner.id), {
    cleanerId: cleaner.id, name: cleaner.name, assigned: 1, completed: 1, pending: 0
  })
})

test('HTTP S06/S08 昨日入住今日用餐，重复夜审不改历史，营业额与日报对账', async t => {
  const { get, post, today, tomorrow } = await open(t, demoState)
  const yesterday = addDays(today, -1)
  const initial = await get()
  const overnight = initial.orders.find(o => o.kind === 'stay' && o.status === 'active' && o.checkIn === yesterday)
  assert.ok(overnight)
  assert.deepEqual(initial.daily.breakfast, { expected: 2, used: 0, remaining: 2 })
  const meal = { orderId: overnight.id, count: 2 }
  await post('room.breakfast', meal)
  await post('room.breakfast', meal, 'staff', 400)
  assert.deepEqual((await get('daily')).breakfast, { expected: 2, used: 2, remaining: 0 })
  const query = { start: yesterday, end: today, kinds: ['stay', 'dining'] }
  await post('room.audit', { ...query, end: tomorrow }, 'staff', 400)
  const audited = await post('room.audit', query)
  assert.equal(audited.length, 2)
  assert.deepEqual(await post('room.audit', query), [])
  const report = await get('reports?start=' + yesterday + '&end=' + yesterday)
  const final = await get()
  assert.equal(final.breakfasts.length, 1)
  assert.deepEqual(final.audits, audited)
  assert.equal(audited.find(row => row.kind === 'stay').sales, overnight.roomTotal)
  assert.equal(audited.find(row => row.kind === 'dining').sales, 0)
  assert.equal(audited.reduce((n, row) => n + row.sales, 0), report.sales)
  assert.equal(audited.reduce((n, row) => n + row.paid, 0), report.received)
})

test('HTTP S01–S11 住客不能调用 13 个内部房务动作和房情统计，拒绝写入保持版本', async t => {
  const { get, post, today, booking } = await open(t)
  const before = await get()
  const restricted = ['save', 'checkIn', 'checkOut', 'status', 'rate', 'channel', 'cleaner',
    'assign', 'clean', 'breakfast', 'owner', 'withdraw', 'audit']
  for (const name of restricted) await post('room.' + name, {}, 'guest', 403)
  await get('daily?date=' + today, 'guest', 403)
  await get('daily', 'new', 403)
  await get('daily', 'invalid', 401)
  await get('daily?date=2030-02-30', 'staff', 400)
  await post('room.quote', { ...booking, customerId: 'c2' }, 'guest', 400)
  await post('room.book', { ...booking, companyId: 'b1' }, 'guest', 400)
  const guest = await get('state', 'guest')
  for (const key of ['daily', 'audits', 'owners', 'withdrawals', 'breakfasts', 'tasks', 'channelBlocks']) {
    assert.equal(key in guest, false, key)
  }
  const final = await get()
  assert.equal(final.revision, before.revision)
  assert.deepEqual(final.orders, before.orders)
})
