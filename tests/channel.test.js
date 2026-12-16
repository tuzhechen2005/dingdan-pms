'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { randomBytes } = require('node:crypto')
const { createServer } = require('../backend/server')
const { addDays } = require('../backend/common')

const key = () => randomBytes(32).toString('base64url')
const staff = 'demo-staff'

async function fixture(t, channelKeys = {携程:key(), 飞猪:key()}) {
  const server = createServer({channelKeys})
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())))
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  async function request(token, path, params, expected = 200) {
    const res = await fetch(base + path, {
      method:params ? 'POST' : 'GET',
      headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
      body:params ? JSON.stringify(params) : undefined, signal:AbortSignal.timeout(5000)
    })
    const body = await res.json()
    assert.equal(res.status,expected,path + ' ' + (body.error || ''))
    assert.equal(body.ok,expected === 200)
    if (expected !== 200) {
      assert.ok(body.error)
      assert.equal(body.data,undefined)
    }
    return body
  }
  const state = async () => (await request(staff,'state')).data
  const action = async (name,p) => (await request(staff,'actions/' + name,p)).result
  const external = async (token,path,p,status) => (await request(token,'channel/' + path,p,status)).data
  const { today } = await state()
  const start = addDays(today,1)
  const end = addDays(start,2)
  const sample = {
    externalId:'STAY-01',roomIds:['r101'],checkIn:start,checkOut:end,guest:'样例住客',phone:'13800000008',
    breakfast:2,note:'联系人资料不应出现在渠道响应'
  }
  return {a:channelKeys.携程, b:channelKeys.飞猪, request, state, action, external, today, start, end,
    inventory:'inventory?start=' + start + '&end=' + end, sample}
}

test('A05 渠道默认关闭，配置拒绝弱令牌及渠道间重复令牌', async t => {
  const { external, inventory } = await fixture(t,{})
  await external(key(),inventory,null,404)
  const { makeChannelHandler } = require('../backend/channel')
  const same = key()
  assert.throws(() => makeChannelHandler({keys:{携程:'too-short'}}))
  assert.throws(() => makeChannelHandler({keys:{携程:same,飞猪:same}}))
})

test('A05 内部来源与未登记名称不能冒充外部渠道', async t => {
  const invalid = {前台:key(), 微官网:key(), 不存在的渠道:key()}
  const { external,inventory,sample,state } = await fixture(t,invalid)
  for (const token of Object.values(invalid)) {
    await external(token,inventory,null,401)
    await external(token,'order',sample,401)
  }
  assert.equal((await state()).revision,0)
})

test('A05 员工和渠道凭据隔离，拒绝伪造来源、客户、价格和归属', async t => {
  const { a, external, request, state, sample, inventory } = await fixture(t)
  const before = await state()
  await request(a,'state',null,401)
  await external(staff,inventory,null,401)
  await external(key(),inventory,null,401)
  await external(a,inventory+'&channel=other',null,400)
  for (const extra of [
    {channel:'飞猪'}, {customerId:'c1'}, {companyId:'b1'}, {total:1}, {price:1},
    {paid:1}, {paymentStatus:'paid'}, {voucher:'PRE2026'}
  ]) {
    await external(a,'order',{...sample,...extra},400)
  }
  await external(a,'cancel',{externalId:sample.externalId,channel:'飞猪'},400)
  const after = await state()
  assert.equal(after.revision,before.revision)
  assert.deepEqual(after.channelOrders,[])
  assert.deepEqual(after.orders,[])
})

