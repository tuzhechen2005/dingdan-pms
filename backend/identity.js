'use strict'
const {randomBytes,createHash}=require('node:crypto')
const {assert}=require('./common')
const {createState}=require('./core')

function propertySeed() {
  const s=createState()
  // A new property gets the catalogue, not demo guests or example balances.
  for(const k of ['customers','companies','distributors','vouchers','coupons','cleaners']) s[k]=[]
  return s
}

function wxConfig(env) {
  const {WX_APP_ID:appid,WX_APP_SECRET:secret}=env
  assert(appid&&secret,'需配置 WX_APP_ID、WX_APP_SECRET')
  const staff=(env.WX_STAFF_OPENIDS||'').split(',').map(x=>x.trim()).filter(Boolean)
  async function exchange(code) {
    const query=new URLSearchParams({appid,secret,js_code:code,grant_type:'authorization_code'})
    let reply
    try {
      const res=await fetch('https://api.weixin.qq.com/sns/jscode2session?'+query,
        {signal:AbortSignal.timeout(8000),redirect:'error'})
      if(res.ok) reply=await res.json()
    } catch { /* Never include the request URL or platform response in diagnostics. */ }
    assert(reply,'微信登录服务暂不可用',502)
    return !reply.errcode && reply.openid
  }
  return {appId:appid,staff,exchange}
}
function identityHash(appId,openid) {
  return createHash('sha256').update(appId+'|'+openid).digest('hex')
}
function sessionManager(db,{appId='',exchange,staff=[]}) {
  const sessions=new Map()
  async function login({code,role='guest'}) {
    assert(['staff','guest'].includes(role)&&typeof code==='string'&&code.trim()&&code.length<=512,'登录参数无效')
    const openid=await exchange(code)
    assert(typeof openid==='string'&&openid,'微信登录凭证无效，请重试',401)
    const actor={role,customerId:null}
    if(role==='staff') {
      assert(staff.includes(openid),'当前账号未获员工授权',403)
    } else {
      const hash=identityHash(appId,openid)
      actor.customerId='wx_'+hash.slice(0,32)
      if(!db.read().customers.some(c=>c.id===actor.customerId)) {
        db.write({key:'account:'+hash,hash},s=>{
          s.customers.push({id:actor.customerId,name:'微信住客',phone:'',level:0,tags:[],
            discount:1,cardNo:'',balance:0,points:0,spent:0})
        })
      }
    }
    const token=randomBytes(32).toString('base64url')
    const expiresAt=Date.now()+2*3600*1000
    for(const [k,v] of sessions) if(v.expiresAt<=Date.now()) sessions.delete(k)
    sessions.set(token,{actor:{...actor,openid},expiresAt})
    return {token,expiresAt,...actor}
  }
  function get(token) {
    const s=sessions.get(token)
    return s && s.expiresAt>Date.now()?s.actor:null
  }
  return {login,get}
}
function requireSettlement(role,path,p) {
  if(path==='/api/actions/order.pay' && ['wechat','qr','alipay'].includes(p.method)) {
    assert(false,'尚未配置代收平台，请到前台付款',403)
  }
  if(role==='guest'&&['/api/actions/recharge','/api/actions/issueVoucher'].includes(path)) {
    assert(false,'请前往前台完成付款后办理',403)
  }
}
module.exports={wxConfig,propertySeed,sessionManager,requireSettlement,identityHash}
