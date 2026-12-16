'use strict'
const {assert,addDays}=require('./common')
const {context,createState}=require('./core')
const {checkout}=require('./billing')
const {protectPending}=require('./payment')
const stay=require('./domains/stay')
const trade=require('./domains/trade')
const crm=require('./domains/crm')
const domains=[stay,trade,crm]
const readOnly=new Set(['room.quote','order.quote','stock.export'])
const publicActions=new Set([...domains.flatMap(d=>d.guestActions),'order.pay','order.quote'])

function channel(s,p,c,cancel) {
  const {externalId,channel}=p
  assert(typeof externalId==='string' && /^[\w.-]{1,80}$/.test(externalId),'请输入渠道订单号')
  assert(s.channels.slice(2).includes(channel),'请选择外部渠道')
  const link=s.channelOrders.find(r=>r.externalId===externalId && r.channel===channel)
  if(cancel){
    assert(link,'该渠道订单未导入')
    return stay.actions['room.cancel'](s,{orderId:link.orderId},c)
  }
  assert(!link,'渠道订单已经导入',409)
  const {guest,phone,roomIds,checkIn,checkOut,breakfast,note}=p
  const order=stay.actions['room.book'](s,{guest,phone,roomIds,checkIn,checkOut,breakfast,note,channel},c)
  s.channelOrders.unshift({externalId,channel,orderId:order.id})
  c.log('channel.import',channel+' '+externalId)
  return order
}

const actions={
  ...stay.actions,...trade.actions,...crm.actions,
  'order.pay':(s,p,c)=>checkout(s,p,c),
  'order.quote':(s,p,c)=>checkout(s,p,c,true),
  'channel.import':(s,p,c)=>channel(s,p,c,false),
  'channel.cancel':(s,p,c)=>channel(s,p,c,true)
}
function dispatch(s,actor,name,p) {
  assert(Object.hasOwn(actions,name),'未找到该操作',404)
  assert(actor.role==='staff'||publicActions.has(name),'此操作仅对员工开放',403)
  protectPending(s,name,p)
  const c=context(s,actor)
  return actions[name](s,p,c)
}
function view(s,actor) {
  const c=context(s,actor)
  const head={role:c.role,customerId:c.customerId,today:c.today,revision:s.revision,store:s.store}
  if(c.role==='staff') return {...s,...head,daily:stay.daily(s,c.today)}
  const mine=o=>o.customerId===c.customerId
  const own=s.orders.filter(mine)
  const visible=new Set(own.map(o=>o.id))
  // A guest may own a ticket charged to a room booked separately by the desk.
  const orders=own.map(o=>{
    if(!o.roomOrderId||visible.has(o.roomOrderId)) return o
    const {roomOrderId,...ticket}=o
    return ticket
  })
  return {...head, ...stay.guestView(s,c), ...trade.guestView(s,c), ...crm.guestView(s,c),
    orders,payments:s.payments.filter(mine),logs:[],channels:['微官网']}
}
function demoState() {
  const actor={role:'staff',now:new Date().toISOString()}
  const {today}=context({},actor)
  const s=createState(today)
  const run=(name,p,as=actor)=>dispatch(s,as,name,p)
  const previous={role:'staff',now:new Date(Date.parse(actor.now)-86400000).toISOString()}
  const base={checkIn:addDays(today,-1),checkOut:today,guest:'陈舟',phone:'13800000003',breakfast:2,channel:'携程'}
  const active=run('room.book',{...base,roomIds:['r201'],customerId:'c3'},previous)
  run('room.checkIn',{orderId:active.id},previous)
  run('room.book',{...base,guest:'夏女士',phone:'13900000006',checkIn:today,checkOut:addDays(today,2),roomIds:['r102'],channel:'飞猪'})
  run('room.book',{...base,guest:'李沐',phone:'13800000001',checkIn:addDays(today,1),checkOut:addDays(today,2),roomIds:['r301']},
    {...actor,role:'guest',customerId:'c1'})
  run('room.status',{roomId:'r203',status:'dirty'})
  run('room.assign',{roomId:'r203',cleanerId:'cl1'})
  const goods=run('trade.create',{kind:'shop',items:[{productId:'s1',quantity:2}]})
  run('order.pay',{orderId:goods.id,method:'cash'})
  run('trade.create',{kind:'dining',items:[{productId:'d1',quantity:1}],table:'A01'})
  return s
}
module.exports={actions,dispatch,view,readOnly,demoState,publicActions}
