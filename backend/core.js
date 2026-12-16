'use strict'
const {randomBytes} = require('node:crypto')
const {date,localDay} = require('./common')

const channels = ['前台','微官网','携程','艺龙','去哪儿','同程','飞猪','途家','美团民宿','小猪','木鸟','太目','小居','周末酒店','维拉度假','高德地图','微信','小红书','抖音']
function createState(today=localDay(new Date().toISOString())) {
  date(today)
  return {
    revision:0, store:{name:'栖湖山居',address:'广州 · 从化山间',phone:'400-000-0000'},
    orders:[], payments:[], logs:[], channels:[...channels], channelOrders:[],
    ...require('./domains/stay').seed(today),
    ...require('./domains/trade').seed(today),
    ...require('./domains/crm').seed(today)
  }
}
function context(s,{role='staff', customerId=null, now=new Date().toISOString()}={}) {
  const today=localDay(now)
  const id=prefix=>prefix+'_'+randomBytes(8).toString('hex')
  function log(action,detail) {
    s.logs.unshift({id:id('log'),action,detail,createdAt:now,role})
  }
  function order(fields){
    const row={paid:0,paymentStatus:'unpaid',status:'reserved',customerId,
      channel:role==='staff'?'前台':'微官网',guest:'',phone:'',note:'',
      ...fields, id:id('o'),createdAt:now}
    s.orders.unshift(row)
    return row
  }
  return {role,customerId,today,now,id,log,order}
}
module.exports={createState,context}
