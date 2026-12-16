'use strict'
const http = require('node:http')
const {mkdirSync} = require('node:fs')
const {dirname,resolve} = require('node:path')
const {createHash} = require('node:crypto')
const {openStore} = require('./storage')
const {assert} = require('./common')
const {context,createState} = require('./core')
const {view,dispatch,demoState,readOnly} = require('./actions')
const {daily} = require('./domains/stay')
const {orders,reports} = require('./reports')
const {version} = require('../package.json')
const {wxConfig,propertySeed,sessionManager,requireSettlement} = require('./identity')
const {payments,paymentProviders} = require('./payment')

const demoUsers = new Map([
  ['demo-staff',{role:'staff'}],
  ['demo-guest',{role:'guest',customerId:'c1'}],
  ['demo-new',{role:'guest',customerId:'c2'}]
])
async function body(req,raw=false) {
  assert(req.headers['content-type']?.split(';')[0].trim()==='application/json','请使用 JSON',415)
  let bytes=0
  const chunks=[]
  for await (const chunk of req) {
    bytes+=chunk.length
    assert(bytes<=512*1024,'请求内容过大',413)
    chunks.push(chunk)
  }
  if(raw) return Buffer.concat(chunks)
  let p
  try { p=JSON.parse(Buffer.concat(chunks).toString()||'{}') }
  catch { assert(false,'JSON 格式错误') }
  assert(p && typeof p==='object' && !Array.isArray(p),'需要参数对象')
  return p
}
function handle(db, req, actor, url, params) {
  const get=req.method==='GET'
  const query=Object.fromEntries(url.searchParams)
  if(get) {
    const s=db.read()
    const c=context(s,actor)
    if(url.pathname==='/api/state') return {data:view(s,actor)}
    if(url.pathname==='/api/orders') return {data:orders(view(s,actor).orders,query)}
    assert(c.role==='staff','此操作仅对员工开放',403)
    if(url.pathname==='/api/reports') return {data:reports(s,query,c)}
    if(url.pathname==='/api/daily') return {data:daily(s,query.date||c.today)}
  }
  const name=url.pathname.match(/^\/api\/actions\/([\w.]+)$/)?.[1]
  assert(req.method==='POST' && name,'未找到接口',404)
  const invoke=s=>dispatch(s,actor,name,params)
  if(readOnly.has(name)) {
    const s=db.read(), result=invoke(s)
    return {data:view(s,actor),result}
  }
  const id=req.headers['idempotency-key']
  assert(id===undefined || /^[\w:.-]{1,120}$/.test(id),'无效幂等键')
  const key=id && [actor.role,actor.customerId,id].join(':')
  const hash=createHash('sha256').update(JSON.stringify([name,params])).digest('hex')
  const revision=req.headers['if-match']===undefined?undefined:Number(req.headers['if-match'])
  const {state,result,replayed}=db.write({key,hash,revision},invoke)
  return {data:view(state,actor),result,replayed}
}
function createServer({file=':memory:',seed,users=demoUsers,wechat,channelKeys={},providers={}}={}) {
  const channel=Object.keys(channelKeys).length && require('./channel').makeChannelHandler({keys:channelKeys})
  if(file!==':memory:') mkdirSync(dirname(file),{recursive:true})
  const db=openStore(file,seed||(wechat?propertySeed:createState))
  const auth=wechat?sessionManager(db,wechat):users
  const mode=wechat?'wechat':'demo'
  const gateway=wechat && payments(db,providers)
  const server=http.createServer(async (req,res)=>{
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.setHeader('Cache-Control','no-store')
    try {
      const url=new URL(req.url,'http://localhost')
      if(req.method==='GET' && url.pathname==='/api/health') {
        return res.end(JSON.stringify({ok:true,version,mode,providers:wechat?Object.keys(providers):[]}))
      }
      if(gateway && req.method==='POST' && url.pathname==='/api/payment/notify'){
        try {
          gateway.notify(req.headers,await body(req,true))
          res.statusCode=204
          return res.end()
        } catch(error) {
          res.statusCode=error.status||500
          return res.end(JSON.stringify({code:'FAIL',message:'支付通知未通过核验'}))
        }
      }
      const params=req.method==='POST'?await body(req):null
      if(url.pathname.startsWith('/api/channel/')) {
        assert(channel,'未找到接口',404)
        return res.end(JSON.stringify({ok:true,...channel(db,req,url,params)}))
      }
      if(wechat && req.method==='POST' && url.pathname==='/api/login') {
        return res.end(JSON.stringify({ok:true,data:await auth.login(params)}))
      }
      const user=auth.get(req.headers.authorization?.match(/^Bearer ([^ ]+)$/)?.[1])
      assert(user,'登录身份无效',401)
      if(gateway && params && ['/api/payment/query','/api/payment/create'].includes(url.pathname)) {
        const data=await gateway[url.pathname.split('/').pop()](user,params)
        return res.end(JSON.stringify({ok:true,data}))
      }
      if(wechat && params) requireSettlement(user.role,url.pathname,params)
      const reply=handle(db,req,{...user,now:new Date().toISOString()},url,params)
      res.end(JSON.stringify({ok:true,...reply}))
    } catch(error) {
      const status=error.status || (error.constructor===Error && !error.code ? 400:500)
      if(status===500) console.error(error)
      res.statusCode=status
      res.end(JSON.stringify({ok:false,error:status===500?'服务异常，请稍后再试':error.message}))
    }
  })
  server.on('close',()=>db.close())
  return server
}
if(require.main===module) {
  const mode=process.env.PMS_MODE||'demo'
  assert(['demo','wechat'].includes(mode),'PMS_MODE 必须是 demo 或 wechat')
  const wechat=mode==='wechat'?wxConfig(process.env):null
  const file=resolve(process.env.PMS_DB||(wechat?'.data/wechat.sqlite':'.data/property.sqlite'))
  const channelKeys=JSON.parse(process.env.PMS_CHANNEL_KEYS||'{}')
  const seed=wechat?propertySeed:process.env.PMS_EMPTY==='1'?createState:demoState
  const providers=wechat?paymentProviders(process.env):{}
  const server=createServer({file,seed,wechat,channelKeys,providers})
  server.listen(Number(process.env.PORT||3789),'127.0.0.1',()=>{
    console.log('栖湖山居 PMS '+version+'  http://127.0.0.1:'+server.address().port+'  '+mode)
  })
  for(const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>server.close())
}
module.exports={createServer}
