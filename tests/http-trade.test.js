'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { createServer } = require('../backend/server')

async function client(t) {
  const server = createServer({file:':memory:'})
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())))
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  async function request(path, role, params, status, headers) {
    const response = await fetch(base + path, {
      method:params ? 'POST' : 'GET',
      headers:{Authorization:'Bearer demo-' + role, 'Content-Type':'application/json', ...headers},
      body:JSON.stringify(params),
      signal:AbortSignal.timeout(5000)
    })
    const body = await response.json()
    assert.equal(response.status, status, role + ' ' + path + ' ' + (body.error || ''))
    assert.equal(body.ok, status === 200)
    if (status !== 200) {
      assert.ok(body.error)
      assert.equal(body.data, undefined)
      assert.equal(body.result, undefined)
    }
    return body
  }
  return {
    get:async (path = 'state', role = 'staff') => (await request(path,role,undefined,200)).data,
    post:(name, params, role = 'staff', status = 200, headers) =>
      request('actions/' + name, role, params, status, headers)
  }
}

const item = (productId, quantity = 1) => ({productId,quantity})
const nextDay = day => new Date(Date.parse(day) + 86400000).toISOString().slice(0,10)

test('HTTP T03/T04 商品导入导出，库存事务，住客重复提交与取消回库', async t => {
  const { get, post } = await client(t)
  const { result:product } = await post('product.save',{kind:'shop',name:'山间荔枝干',price:12.5,unit:'袋'})
  const productId = product.id
  const stock = s => s.products.find(row => row.id === productId).stock
  assert.equal(stock(await get()),0)
  for (const [type,quantity,after] of [['in',10,10],['out',3,7],['count',5,5]]) {
    const { result } = await post('stock.move',{productId,type,quantity})
    assert.equal(result.after,after)
    assert.equal(stock(await get()),after)
  }
  const before = await get()
  const { result:{rows} } = await post('stock.export',{})
  assert.deepEqual(rows.find(x => x.productId === productId),{productId,name:'山间荔枝干',quantity:5})
  await post('stock.import',{rows:[item(productId,4),item('s1',-1)]},'staff',400)
  const unchanged = await get()
  assert.equal(unchanged.revision,before.revision)
  assert.deepEqual(unchanged.stockLogs,before.stockLogs)
  assert.equal(stock(unchanged),5)
  const { result:imported } = await post('stock.import',{rows:[item(productId,4),item('s1',3)]})
  assert.equal(imported.count,2)
  const exported = await post('stock.export',{})
  assert.equal(exported.result.rows.find(row => row.productId === 's1').quantity,3)
  assert.equal(stock(await get()),4)

  const params = {kind:'shop',items:[item(productId,3)]}
  const submit = () => post('trade.create',params,'guest',200,{'Idempotency-Key':'shop-cart-1'})
  const [first, retry] = await Promise.all([submit(),submit()])
  assert.equal(first.result.id,retry.result.id)
  assert.notEqual(first.replayed,retry.replayed)
  const orderId = first.result.id
  assert.equal(first.result.total,37.5)
  assert.equal(first.result.customerId,'c1')
  assert.equal(stock(await get()),1)
  await post('trade.create',params,'new',400)
  await post('trade.cancel',{orderId},'new',400)
  assert.deepEqual(await get('orders?kind=shop','new'),[])
  assert.equal(stock(await get()),1)
  await post('trade.cancel',{orderId},'guest')
  await post('trade.cancel',{orderId},'guest',400)
  const end = await get()
  assert.equal(stock(end),4)
  assert.equal(end.orders.filter(o => o.id === orderId && o.status === 'cancelled').length,1)
  const logs = end.stockLogs.filter(row => row.orderId === orderId)
  assert.equal(logs.length,2)
  assert.equal(logs.find(x => x.type === 'out').after,1)
  assert.equal(logs.find(x => x.type === 'in').after,4)
  assert.equal((await get('state','guest')).stockLogs,undefined)
  const { result:onsite } = await post('trade.create',{kind:'shop',items:[item(productId)]})
  assert.equal(onsite.channel,'前台')
  assert.equal(onsite.status,'active')
  assert.equal(stock(await get()),3)
  await post('order.pay',{orderId:onsite.id,method:'cash'})
  const staffOrders = await get('orders?kind=shop&status=completed')
  assert.deepEqual(staffOrders.map(row => row.paid),[12.5])
  const guestOrders = await get('orders?kind=shop','guest')
  assert.deepEqual(guestOrders.map(row => row.id),[orderId])
})

