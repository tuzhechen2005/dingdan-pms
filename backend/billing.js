'use strict'
const {assert}=require('./common')
const crm=require('./domains/crm')
const staffMethods=['cash','wechat','alipay','qr','balance','points','credit']
const guestMethods=['wechat','alipay','balance','points']

function checkout(s,p,c,preview=false) {
  const o=s.orders.find(x=>x.id===p.orderId)
  const guest=c.role==='guest'
  assert(o && (!guest || o.customerId===c.customerId),'未找到该订单',404)
  assert((guest?guestMethods:staffMethods).includes(p.method),'不能使用该收款方式')
  assert(!o.roomOrderId,'挂房消费请在房账结算')
  assert(!('amount' in p || 'total' in p || 'paid' in p),'订单金额由系统结算')
  if(preview) return crm.quote(s,o,p,c)
  const q=crm.debit(s,o,p,c)
  const credit=p.method==='credit'
  Object.assign(o,{paymentStatus:credit?'credit':'paid',paymentMethod:p.method,paid:credit?0:q.due,
    paymentDiscount:q.discount,pointsUsed:q.pointsUsed,couponId:q.couponId})
  if(credit) o.companyId=p.companyId
  if(o.status==='active' && ['dining','shop'].includes(o.kind)) o.status='completed'
  if(!credit) {
    o.paidAt=c.now
    s.payments.unshift({id:c.id('pay'),orderId:o.id,kind:o.kind,amount:q.due,method:p.method,
      simulated:['wechat','alipay','qr'].includes(p.method),date:c.today,createdAt:c.now,customerId:o.customerId})
    crm.reward(s,o,c)
  }
  c.log('order.pay',o.title+' · '+p.method+' ¥'+q.due)
  return o
}
module.exports={checkout}
