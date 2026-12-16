'use strict'
// Exercise an exact copy of the WeChat project with a fresh in-memory store.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {once}=require('node:events')
const {spawnSync}=require('node:child_process')
const {setTimeout:sleep}=require('node:timers/promises')
const automator=require('miniprogram-automator')
const {createServer}=require('../backend/server')
const {demoState}=require('../backend/actions')
const app=require('../miniprogram/app.json')
const outRoot=path.resolve(process.env.WX_ARTIFACTS || 'artifacts/wechat')
let out
const cliPath=[process.env.WX_CLI,...['/Applications',path.join(os.homedir(),'Applications')]
  .map(dir=>path.join(dir,'wechatwebdevtools.app/Contents/MacOS/cli'))].find(p=>p&&fs.existsSync(p))
const base='http://127.0.0.1:3789/api'
const events=[]
let mini
async function until(fn,name,ms=9000) {
  const end=Date.now()+ms
  let last
  while(Date.now()<end) {
    try {const result=await fn(); if(result) return result}
    catch(e){last=e.message}
    await sleep(180)
  }
  throw Error(name+' 超时 '+(last||''))
}
async function read(){
  const res=await fetch(base+'/state',{headers:{Authorization:'Bearer demo-staff'}})
  assert(res.ok)
  return (await res.json()).data
}
async function at(name){
  const pg=await until(async()=>{
    const p=await mini.currentPage()
    return p && p.path==='pages/'+name+'/index' && await p.data('load')==='ok' && p
  },'等待页面 '+name)
  await sleep(250)
  events.push({route:pg.path})
  return pg
}
async function shot(name) {
  await sleep(380)
  await mini.screenshot({path:path.join(out,name+'.png')})
  events.push({screen:name,path:(await mini.currentPage()).path})
  console.log('微信页面',name)
}
const element=(scope,sel)=>until(()=>scope.$(sel),sel)
async function tap(scope,sel,withText) {
  const el=await until(async()=>{
    if(!withText) return scope.$(sel)
    for(const item of await scope.$$(sel)) if((await item.text()).includes(withText)) return item
  },'点击 '+sel+' '+(withText||''))
  await el.tap()
  await sleep(250)
}
async function sheet(p) {
  const dialog=await element(p,'#sheet')
  await tap(dialog,'.ft .btn')
}
async function checkTab(p,tab,label){
  if(label) await tap(p,'.tab',label)
  await until(async()=> await p.data('tab')===tab,'选中 '+tab)
  await element(p,'wx-tab-'+tab)
  events.push({page:p.path,tab})
}
async function visit(name,params=''){
  // Wait for this page's load state instead of a fixed three seconds on every route.
  await mini.callWxMethod('reLaunch',{url:'/pages/'+name+'/index'+params})
  return at(name)
}
async function journey(){
  const home=await at('staff')
  await checkTab(home,'rooms')
  const rooms=await element(home,'wx-tab-rooms')
  await until(async()=> (await rooms.$$('.tile')).length===8,'8 间客房')
  await shot('01-staff')
  const seg=await element(rooms,'wx-seg')
  await tap(seg,'.seg-i','日历')
  await until(async()=> (await rooms.$$('.c-r0')).length===8,'日历房态')
  await shot('01-calendar')
  await tap(seg,'.seg-i','单日')
  await tap(rooms,'.hd .btn')
  let p=await at('booking')
  await tap(p,'.rm','101')
  const input=await p.$$('input')
  await input[0].input('验收小溪')
  await input[1].input('13900000811')
  await until(async()=> (await p.data('f.phone'))==='13900000811','联系人输入')
  await until(()=>p.data('quote.total'),'房价试算')
  await shot('02-reserve')
  await tap(p,'.bar .btn')
  p=await at('order')
  const booking=await until(async()=> (await read()).orders.find(o=>o.guest==='验收小溪'),'服务端预订读回')
  assert.equal(booking.total,468)
  const linked=async()=> (await read()).orders.find(o=>o.id===booking.id)
  await tap(p,'.bar .btn','办理入住')
  await sheet(p)
  await until(async()=> (await linked()).status==='active','入住读回')
  await shot('03-stay')
  await tap(p,'.acts .btn','记消费')
  p=await at('pos')
  await shot('03-pos')
  await tap(p,'.step-b.solid')
  await tap(p,'.bar .btn','选好了')
  await tap(p,'.bar .btn','记入房账')
  p=await at('order')
  await until(async()=> (await linked()).total===596,'挂房合计 596 元')
  await tap(p,'.bar .btn','收款')
  p=await at('cashier')
  await tap(p,'.li','现金')
  await until(async()=> (await p.data('method'))==='cash'&&await p.data('q.due'),'现金试算')
  await shot('04-checkout')
  await tap(p,'.bar .btn')
  await until(async()=> (await linked()).paid===596,'收款读回')
  await tap(p,'.ok-b .btn','退房')
  p=await at('order')
  const receipts=await until(async()=>{
    const rows=await p.data('pays')
    return rows?.length&&rows
  },'订单显示收款记录')
  assert.equal(receipts.length,1)
  assert.equal(receipts[0].amount,'¥596')
  assert.ok(receipts[0].at)
  await shot('04-paid-order')
  await tap(p,'.bar .btn','办理退房')
  await sheet(p)
  await until(async()=> (await linked()).status==='completed','退房读回')
  assert.equal((await read()).rooms.find(r=>r.id==='r101').status,'dirty')
  p=await visit('housekeeping')
  await tap(p,'.btn','派单')
  await sheet(p)
  const i=await until(async()=>{const a=await p.data('doing');const k=a.findIndex(t=>t.roomId==='r101');return k>=0&&{k}},'派单')
  await sleep(380)
  const done=[]
  for(const b of await p.$$('.btn')) if((await b.text()).includes('完工')) done.push(b)
  await done[i.k].tap()
  await until(async()=> (await read()).rooms.find(r=>r.id==='r101').status==='clean','完工读回')
  await shot('05-clean')
  const s=await read()
  assert.equal(s.payments.filter(a=>a.orderId===booking.id).length,1)
  events.push({room:'101',order:booking.id,paid:(await linked()).paid,afterClean:'clean'})
  console.log('A07 预订、入住、餐饮挂房、现金结账、退房、派单、完工通过')
}
async function tour(){
  const home=await visit('staff')
  for(const [tab,label] of [['orders','订单'],['pos','开单'],['manage','店务']]){
    await checkTab(home,tab,label)
    if(tab!=='manage') await shot('06-staff-'+tab)
  }
  await shot('06-manage')
  const manage=await element(home,'wx-tab-manage')
  await tap(manage,'.gr-i','营业报表')
  const reports=await at('reports')
  await until(async()=> (await reports.data('r.received'))==='¥606','今日实收含初始 10 元')
  const totals=await reports.data('r')
  assert.ok(totals.channelsIn.some(row=>row.name==='前台'&&row.amount==='¥606'))
  assert.ok(totals.other.some(row=>row.name==='未使用预售券'&&row.v==='¥100'))
  events.push({received:totals.received,channel:totals.channelsIn[0].name,voucherOutstanding:'¥100'})
  await shot('07-reports')
  for(const name of ['breakfast','rates','channels','rooms','owners','products','stock','verify','codes',
    'members','member','companies','distribution','audit','logs','scan']){
    const p=await visit(name,name==='member'?'?id=c1':'')
    assert.ok((await p.$$('view')).length>0,name+' 无可见内容')
    await shot('07-'+name)
    console.log('页面就绪',name)
  }
  const settings=await visit('settings')
  await shot('07-settings')
  await tap(settings,'.li','住客')
  let p=await at('guest')
  await checkTab(p,'home')
  await shot('08-guest')
  await checkTab(p,'explore','吃喝玩')
  await shot('09-explore')
  await checkTab(p,'me','我的')
  await shot('09-me')
  const me=await element(p,'wx-tab-me')
  await tap(me,'.card')
  p=await at('wallet')
  await tap(p,'.tk .btn','领取')
  await until(async()=> (await read()).coupons.some(c=>c.customerId==='c1'&&c.templateId==='holiday'),'会员领券')
  await shot('10-wallet')
  await mini.navigateBack()
  p=await at('guest')
  await checkTab(p,'stay','住处')
  await shot('11-guest-stay')
  const stay=await element(p,'wx-tab-stay')
  await tap(stay,'.ty','庭院大床房')
  p=await at('booking')
  await until(async()=> (await p.data('quote.total'))==='¥444.60','住客会员价')
  await shot('11-guest-booking')
  await tap(p,'.bar .btn')
  p=await at('order')
  const b=await until(async()=> (await read()).orders.find(o=>o.status==='reserved'&&o.customerId==='c1'&&o.roomIds?.includes('r101')),'前台读回住客订单')
  assert.equal(b.channel,'微官网')
  assert.equal(b.total,444.6)
  await shot('12-guest-order')
  await tap(p,'.acts .btn','取消预订')
  await sheet(p)
  await until(async()=> (await read()).orders.find(o=>o.id===b.id).status==='cancelled','住客取消读回')
  await shot('13-cancelled')
  events.push({guestOrder:b.id,channel:b.channel,amount:b.total,cancelled:true})
  for(const source of ['table','qr','reserve','online']){
    await mini.reLaunch('/pages/scan/index?source='+source+(source==='table'?'&table=A01':''))
    const pos=await at('pos')
    assert.equal(await pos.data('source'),source)
    if(source==='table')assert.equal(await pos.data('table'),'A01')
    await shot('14-scan-'+source)
    events.push({source})
  }
  const identity=await visit('settings')
  await tap(identity,'.li','新客')
  p=await at('guest')
  await tap(p,'.tab','我的')
  await tap(await element(p,'wx-tab-me'),'.card')
  p=await at('wallet')
  await sheet(p)
  await until(async()=>{
    const s=await read()
    return s.customers.some(c=>c.id==='c2'&&c.level===1)&&s.coupons.some(c=>c.customerId==='c2'&&c.templateId==='welcome')
  },'新客开卡并收到注册券')
  await shot('15-new-member')
  events.push({joined:'c2',coupon:'welcome'})
  const paths=new Set(events.map(x=>x.route).filter(Boolean))
  assert.deepEqual(app.pages.filter(r=>!paths.has(r)),[])
  assert.deepEqual(app.pages.filter(r=>!events.some(x=>x.screen&&x.path===r)),[])
  console.log('入口',paths.size,'页，员工与住客联动、四种扫码参数、新客入会通过')
}
async function run(){
  assert(cliPath,'请配置 WX_CLI 指向微信开发者工具 cli')
  for(const r of app.pages) for(const suffix of ['js','wxml']) assert(fs.existsSync('miniprogram/'+r+'.'+suffix),r+' 尚未落盘')
  fs.mkdirSync(outRoot,{recursive:true})
  out=fs.mkdtempSync(path.join(outRoot,new Date().toISOString().replace(/[:.]/g,'-')+'-'))
  console.log('微信验收输出',out)
  const srv=createServer({seed:demoState})
  srv.listen(3789,'127.0.0.1')
  await once(srv,'listening')
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'dingdan-wx-'))
  const exceptions=[]
  const commit=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).stdout?.trim()||null
  const status=spawnSync('git',['status','--porcelain','--','miniprogram','project.config.json','backend','tests/verify-wx.js'],{encoding:'utf8'})
  const evidence={commit,clean:status.status===0&&!status.stdout,passed:false,events,exceptions}
  try {
    fs.cpSync('miniprogram',path.join(temp,'miniprogram'),{recursive:true})
    fs.copyFileSync('project.config.json',path.join(temp,'project.config.json'))
    const localId='.data/wx-test-appid'
    const appid=process.env.WX_TEST_APPID||(fs.existsSync(localId)&&fs.readFileSync(localId,'utf8').trim())
    const projectConfig=appid?{appid}:{}
    mini=await automator.launch({cliPath,projectPath:temp,projectConfig,port:39681,trustProject:true,timeout:90000})
    mini.on('exception',e=>exceptions.push(e))
    await journey()
    await tour()
    assert.equal(exceptions.length,0,JSON.stringify(exceptions).slice(0,900))
    evidence.passed=true
  } catch(e){
    if(mini) {
      const pg=await mini.currentPage().catch(()=>null)
      console.error('当前页面',pg?.path,pg&&await pg.data('load').catch(()=>null),exceptions.slice(-3))
      await shot('diagnostic').catch(()=>{})
    }
    throw e
  } finally {
    try {
      fs.writeFileSync(path.join(out,'trace.json'),JSON.stringify(evidence,null,2))
    } finally {
      if(mini) await mini.close().catch(()=>mini.disconnect())
      await new Promise(resolve=>srv.close(resolve))
      fs.rmSync(temp,{recursive:true,force:true})
    }
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
