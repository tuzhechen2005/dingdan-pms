'use strict'
const {randomBytes}=require('node:crypto')
const {assert,localDay}=require('./common')
const {context}=require('./core')
const {checkout}=require('./billing')
const {identityHash}=require('./identity')

// Never let Date.parse roll an invalid settlement date into the next business day.
function validPaymentTime(value) {
  if(typeof value!=='string' ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) return false
  const day=value.slice(0,10)
  return Number.isFinite(Date.parse(value)) && new Date(day).toISOString().slice(0,10)===day
}

function paymentProviders(env) {
  const result={}
  if(Object.keys(env).some(k=>k.startsWith('WECHAT_PAY_'))) {
    const wx=require('./wechatpay').fromEnv(env)
    if(wx) result.wechat=wx
  }
  if(Object.keys(env).some(k=>k.startsWith('ALIPAY_'))) {
    const ali=require('./alipay')
    const cfg=ali.alipayConfig(env)
    if(cfg) result.alipay=ali.makeAlipay(cfg)
  }
  return result
}

function orderFor(s,actor,id) {
  const order=s.orders.find(x=>x.id===id)
  assert(order && (actor.role==='staff'||order.customerId===actor.customerId),'未找到订单',404)
  return order
}
function protectPending(s,name,p) {
  const ids=[]
  if(['trade.edit','trade.attach','trade.cancel','room.cancel','order.pay'].includes(name)) ids.push(p.orderId)
  if(['trade.create','trade.attach'].includes(name)) ids.push(p.roomOrderId)
  if(name==='channel.cancel') ids.push(s.channelOrders.find(x=>x.externalId===p.externalId&&x.channel===p.channel)?.orderId)
  assert(!s.orders.some(o=>ids.includes(o.id)&&o.pendingPayment),'该订单支付中，请先查询支付结果',409)
}

function payments(db,providers) {
  function finish(outTradeNo,proof) {
    const method=proof.tradeState?'wechat':'alipay'
    const ref=method==='wechat'?proof.transactionId:proof.tradeNo
    const status=method==='wechat'?(proof.tradeState==='SUCCESS'?'paid':
      ['CLOSED','REVOKED','PAYERROR'].includes(proof.tradeState)?'closed':'pending'):proof.status
    assert(outTradeNo && outTradeNo===proof.outTradeNo,'支付单号不符',409)
    const s=db.read()
    const existing=s.payments.find(x=>x.outTradeNo===outTradeNo)
    const order=s.orders.find(o=>o.pendingPayment?.outTradeNo===outTradeNo)
    if(existing) {
      assert(existing.method===method && existing.transactionId===ref && status==='paid','支付状态不符',409)
      return {orderId:existing.orderId,status:'paid'}
    }
    assert(order && order.pendingPayment.method===method,'未找到支付单',404)
    const orderId=order.id
    if(status==='pending') return {orderId,status}
    return db.write({key:'gateway:'+outTradeNo,hash:JSON.stringify([method,status,ref])},state=>{
      const o=state.orders.find(x=>x.id===orderId)
      const lock=o.pendingPayment
      assert(lock?.outTradeNo===outTradeNo,'支付状态已变更',409)
      const c=context(state)
      const coupon=state.coupons.find(x=>x.id===lock.couponId)
      if(coupon) delete coupon.reservedFor
      delete o.pendingPayment
      if(status==='closed') {
        c.log('payment.close',outTradeNo)
        return {orderId,status}
      }
      assert(status==='paid'&&ref&&!state.payments.some(x=>x.transactionId===ref&&x.method===method),'交易凭据无效',409)
      const matched=method==='wechat'?proof.total===Math.round(lock.due*100):proof.amount===lock.due
      assert(matched,'交易金额不符',409)
      if(method==='wechat'){
        const hash=identityHash(providers.wechat.appid||'',proof.openid)
        assert(proof.openid && 'wx_'+hash.slice(0,32)===o.customerId,'交易付款人不符',409)
      }
      const timed=proof.successTime!=null
      assert(!timed||validPaymentTime(proof.successTime),'交易付款时间无效',409)
      const paidAt=timed?new Date(proof.successTime).toISOString():c.now
      checkout(state,{orderId,method,couponId:lock.couponId,expectedDue:lock.due},
        {...c,now:paidAt,today:localDay(paidAt),couponDay:localDay(lock.createdAt)})
      const payment=state.payments.find(x=>x.orderId===orderId)
      Object.assign(payment,{simulated:false,transactionId:ref,outTradeNo,
        confirmedAt:c.now,timeSource:timed?'gateway':'confirmation'})
      return {orderId,status}
    }).result
  }
  async function create(actor,p) {
    const {method,orderId}=p
    assert(['wechat','alipay'].includes(method)&&providers[method],'此支付通道未配置',403)
    assert(actor.role===(method==='wechat'?'guest':'staff'),'请使用对应身份付款',403)
    // Commit the reservation first. Network I/O never holds the SQLite write lock.
    const {result:lock}=db.write({},s=>{
      const o=orderFor(s,actor,orderId)
      const c=context(s,actor)
      const old=o.pendingPayment
      if(old) {
        assert(old.method===method&&old.couponId===(p.couponId||null),'该订单支付中，请先查询结果',409)
        c.couponDay=localDay(old.createdAt)
      }
      const q=checkout(s,p,c,true)
      assert(q.due>0,'应收为零时请使用余额或前台结算')
      assert(p.expectedDue===undefined||q.due===p.expectedDue,'请重新试算',409)
      if(old) {
        assert(old.due===q.due,'锁单金额已变化，请先查询结果',409)
        return old
      }
      const outTradeNo='P'+randomBytes(14).toString('hex')
      const coupon=s.coupons.find(x=>x.id===q.couponId)
      if(coupon) coupon.reservedFor=orderId
      c.log('payment.create',outTradeNo)
      return o.pendingPayment={outTradeNo,method,due:q.due,couponId:q.couponId,createdAt:c.now}
    })
    const {outTradeNo,due}=lock
    const subject='民宿订单 '+orderId
    try {
      if(method==='wechat'){
        const {payment}=await providers.wechat.prepay({outTradeNo,description:subject,total:Math.round(due*100),openid:actor.openid})
        return {outTradeNo,method,due,orderId,payment}
      }
      const {qrCode}=await providers.alipay.precreate({outTradeNo,amount:due,subject})
      return {outTradeNo,method,due,orderId,qrCode}
    } catch {
      assert(false,'支付平台未确认下单，请查询交易状态或按原方式重试',502)
    }
  }
  async function query(actor,{orderId}) {
    const o=orderFor(db.read(),actor,orderId)
    if(o.paymentStatus==='paid') return {orderId,status:'paid'}
    const lock=o.pendingPayment
    assert(lock,'没有待确认的支付单')
    const {outTradeNo,method,due}=lock
    assert(providers[method],'支付通道未配置',503)
    let proof
    try {
      proof=await (method==='wechat'?providers.wechat.query(outTradeNo):providers.alipay.query({outTradeNo,amount:due}))
    } catch {assert(false,'平台未确认交易，请稍后再查',502)}
    return finish(outTradeNo,proof)
  }
  function notify(headers,raw) {
    assert(providers.wechat,'微信支付未启用',404)
    let proof
    try {proof=providers.wechat.notify(headers,raw)}
    catch {assert(false,'无效的微信支付通知',400)}
    return finish(proof.outTradeNo,proof)
  }
  return {create,query,notify}
}
module.exports={payments,protectPending,paymentProviders,validPaymentTime}
