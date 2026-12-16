'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const trade = require('../backend/domains/trade')
const { context, createState } = require('../backend/core')
const { actions: stays } = require('../backend/domains/stay')
const { checkout } = require('../backend/billing')
const { reports } = require('../backend/reports')

const today = '2026-10-15'
const tomorrow = '2026-10-16'

function fixture() {
  const s = {
    ...trade.seed(today), orders:[], logs:[], channels:['前台','微官网'],
    customers:[{id:'c1',name:'样例一'}, {id:'c2',name:'样例二'}]
  }
  const make = role => context(s, {
    role, customerId: role === 'guest' ? 'c1' : null, now: today + 'T02:00:00.000Z'
  })
  const staff = make('staff')
  const guest = make('guest')
  const run = (name, args, as = staff) => trade.actions[name](s, args, as)
  const create = (kind, items, extra, as) => run('trade.create', {kind, items, ...extra}, as)
  const product = id => s.products.find(p => p.id === id)
  return { s, run, create, product, staff, guest }
}

const item = (productId, quantity = 1, extras) => ({productId, quantity, ...extras})

test('T01 四种点餐来源，可区分桌码与预订，并限制住客可写字段', () => {
  const { create, guest, s, product } = fixture()
  const table = create('dining', [item('d1')], {source:'table', table:'T06', note:'不要香菜'}, guest)
  assert.equal(table.customerId, 'c1')
  assert.equal(table.channel, '微官网')
  assert.equal(table.source, 'table')
  assert.equal(table.table, 'T06')
  assert.equal(table.note, '不要香菜')
  assert.equal(table.total, product('d1').price)
  assert.equal(create('dining', [item('d1')]).source, 'front')
  assert.equal(create('dining', [item('d1')], {source:'qr'}, guest).source, 'qr')
  const reserve = create('dining', [item('d1')], {source:'reserve', date:tomorrow, start:'18:30'}, guest)
  assert.equal(reserve.date, tomorrow)
  assert.equal(reserve.status, 'reserved')
  assert.throws(() => create('dining', [item('d1')], {source:'table'}, guest), /桌/)
  for (const attempt of [{customerId:'c2'}, {discount:0.1}, {direct:true}, {roomOrderId:'other'}, {channel:'前台'}]) {
    assert.throws(() => create('dining', [item('d1')], attempt, guest))
  }
  for (const extras of [{gift:true}, {price:1}, {discount:0.1}]) {
    assert.throws(() => create('dining', [item('d1',1,extras)], {}, guest))
  }
  assert.equal(s.orders.length, 4)
  assert.deepEqual(Object.keys(trade.guestView(s, guest)), ['products'])
  assert.deepEqual(trade.guestActions.slice().sort(), ['trade.cancel','trade.create'])
})

test('T02 时价称重、赠品、整单优惠、退换菜、商品折扣和沽清', () => {
  const { create, run, s, product } = fixture()
  const free = item('d1', 1, {gift:true})
  const half = item('d1', 1, {price:20, discount:0.5})
  const weighed = item('d2', 1.25, {price:16})
  const order = create('dining', [free,half,weighed], {discount:0.9})
  // (0 + 10 + 20) * .9
  assert.equal(order.total, 27)
  assert.deepEqual(order.items.map(x => x.amount), [0,10,20])
  const orderId = order.id
  run('trade.edit',{orderId,items:[half,weighed],note:'退赠品'})
  run('trade.edit',{orderId,items:[item('d2',2,{price:10})]})
  assert.equal(order.total, 18)
  assert.equal(order.note, '退赠品')
  assert.ok(s.logs.some(log => log.action === 'trade.edit'))
  run('product.save',{id:'d1', discount:0.8, price:10})
  assert.equal(create('dining', [item('d1')]).total, 8)
  run('product.save',{id:'d1', soldOut:true})
  assert.equal(product('d1').soldOut, true)
  assert.throws(() => create('dining',[item('d1')]), /沽清|售罄|停售/)
  assert.throws(() => create('dining',[item('d2',0.0001)]))
  assert.throws(() => create('dining',[weighed], {discount:0}))
  assert.throws(() => create('dining',[weighed], {discount:1.01}))
  order.paymentStatus = 'paid'
  assert.throws(() => run('trade.edit',{orderId,items:[weighed]}))
  assert.equal(order.total,18)
})

