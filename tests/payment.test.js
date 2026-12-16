const test=require('node:test')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {createServer}=require('../backend/server')
const {createState}=require('../backend/core')
const {addDays}=require('../backend/common')

async function setup(t,seed=createState) {
  let proof={},prepayCalls=0
  const providers={
    wechat:{
      async prepay({outTradeNo,total,openid}) {
        prepayCalls++
        proof={outTradeNo,total,openid,tradeState:'SUCCESS',transactionId:'proof1'}
        return {payment:{package:'SAMPLE'}}
      },
      query:async()=>proof,
      notify:(_h,b)=>{assert(Buffer.isBuffer(b));return proof}
    },
    alipay:{
      async precreate({outTradeNo,amount}){
        proof={outTradeNo,amount,status:'pending'}
        return {qrCode:'SAMPLE'}
      },
      query:async()=>proof
    }
  }
  const server=createServer({wechat:{exchange:async code=>code,staff:['employee']},providers,seed})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port+'/api/'
  let token
  const call=async (path,p,status=200)=>{
    const response=await fetch(base+path,{method:p?'POST':'GET',headers:{Authorization:'Bearer '+token,
      'Content-Type':'application/json'},body:p?JSON.stringify(p):undefined})
    const b=response.status===204?{}:await response.json()
    assert.equal(response.status,status,path+' '+(b.error||''))
    return b
  }
  async function login(code,role='guest'){token=(await call('login',{code,role})).data.token}
  await login('tester')
  const guest=await call('state')
  const today=guest.data.today
  await call('actions/joinMember',{name:'陈先生',phone:'13500000021'})
  const order=(await call('actions/room.book',{checkIn:today,checkOut:addDays(today,1),
    guest:'陈先生',phone:'13500000021',roomIds:['r101']})).result
  return {call,orderId:order.id,login,getProof:()=>proof,calls:()=>prepayCalls}
}
test('W02 微信支付锁房、券占用、通知验款和重放',async t=>{
  const {call,orderId,login,getProof,calls}=await setup(t)
  const couponId=(await call('state')).data.coupons[0].id
  const p={orderId,method:'wechat',couponId,expectedDue:414.6}
  await call('payment/create',{...p,expectedDue:1},409)
  const r=await call('payment/create',p)
  assert.equal(r.data.payment.package,'SAMPLE')
  assert.equal(getProof().total,41460)
  assert.equal(calls(),1)
  await call('actions/room.cancel',{orderId},409)
  await call('actions/order.pay',{orderId,method:'points'},409)
  await login('other')
  await call('payment/query',{orderId},404)
  getProof().total=1
  await call('payment/notify',{},409)
  await login('tester')
  assert.equal((await call('state')).data.payments.length,0)
  getProof().total=41460
  getProof().openid='other'
  await call('payment/notify',{},409)
  getProof().openid='tester'
  for(let i=0;i<2;i++) await call('payment/notify',{},204)
  assert.equal((await call('payment/query',{orderId})).data.status,'paid')
  const s=(await call('state')).data
  assert.equal(s.payments.length,1)
  assert.equal(s.payments[0].simulated,false)
  assert.equal(s.coupons[0].usedOrderId,orderId)
  assert.equal(s.payments[0].amount,414.6)
})
test('W02 支付宝限前台发起，未付和错误回执不入账，查单确认只收一次',async t=>{
  const {call,orderId,login,getProof}=await setup(t)
  const p={orderId,method:'alipay'}
  await call('payment/create',p,403)
  await login('employee','staff')
  assert.equal((await call('payment/create',p)).data.qrCode,'SAMPLE')
  assert.equal((await call('payment/query',{orderId})).data.status,'pending')
  Object.assign(getProof(),{status:'paid',amount:1,tradeNo:'ali01'})
  await call('payment/query',{orderId},409)
  assert.equal((await call('state')).data.payments.length,0)
  getProof().amount=444.6
  for(let i=0;i<2;i++) assert.equal((await call('payment/query',{orderId})).data.status,'paid')
  assert.equal((await call('state')).data.payments.length,1)
})
test('W02 关单后可改用现金，未关闭时不可结算或加挂房账',async t=>{
  const {call,orderId,login,getProof}=await setup(t)
  await login('employee','staff')
  await call('actions/room.checkIn',{orderId})
  await call('payment/create',{orderId,method:'alipay'})
  await call('actions/trade.create',{kind:'shop',items:[{productId:'s1',quantity:1}],roomOrderId:orderId},409)
  await call('actions/order.pay',{orderId,method:'cash'},409)
  getProof().status='closed'
  assert.equal((await call('payment/query',{orderId})).data.status,'closed')
  await call('actions/order.pay',{orderId,method:'cash'})
  assert.equal((await call('state')).data.payments[0].method,'cash')
})

