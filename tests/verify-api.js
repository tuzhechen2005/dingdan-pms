'use strict'
// No shared database or fixed port. Both memory and connection disappear on restart.
const assert=require('node:assert/strict')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const {join}=require('node:path')
const {mkdtempSync,rmSync,mkdirSync,writeFileSync}=require('node:fs')
const {tmpdir}=require('node:os')
const {addDays}=require('../backend/common')

async function verify() {
  const dir=mkdtempSync(join(tmpdir(),'pms-verify-'))
  let child,base
  const evidence=[]
  async function start(){
    child=spawn(process.execPath,['backend/server.js'],{
      env:{PATH:process.env.PATH,PORT:'0',PMS_MODE:'demo',PMS_DB:join(dir,'store.sqlite'),PMS_EMPTY:'1'},
      stdio:['ignore','pipe','inherit']
    })
    const ready=new Promise((resolve,reject)=>{
      child.once('error',reject)
      child.once('exit',n=>reject(Error('服务提前退出 '+n)))
      child.stdout.on('data',b=>{
        const url=String(b).match(/http:\/\/127.0.0.1:\d+/)
        if(url)resolve(url[0])
      })
    })
    base=await ready
    assert.equal((await fetch(base+'/api/health').then(r=>r.json())).ok,true)
  }
  async function stop(){
    if(child && child.exitCode===null && !child.killed) {
      const ended=once(child,'exit')
      child.kill('SIGTERM')
      await ended
    }
  }
  async function request(role,path,params,headers={},expected=200) {
    const res=await fetch(base+'/api/'+(params?'actions/':'')+path,{
      method:params?'POST':'GET',body:params?JSON.stringify(params):undefined,
      headers:{Authorization:'Bearer demo-'+role,'Content-Type':'application/json',...headers}
    })
    const json=await res.json()
    evidence.push({role,path,status:res.status,revision:json.data?.revision,error:json.error})
    if(expected) assert.equal(res.status,expected,role+' '+path+' '+(json.error||''))
    assert.equal(json.ok,res.ok)
    return json
  }
  const staff=(...a)=>request('staff',...a)
  const guest=(...a)=>request('guest',...a)
  const state=async()=> (await staff('state')).data
  try {
    await start()
    const {today}=await state()
    const end=addDays(today,1)
    const payload={roomIds:['r101'],checkIn:today,checkOut:end,guest:'测试客',phone:'13800000001',breakfast:2}
    const two=await Promise.all([1,2].map(i=>guest('room.book',payload,{'Idempotency-Key':'book-'+i},0)))
    assert.equal(two.filter(b=>b.ok).length,1)
    assert.match(two.find(b=>!b.ok).error,/已有预订/)
    const orderId=two.find(b=>b.ok).result.id
    await stop()
    await start()
    assert.equal((await state()).orders[0].id,orderId)
    console.log('A01 同房并发只订一单，独立进程重启后查到原单')
    const stranger=(await request('new','state')).data
    assert.equal(stranger.orders.length,0)
    assert.equal(stranger.customers.length,1)
    assert.equal(stranger.availability[0].roomId,'r101')
    assert.ok(!JSON.stringify(stranger).includes(payload.phone))
    await request('new','order.pay',{orderId,method:'balance'},{},404)
    await request('new','room.cancel',{orderId},{},400)
    await request('bad','state',null,{},401)
    await guest('reports',null,{},403)
    await guest('room.checkIn',{orderId},{},403)
    await staff('room.checkIn',{orderId},{'If-Match':'0'},409)
    assert.equal((await state()).revision,1)
    console.log('A03 客户隔离、权限及旧版本冲突均未产生写入')
    await staff('room.checkIn',{orderId})
    const childOrder=await staff('trade.create',{kind:'dining',items:[{productId:'d1',quantity:1}],roomOrderId:orderId})
    await staff('order.pay',{orderId:childOrder.result.id,method:'cash'},{},400)
    await staff('room.checkOut',{orderId},{},400)
    const holiday=await guest('claimCoupon',{templateId:'holiday'})
    const payment={orderId,method:'balance',couponId:holiday.result.id}
    const before=await state()
    const q=await guest('order.quote',payment)
    assert.equal(q.result.due,522.6)
    assert.equal(q.data.revision,before.revision)
    await guest('order.pay',{...payment,expectedDue:1},{},409)
    assert.deepEqual((await state()).customers,before.customers)
    const key={'Idempotency-Key':'checkout-1'}
    const results=await Promise.all([guest('order.pay',payment,key),guest('order.pay',payment,key)])
    assert.deepEqual(results.map(x=>x.replayed).sort(),[false,true])
    await guest('order.pay',{...payment,couponId:null},key,409)
    const paid=await state()
    assert.equal(paid.payments.length,1)
    assert.equal(paid.payments[0].amount,522.6)
    assert.equal(paid.customers.find(x=>x.id==='c1').balance,2477.4)
    await staff('room.checkOut',{orderId})
    assert.equal((await state()).rooms[0].status,'dirty')
    const task=await staff('room.assign',{roomId:'r101',cleanerId:'cl1'})
    await staff('room.clean',{taskId:task.result.id})
    assert.equal((await state()).rooms[0].status,'clean')
    console.log('A02/A06 住宿 444.60 + 餐饮 128 − 券 50 = 522.60 元，重复提交只扣一次，退房保洁完成')
    const channel={...payload,channel:'携程',externalId:'OTA-0815'}
    const control={roomIds:['r101'],channel:'携程',start:today,end,open:false}
    await staff('room.channel',control)
    await staff('channel.import',channel,{},400)
    await staff('room.quote',payload)
    await staff('room.channel',{...control,open:true})
    await staff('channel.import',channel)
    await staff('channel.import',channel,{},409)
    await staff('channel.cancel',channel)
    console.log('A05 渠道关房独立，重开后导入、防重、撤销均成功')
    const matches=await staff('orders?kind=stay&channel='+encodeURIComponent('携程')+'&status=cancelled&start='+today+'&end='+today)
    assert.equal(matches.data.length,1)
    const r=(await staff('reports')).data
    assert.deepEqual([r.orderCount,r.sales,r.received,r.unpaid,r.cancelledCount],[2,572.6,522.6,0,1])
    assert.equal(r.byKind.find(v=>v.name==='dining').amount,128)
    await staff('reports?start='+end+'&end='+today,null,{},400)
    console.log('A04 组合过滤与日报一致，子单按自身业态只计一次')
    mkdirSync('artifacts',{recursive:true})
    writeFileSync('artifacts/api.json',JSON.stringify({evidence,report:r},null,2))
  } finally {
    await stop()
    rmSync(dir,{recursive:true,force:true})
  }
}
verify().catch(e=>{console.error(e);process.exitCode=1})