test('T03 商超拆行不能超卖，订单取消仅一次回库，权限隔离', () => {
  const { create, run, guest, product, s } = fixture()
  const qty = product('s1').stock
  assert.throws(() => create('shop',[item('s1',qty),item('s1')]), /库存/)
  assert.equal(product('s1').stock, qty)
  assert.equal(s.stockLogs.length, 0)
  assert.throws(() => create('shop',[item('s1',0.5)]))
  const order = create('shop',[item('s1',2), item('s1')], {}, guest)
  assert.equal(product('s1').stock, qty-3)
  assert.equal(order.status,'reserved')
  run('trade.cancel',{orderId:order.id},guest)
  assert.equal(product('s1').stock, qty)
  assert.equal(order.status,'cancelled')
  assert.throws(() => run('trade.cancel',{orderId:order.id},guest))
  assert.equal(product('s1').stock, qty)
  assert.ok(s.stockLogs.some(x => x.orderId === order.id && x.before === qty-3 && x.after === qty))
  const other = create('shop',[item('s1')], {customerId:'c2'})
  assert.throws(() => run('trade.cancel',{orderId:other.id},guest))
  assert.equal(product('s1').stock, qty-1)
})

test('T02 行价与整单在半分处向上取整，编辑与初始金额一致', () => {
  const { create, run } = fixture()
  const weighted = create('dining',[item('d2',0.5,{price:20.15})])
  assert.equal(weighted.total,10.08)
  const dish = create('dining',[item('d1',1,{price:20.15})],{discount:0.5})
  assert.equal(dish.total,10.08)
  run('trade.edit',{orderId:dish.id,discount:1})
  assert.equal(dish.total,20.15)
  run('trade.edit',{orderId:dish.id,discount:0.5})
  assert.equal(dish.total,10.08)
})

test('T04 入出库和盘点，批量导入导出，非法批次不改变库存', () => {
  const { run, product, s } = fixture()
  const p = run('product.save',{kind:'shop',name:'试验商品',price:12,unit:'件'})
  assert.equal(p.stock,0)
  const move = (type,quantity) => run('stock.move',{productId:p.id,type,quantity})
  assert.equal(move('in',4).after,4)
  assert.equal(move('out',2).after,2)
  assert.throws(() => move('out',3),/库存/)
  assert.equal(move('count',0).after,0)
  const { rows } = run('stock.export',{})
  assert.equal(rows.find(row => row.productId===p.id).quantity,0)
  const updated = rows.map(row => ({...row, quantity:5}))
  const before = JSON.stringify(s.stockLogs)
  for (const bad of [{productId:'missing',quantity:7},updated[0],{productId:'d1',quantity:1}]) {
    assert.throws(() => run('stock.import',{rows:updated.concat(bad)}))
    assert.equal(product(p.id).stock,0)
    assert.equal(JSON.stringify(s.stockLogs), before)
  }
  assert.equal(run('stock.import',{rows:updated}).count, rows.length)
  assert.deepEqual(run('stock.export',{}).rows, updated)
  assert.throws(() => move('in',-1))
  assert.throws(() => move('count',null))
  assert.equal(product(p.id).stock,5)
})

test('T05 娱乐按次、按时折算，预约核验、重复/提前核验，现场直接使用', () => {
  const { create, run, product, guest } = fixture()
  const order = create('activity',[item('a1',3)],{date:today},guest)
  assert.equal(order.total,3*product('a1').price)
  assert.ok(order.code)
  const verify = (o,code = o.code) => run('trade.verify',{orderId:o.id,code})
  assert.throws(() => verify(order,'错误码'))
  assert.equal(order.status,'reserved')
  assert.equal(verify(order).status,'completed')
  assert.throws(() => verify(order))
  assert.throws(() => run('trade.cancel',{orderId:order.id}))
  const timed = create('activity',[item('a2')],{date:tomorrow,start:'13:00',minutes:90})
  assert.equal(timed.total,1.5*product('a2').price)
  assert.throws(() => verify(timed))
  assert.equal(timed.status,'reserved')
  const direct = create('activity',[item('a2')],{minutes:60,direct:true})
  assert.equal(direct.total,product('a2').price)
  assert.equal(direct.status,'completed')
  assert.equal(direct.start,'10:00')
  assert.equal(direct.date,today)
})

test('T06 场地首尾相接、冲突和取消释放，校验真实日期和时刻', () => {
  const { create, run } = fixture()
  const book = (start,minutes,date=tomorrow) => create('venue',[item('v1')],{date,start,minutes})
  const original = book('13:00',90)
  book('14:30',30)
  for (const [start,minutes] of [['12:45',30],['12:00',180],['14:25',5],['13:00',90]]) {
    assert.throws(() => book(start,minutes), /冲突|占用|已预订/)
  }
  for (const [start,minutes] of [['23:30',60],['24:00',1],['25:46',4],['12:60',2],['10:00',0],['10:00',1.5]]) {
    assert.throws(() => book(start,minutes))
  }
  assert.throws(() => book('11:00',60,'2027-02-29'))
  assert.throws(() => book('11:00',60,'2025-02-01'))
  run('trade.cancel',{orderId:original.id})
  assert.notEqual(book('13:00',90).id,original.id)
})