test('HTTP T01/T02/T08 桌码餐单、改菜、挂入在住房，核对房账收款与日报', async t => {
  const { get, post } = await client(t)
  const { today } = await get()
  const { result:room } = await post('room.book',{
    roomIds:['r101'], checkIn:today, checkOut:nextDay(today), guest:'样例住客', phone:'13800000004'
  },'guest')
  const ticket = {kind:'dining',source:'table',table:'溪 08',items:[item('d1')]}
  await post('trade.create',{...ticket,roomOrderId:room.id},'guest',400)
  await post('trade.create',{...ticket,items:[{...item('d1'),price:0.01}]},'guest',400)
  const { result:meal } = await post('trade.create',ticket,'guest')
  assert.equal(meal.source,'table')
  assert.equal(meal.table,ticket.table)
  assert.equal(meal.channel,'微官网')
  const orderId = meal.id
  const link = {orderId,roomOrderId:room.id}
  await post('trade.attach',link,'staff',400)
  await post('room.checkIn',{orderId:room.id})
  await post('trade.edit',{orderId,items:[
    {...item('d2',1.5),price:20}, {...item('d4'),gift:true}
  ],discount:0.9,note:'清蒸少盐'})
  const [changed] = await get('orders?kind=dining','guest')
  assert.equal(changed.total,27)
  assert.equal(changed.note,'清蒸少盐')
  assert.deepEqual(changed.items.map(row => row.amount),[30,0])
  const { result:child } = await post('trade.attach',link)
  assert.equal(child.paymentStatus,'attached')
  assert.equal(child.roomOrderId,room.id)
  assert.equal((await get('orders?kind=dining','guest'))[0].roomOrderId,room.id)
  await post('trade.attach',link,'staff',400)
  await post('order.pay',{orderId,method:'cash'},'staff',400)
  await post('trade.verify',{orderId,code:meal.code})
  const parent = (await get('orders?kind=stay','guest')).find(o => o.id === room.id)
  assert.equal(parent.total,room.roomTotal + 27)
  const payment = {orderId:room.id,method:'cash'}
  const { result:quote } = await post('order.quote',payment)
  assert.equal(quote.due,parent.total)
  assert.equal((await get()).payments.length,0)
  await post('order.pay',{...payment,expectedDue:quote.due})
  await post('room.checkOut',{orderId:room.id})
  const report = await get('reports')
  assert.equal(report.received,parent.total)
  assert.equal(report.sales,parent.total)
  assert.equal(report.unpaid,0)
  assert.equal(report.byKind.find(row => row.name === 'dining').amount,27)
  assert.equal(report.byKind.find(row => row.name === 'stay').amount,room.roomTotal)
  assert.equal((await get()).payments.length,1)
})

test('HTTP T05/T06/T07 私汤、场地时段互斥，套餐改价与当日凭证核销', async t => {
  const { get, post } = await client(t)
  const { today } = await get()
  for (const [kind,sku,total] of [['activity','a2',180],['venue','v1',570]]) {
    const slot = {kind,items:[item(sku)],date:nextDay(today),start:'14:00',minutes:90}
    const { result:booked } = await post('trade.create',slot,'guest')
    assert.equal(booked.total,total)
    await post('trade.create',{...slot,start:'15:29'},'new',400)
    await post('trade.create',{...slot,start:'15:30'},'new')
    await post('trade.verify',{orderId:booked.id,code:booked.code},'staff',400)
    await post('trade.cancel',{orderId:booked.id})
    await post('trade.create',slot,'new')
    const visible = await get('orders?kind=' + kind,'new')
    assert.deepEqual(visible.map(o => o.start).sort(),['14:00','15:30'])
  }
  const { result:pack } = await post('trade.create',{kind:'package',items:[item('p3')]},'guest')
  await post('product.save',{id:'p3',price:448})
  const [original] = await get('orders?kind=package','guest')
  assert.equal(original.total,398)
  assert.equal(original.id,pack.id)
  const { result:pass } = await post('trade.create',{kind:'activity',items:[item('a4',2)],date:today},'guest')
  assert.equal(pass.total,196)
  const orderId = pass.id
  await post('order.pay',{orderId,method:'wechat'},'guest')
  await post('trade.verify',{orderId,code:'000000'},'staff',400)
  const lookup = async () => (await get('orders?kind=activity','guest')).find(o => o.id === orderId)
  assert.equal((await lookup()).status,'reserved')
  await post('trade.verify',{orderId,code:pass.code})
  await post('trade.verify',{orderId,code:pass.code},'staff',400)
  const used = await lookup()
  assert.equal(used.status,'completed')
  assert.equal(used.paymentStatus,'paid')
  assert.ok(used.verifiedAt)
})

test('HTTP T01–T08 住客请求七个员工专属动作一律 403，订单与库存不变', async t => {
  const { get, post } = await client(t)
  const { result:order } = await post('trade.create',{kind:'dining',items:[item('d1')]},'guest')
  const before = await get()
  const orderId = order.id
  const restricted = {
    'product.save':{id:'d1',price:1},
    'stock.move':{productId:'s1',type:'in',quantity:1},
    'stock.import':{rows:[item('s1',20)]},
    'stock.export':{},
    'trade.edit':{orderId,note:'未获授权'},
    'trade.attach':{orderId,roomOrderId:orderId},
    'trade.verify':{orderId,code:order.code}
  }
  for (const [action,params] of Object.entries(restricted)) {
    await post(action,params,'guest',403)
  }
  const after = await get()
  assert.equal(after.revision,before.revision)
  assert.deepEqual(after.orders,before.orders)
  assert.deepEqual(after.products,before.products)
  assert.deepEqual(after.stockLogs,before.stockLogs)
})

test('HTTP A03/T08 消费挂入未关联会员的房单后，住客保留凭证且看不到该房单号', async t => {
  const {get,post}=await client(t)
  const {today}=await get()
  const {result:room}=await post('room.book',{
    roomIds:['r101'], checkIn:today, checkOut:nextDay(today), guest:'测试前台', phone:'13900000707'
  })
  await post('room.checkIn',{orderId:room.id})
  const {result:meal}=await post('trade.create',{kind:'dining',items:[item('d1')]},'guest')
  await post('trade.attach',{orderId:meal.id,roomOrderId:room.id})
  for(const rows of [(await get('state','guest')).orders,await get('orders','guest')]){
    const child=rows.find(o=>o.id===meal.id)
    assert.equal(child.paymentStatus,'attached')
    assert.equal(child.code,meal.code)
    assert.equal(child.roomOrderId,undefined)
    assert.ok(!JSON.stringify(rows).includes(room.id))
    assert.ok(!JSON.stringify(rows).includes('13900000707'))
  }
  assert.equal((await get()).orders.find(o=>o.id===meal.id).roomOrderId,room.id)
})
