const test=require('node:test')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {createServer}=require('../backend/server')
const {createState}=require('../backend/core')
const {addDays}=require('../backend/common')

async function setup(t) {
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
  const server=createServer({wechat:{exchange:async code=>code,staff:['employee']},providers,seed:createState})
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