test('A05 房晚按渠道关房、变价、停用与共享占用筛选，无客人和订单字段', async t => {
  const { a,b,external,state,action,start,end,inventory,sample } = await fixture(t)
  const tomorrow = addDays(start,1)
  await action('room.rate',{roomIds:['r101'],start,end:tomorrow,price:599})
  await action('room.channel',{channel:'携程',roomIds:['r101'],start,end:tomorrow,open:false})
  await action('room.status',{roomId:'r102',status:'hold'})
  await action('room.status',{roomId:'r103',status:'repair'})
  await action('room.book',{...sample,roomIds:['r201'],checkOut:tomorrow})
  const before = await state()
  const x = await external(a,inventory)
  const y = await external(b,inventory)
  assert.deepEqual(Object.keys(x).sort(),['channel','end','nights','start'])
  assert.equal(x.channel,'携程')
  assert.equal(y.channel,'飞猪')
  for (const night of x.nights) {
    assert.deepEqual(Object.keys(night).sort(),['date','price','roomId','type'])
    assert.ok(night.date >= start && night.date < end)
    assert.ok(!['r102','r103'].includes(night.roomId))
  }
  const sold = (rows,id) => rows.filter(n => n.roomId === id).map(n => n.date)
  assert.deepEqual(sold(x.nights,'r101'),[tomorrow])
  assert.deepEqual(sold(x.nights,'r201'),[tomorrow])
  assert.equal(y.nights.find(n => n.roomId === 'r101' && n.date === start).price,599)
  assert.ok(!JSON.stringify(y).includes(sample.phone))
  await external(a,'inventory?start='+start+'&end='+start,null,400)
  await external(a,'inventory?start='+start+'&end='+addDays(start,91),null,400)
  await external(a,'order',sample,400)
  assert.equal((await state()).revision,before.revision)
  const result = await external(b,'order',sample)
  assert.equal(result.roomTotal,599 + before.rooms.find(room => room.id === 'r101').price)
  assert.deepEqual(sold((await external(a,inventory)).nights,'r101'),[])
})

test('A05 并发重试仅订一次，原单改价不变，重复撤销不复活', async t => {
  const { a,b,external,state,action,start,end,sample,inventory } = await fixture(t)
  const { externalId } = sample
  const before = await state()
  const [first,retry] = await Promise.all([
    external(a,'order',sample), external(a,'order',Object.fromEntries(Object.entries(sample).reverse()))
  ])
  const after = await state()
  assert.equal(after.orders.length,1)
  assert.equal(after.revision,before.revision+1)
  assert.equal(after.orders[0].channel,'携程')
  assert.equal(after.orders[0].customerId,null)
  assert.equal(after.orders[0].phone,sample.phone)
  assert.deepEqual([first.replayed,retry.replayed].sort(),[false,true])
  assert.deepEqual(Object.keys(first).sort(),['channel','externalId','replayed','roomTotal','status'])
  assert.equal(first.status,'reserved')
  assert.equal(first.roomTotal,after.orders[0].roomTotal)
  assert.equal(first.externalId,externalId)
  await external(a,'order',{...sample,roomIds:['r102']},409)
  await external(b,'cancel',{externalId},400)
  assert.equal((await state()).revision,after.revision)
  await action('room.rate',{roomIds:['r101'],start,end,price:888})
  assert.equal((await external(a,'order',sample)).roomTotal,first.roomTotal)
  assert.equal((await external(a,'cancel',{externalId})).status,'cancelled')
  const revision = (await state()).revision
  assert.equal((await external(a,'cancel',{externalId})).replayed,true)
  assert.equal((await external(a,'order',sample)).status,'cancelled')
  const last = await state()
  assert.equal(last.revision,revision)
  assert.equal(last.orders.length,1)
  assert.equal(last.orders[0].status,'cancelled')
  const rows = (await external(b,inventory)).nights.filter(n => n.roomId === 'r101')
  assert.deepEqual(rows.map(n => n.price),[888,888])
})

test('A05 不同渠道同号可独立下单和撤销，已入住订单不能撤销', async t => {
  const { a,b,external,state,action,today,sample } = await fixture(t)
  const { externalId } = sample
  const one = await external(a,'order',sample)
  await external(b,'order',sample,400)
  const two = await external(b,'order',{...sample,roomIds:['r102'],checkIn:today})
  assert.equal(one.channel,'携程')
  assert.equal(two.channel,'飞猪')
  const { channelOrders } = await state()
  assert.equal(channelOrders.length,2)
  const orderId = channelOrders.find(o => o.channel === '飞猪').orderId
  await action('room.checkIn',{orderId})
  await external(a,'cancel',{externalId})
  await external(b,'cancel',{externalId},400)
  const { orders } = await state()
  assert.equal(orders.find(o => o.channel === '携程').status,'cancelled')
  assert.equal(orders.find(o => o.id === orderId).status,'active')
})
