// 全店唯一的数据源：服务端返回什么就展示什么，本地不保存业务数据。
const cfg = require('./config')

const store = {
  data: null, // 当前角色的最新视图
  error: '',
  role: 'staff', // staff | guest
  who: 'staff', // 演示身份：staff | guest | new
  demo: cfg.MODE !== 'wechat',
  base: cfg.BASE,
  at: 0
}
const subs = new Set()
const pendingKeys = {} // 网络中断后重试同一动作时沿用幂等键，避免重复下单
let epoch = 0
let inflight = null

function emit() {
  Array.from(subs).forEach(fn => fn(store.data))
}

// 正式模式的登录态只放内存，随服务端两小时过期；失效后重新登录
let session = null
let signing = null
function login() {
  const e = epoch
  if (signing) return signing
  const p = new Promise((resolve, reject) => wx.login({
    success: r => r.code ? resolve(r.code) : reject(new Error('微信登录没有完成，请重试')),
    fail: () => reject(new Error('微信登录没有完成，请重试'))
  })).then(code => send('POST', '/api/login', { code, role: store.role })).then(b => {
    if (e !== epoch) throw new Error('身份已切换，请重试')
    session = b.data
    return session.token
  })
  signing = p
  const done = () => { if (signing === p) signing = null }
  p.then(done, done)
  return p
}
function token() {
  if (store.demo) return Promise.resolve(cfg.TOKENS[store.who])
  if (session && new Date(session.expiresAt).getTime() - Date.now() > 30000) return Promise.resolve(session.token)
  return login()
}
function request(method, path, body, headers) {
  const once = t => send(method, path, body, Object.assign({ Authorization: 'Bearer ' + t }, headers))
  return token().then(once).catch(err => {
    if (store.demo || err.status !== 401 || path === '/api/login') throw err
    session = null
    return token().then(once)
  })
}

function send(method, path, body, headers) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: store.base + path,
      method,
      data: body,
      timeout: cfg.TIMEOUT,
      header: Object.assign({
        'content-type': 'application/json'
      }, headers),
      success(res) {
        const b = res.data
        if (b && b.ok) return resolve(b)
        const err = new Error((b && b.error) || '服务返回异常（' + res.statusCode + '）')
        err.status = res.statusCode
        err.definite = res.statusCode >= 400 && res.statusCode < 500
        reject(err)
      },
      fail() {
        reject(new Error('连不上门店服务，请检查网络或服务地址'))
      }
    })
  })
}

// 丢弃旧角色的响应，以及比当前更早的版本
function accept(e, data) {
  if (e !== epoch || !data) return
  if (store.data && data.revision < store.data.revision) return
  store.data = data
  store.error = ''
  store.at = Date.now()
  emit()
}

store.refresh = function () {
  if (inflight) return inflight
  const e = epoch
  const p = request('GET', '/api/state').then(
    b => accept(e, b.data),
    err => {
      if (e !== epoch) return
      store.error = err.message
      emit()
      throw err
    }
  )
  inflight = p
  const done = () => { if (inflight === p) inflight = null }
  p.then(done, done)
  return p
}

store.act = function (name, params) {
  const e = epoch
  const sig = store.who + name + JSON.stringify(params || {})
  const key = pendingKeys[sig] || (pendingKeys[sig] = Date.now().toString(36) + Math.random().toString(36).slice(2, 10))
  return request('POST', '/api/actions/' + name, params || {}, { 'Idempotency-Key': key }).then(b => {
    delete pendingKeys[sig]
    accept(e, b.data)
    return b.result
  }, err => {
    if (err.definite) delete pendingKeys[sig]
    throw err
  })
}

// 支付网关等非动作接口，返回 data
store.post = (path, body) => request('POST', path, body).then(b => b.data)

// 正式模式下已开通的支付通道，取自 /api/health
store.health = { base: '', providers: [] }
store.loadHealth = function () {
  if (store.health.base === store.base) return Promise.resolve(store.health)
  const base = store.base
  return send('GET', '/api/health').then(b => (store.health = { base, mode: b.mode, providers: b.providers || [] }))
}

store.get = path => request('GET', path).then(b => b.data)

store.subscribe = function (fn) {
  subs.add(fn)
  return () => subs.delete(fn)
}

function reset() {
  epoch++
  session = null
  signing = null
  inflight = null
  store.data = null
  store.error = ''
  store.at = 0
}

// who: staff | guest | new（演示模式下的未入会住客）
store.setRole = function (who) {
  if (who === store.who) return
  store.who = who
  store.role = who === 'staff' ? 'staff' : 'guest'
  wx.setStorageSync('role', who)
  reset()
}

store.setBase = function (base) {
  if (!store.demo) return
  store.base = base.replace(/\/+$/, '')
  wx.setStorageSync('base', store.base)
  reset()
}

store.init = function () {
  // 正式模式默认从住客端进入，员工需在名单内
  const who = wx.getStorageSync('role')
  store.who = store.demo ? (cfg.TOKENS[who] ? who : 'staff') : (who === 'staff' ? 'staff' : 'guest')
  store.role = store.who === 'staff' ? 'staff' : 'guest'
  store.base = (store.demo && wx.getStorageSync('base')) || cfg.BASE // 正式模式只用发布时的地址
}

module.exports = store
