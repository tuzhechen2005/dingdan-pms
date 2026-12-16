const test = require('node:test')
const assert = require('node:assert/strict')
const {money}=require('../backend/common')
const {createState,context}=require('../backend/core')
const {checkout}=require('../backend/billing')
const {reports}=require('../backend/reports')
const day='2026-12-17'
const now=day+'T02:00:00.000Z'
test('A06 金额半分进位、负值对称',()=>{
  assert.equal(money(20.15*0.5),10.08)
  assert.equal(money(-10.075),-10.08)
  assert.equal(money(10.074999),10.07)
})
test('A06 企业挂账待结而非到账，结算后按支付日记账',()=>{
  const s=createState(day), c=context(s,{now})
  const order=c.order({kind:'shop',total:88,status:'active'})
  const params={orderId:order.id,method:'credit',companyId:'b1'}
  checkout(s,params,c)
  assert.equal(order.paymentStatus,'credit')
  assert.equal(order.paid,0)
  const r=reports(s,{},c)
  assert.equal(r.receivable,88)
  assert.equal(r.received,0)
  const later=context(s,{now:'2026-12-17T17:00:00.000Z'})
  require('../backend/domains/crm').actions.settleCompany(s,params,later)
  assert.equal(reports(s,{},c).received,0)
  assert.equal(reports(s,{},later).received,88)
  assert.equal(reports(s,{},later).orderCount,0)
  assert.equal(order.paymentStatus,'paid')
})
test('A06 各支付方式按订单服务端定价入账，过期报价与二次付款不生效',()=>{
  for (const method of ['cash','wechat','alipay','qr','balance','points']) {
    const s=createState(day),c=context(s,{now})
    const o=c.order({kind:'shop',total:100,customerId:'c1',status:'active'})
    const p={orderId:o.id,method}
    assert.throws(()=>checkout(s,{...p,amount:0},c))
    const want=method==='balance'?95:100
    assert.equal(checkout(s,p,c,true).due,want)
    assert.equal(s.payments.length,0)
    assert.equal(checkout(s,p,c).paid,want)
    assert.equal(o.status,'completed')
    assert.throws(()=>checkout(s,p,c))
    assert.equal(s.payments.length,1)
    assert.equal(s.payments[0].method,method)
  }
})