const beforeMidnight=Date.parse('2026-09-18T23:50:00+08:00')
const nextDay=Date.parse('2026-09-19T00:02:00+08:00')
test('W02 微信回调跨午夜按平台付款时间入账，重复回调不重复收款，夜审保留快照',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight})
  const {call,orderId,login,getProof}=await setup(t)
  await call('payment/create',{orderId,method:'wechat'})
  t.mock.timers.setTime(nextDay)
  await login('employee','staff')
  const audit={start:'2026-09-18',end:'2026-09-19',kinds:['stay']}
  assert.equal((await call('actions/room.audit',audit)).result[0].paid,0)
  getProof().successTime='2026-09-18T23:59:00+08:00'
  for(let i=0;i<2;i++) await call('payment/notify',{},204)
  const state=(await call('state')).data
  assert.equal(state.payments.length,1)
  assert.equal(state.payments[0].date,'2026-09-18')
  assert.equal(state.payments[0].createdAt,'2026-09-18T15:59:00.000Z')
  assert.equal(state.payments[0].confirmedAt,'2026-09-18T16:02:00.000Z')
  assert.equal(state.orders[0].paidAt,state.payments[0].createdAt)
  assert.equal(state.audits[0].paid,0)
  assert.equal((await call('reports?start=2026-09-18&end=2026-09-18')).data.received,444.6)
  assert.equal((await call('reports?start=2026-09-19&end=2026-09-19')).data.received,0)
})

test('W02 支付宝次日查单，非法时间回滚保留锁单，正确时间计入前一营业日',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight})
  const {call,orderId,login,getProof}=await setup(t)
  await login('employee','staff')
  await call('payment/create',{orderId,method:'alipay'})
  t.mock.timers.setTime(nextDay)
  Object.assign(getProof(),{tradeNo:'a101',status:'paid',successTime:'2026-02-30T12:00:00+08:00'})
  await call('payment/query',{orderId},409)
  const failed=(await call('state')).data
  assert.equal(failed.payments.length,0)
  assert.equal(failed.orders[0].pendingPayment.outTradeNo,getProof().outTradeNo)
  getProof().successTime='2026-09-18T15:59:59.000Z'
  assert.equal((await call('payment/query',{orderId})).data.status,'paid')
  const receipt=(await call('state')).data.payments[0]
  assert.equal(receipt.date,'2026-09-18')
  assert.equal(receipt.timeSource,'gateway')
})

test('W02 跨日重试只对原渠道、订单号、优惠券和金额有效，缺付款时间取首次确认时间',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight})
  const {call,login,getProof,calls}=await setup(t,()=>{
    const state=createState()
    state.couponTemplates.push({id:'last',name:'当日券',registration:false,type:'cash',value:30,
      minSpend:100,start:'2026-09-18',end:'2026-09-18'})
    return state
  })
  const couponId=(await call('actions/claimCoupon',{templateId:'last'})).result.id
  const buy=()=>call('actions/trade.create',{kind:'shop',items:[{productId:'s2',quantity:1}]})
  const orderId=(await buy()).result.id
  const p={orderId,method:'wechat',couponId,expectedDue:138}
  const first=(await call('payment/create',p)).data
  t.mock.timers.setTime(nextDay)
  const retry=(await call('payment/create',p)).data
  assert.equal(retry.outTradeNo,first.outTradeNo)
  assert.equal(retry.due,138)
  await call('payment/create',{...p,couponId:null,expectedDue:168},409)
  await call('payment/create',{...p,expectedDue:137},409)
  await call('payment/create',{...p,orderId:(await buy()).result.id},409)
  await login('employee','staff')
  await call('payment/create',{...p,method:'alipay'},409)
  assert.equal(calls(),2)
  assert.equal(getProof().outTradeNo,first.outTradeNo)
  await call('payment/notify',{},204)
  t.mock.timers.setTime(nextDay+60000)
  await call('payment/notify',{},204)
  const state=(await call('state')).data
  assert.equal(state.payments.length,1)
  assert.equal(state.payments[0].date,'2026-09-19')
  assert.equal(state.payments[0].timeSource,'confirmation')
  assert.equal(state.payments[0].createdAt,'2026-09-18T16:02:00.000Z')
  assert.equal(state.coupons.find(c=>c.id===couponId).usedOrderId,orderId)
})

test('W02 锁单后本地金额失配时即使不传试算价也拒绝再次调用平台',async t=>{
  const {openStore}=require('../backend/storage')
  const {payments}=require('../backend/payment')
  const {dispatch}=require('../backend/actions')
  const db=openStore(':memory:',createState)
  t.after(()=>db.close())
  const staff={role:'staff'}
  const orderId=db.write({},s=>dispatch(s,staff,'trade.create',{
    kind:'shop',items:[{productId:'s2',quantity:1}]
  }).id).result
  let sent=0
  const gateway=payments(db,{alipay:{precreate:async()=>{sent++;throw Error('offline')}}})
  const p={orderId,method:'alipay'}
  await assert.rejects(gateway.create(staff,p),{status:502})
  const lock=db.read().orders[0].pendingPayment
  db.write({},s=>{s.orders[0].total+=1})
  await assert.rejects(gateway.create(staff,p),{status:409})
  assert.deepEqual(db.read().orders[0].pendingPayment,lock)
  assert.equal(sent,1)
})
