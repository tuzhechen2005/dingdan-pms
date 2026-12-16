const test=require('node:test')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {createServer}=require('../backend/server')

test('W01 微信模式隔离演示凭证，角色来自服务端，登录不暴露平台身份，余额不可自增',async t=>{
  const exchange=async code=>({A:'person-A',B:'person-B',S:'manager'})[code]
  const server=createServer({wechat:{exchange,staff:['manager']}})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port+'/api/'
  async function call(path,body,token,expected=200) {
    const res=await fetch(base+path,{method:body?'POST':'GET',headers:{
      'content-type':'application/json',Authorization:'Bearer '+token},body:body&&JSON.stringify(body)})
    const json=await res.json()
    assert.equal(res.status,expected,JSON.stringify(json).slice(0,100))
    assert.ok(!JSON.stringify(json).includes('person-A'))
    return json.data
  }
  assert.equal((await fetch(base+'health').then(r=>r.json())).mode,'wechat')
  await call('state',null,'demo-staff',401)
  await call('login',{code:'invalid'},'',401)
  await call('login',{code:'A',role:'staff'},'',403)
  const a=await call('login',{code:'A'})
  const b=await call('login',{code:'B'})
  assert.equal(a.role,'guest')
  assert.notEqual(a.customerId,b.customerId)
  assert.equal((await call('state',null,a.token)).customers[0].level,0)
  await call('actions/joinMember',{name:'安女士',phone:'13800000901'},a.token)
  const again=await call('login',{code:'A'})
  assert.equal(a.customerId,again.customerId)
  assert.equal((await call('state',null,again.token)).customers[0].level,1)
  await call('actions/issueVoucher',{amount:50},a.token,403)
  await call('actions/recharge',{amount:50},a.token,403)
  await call('actions/order.pay',{method:'wechat'},a.token,403)
  const staff=await call('login',{role:'staff',code:'S'})
  assert.equal((await call('state',null,staff.token)).role,'staff')
})