test('T07 套餐下单后名称与价格快照不随目录变化，跨业态和非法改价被拒绝', () => {
  const { create, run, guest } = fixture()
  run('product.save',{id:'p1',name:'亲子套餐',price:268})
  const order = create('package',[item('p1',2)],{},guest)
  run('product.save',{id:'p1',name:'夏日套餐',price:328})
  assert.equal(order.total,536)
  assert.equal(order.items[0].name,'亲子套餐')
  assert.equal(order.items[0].price,268)
  assert.throws(() => create('shop',[item('p1')]))
  assert.throws(() => run('product.save',{id:'p1',kind:'shop'}))
  assert.throws(() => run('product.save',{id:'p1',price:-2}))
  assert.throws(() => run('product.save',{id:'p1',price:0.001}))
  assert.throws(() => create('package',[item('p1',1,{price:1})]))
})

test('T08 在住挂房与已开单消费合并，加总只计一次，不可跨客户挂账', () => {
  const { staff, create, run, product } = fixture()
  const room = staff.order({kind:'stay',title:'独立房间',total:389,status:'reserved',customerId:'c1'})
  const order = create('shop',[item('s1')])
  const attach = o => run('trade.attach',{orderId:o.id,roomOrderId:room.id})
  assert.throws(() => attach(order))
  room.status='active'
  assert.equal(attach(order).paymentStatus,'attached')
  assert.equal(order.customerId,'c1')
  assert.equal(order.roomOrderId,room.id)
  assert.equal(room.total,389+order.total)
  assert.throws(() => attach(order))
  assert.throws(() => run('trade.cancel',{orderId:order.id}))
  const child = create('dining',[item('d1')],{roomOrderId:room.id})
  assert.equal(child.paymentStatus,'attached')
  assert.equal(room.total,389+order.total+child.total)
  assert.throws(() => attach(create('dining',[item('d1')],{customerId:'c2'})))
  const paid = create('shop',[item('s1')])
  paid.paymentStatus='paid'
  assert.throws(() => attach(paid))
  const cancelled = create('shop',[item('s1')])
  run('trade.cancel',{orderId:cancelled.id})
  assert.throws(() => attach(cancelled))
  room.paymentStatus='paid'
  assert.throws(() => attach(create('dining',[item('d1')])))
  const before=product('s1').stock
  assert.throws(() => create('shop',[item('s1')],{roomOrderId:room.id}))
  assert.equal(product('s1').stock,before)
  assert.equal(room.total,389+order.total+child.total)
})

test('T08 跨模块入住后追加五类消费，复读主单与子单的金额和客户归属', () => {
  const s = createState(today)
  const c = context(s,{now:today+'T03:00:00Z'})
  const room = stays['room.book'](s,{
    guest:'陈女士', phone:'13800000004', customerId:'c1', roomIds:['r101'],
    checkIn:today, checkOut:tomorrow
  }, c)
  stays['room.checkIn'](s,{orderId:room.id},c)
  for (const [kind, productId, direct, minutes] of [
    ['dining','d1'], ['shop','s1'], ['activity','a2',true,90],
    ['venue','v2',true,120], ['package','p3',true]
  ]) {
    trade.actions['trade.create'](s,{kind, items:[item(productId)], direct, minutes, roomOrderId:room.id}, c)
  }
  const { orders } = JSON.parse(JSON.stringify(s))
  const children = orders.filter(o => o.roomOrderId === room.id)
  assert.equal(children.length,5)
  assert.ok(children.every(o => o.customerId === 'c1' && o.paymentStatus === 'attached'))
  const parent = orders.find(o => o.id === room.id)
  // 一份烧鸡、一瓶水、90 分钟私汤、一次草坪包场和一份双人套票。
  assert.equal(parent.total,parent.roomTotal + 128 + 5 + 180 + 1200 + 398)
  assert.equal(parent.paymentStatus,'unpaid')
  const before = reports(s,{},c)
  assert.equal(before.unpaid,parent.total)
  assert.equal(before.received,0)
  for (const child of children) {
    assert.throws(() => checkout(s,{orderId:child.id,method:'cash'},c))
  }
  checkout(s,{orderId:room.id,method:'cash'},c)
  const after = reports(s,{},c)
  assert.equal(after.unpaid,0)
  assert.equal(after.received,parent.total)
  assert.equal(after.sales,parent.total)
  assert.equal(after.byKind.find(x => x.name === 'stay').amount, parent.roomTotal)
  assert.equal(after.byKind.find(x => x.name === 'activity').amount, 180)
  stays['room.checkOut'](s,{orderId:room.id},c)
  assert.equal(room.status,'completed')
})
