const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')
const qr = require('../../lib/qr')

const ICON = { cash: 'cash', wechat: 'chat', alipay: 'wallet', qr: 'qr', balance: 'wallet', points: 'star', credit: 'building' }
const GATE = { wechat: '微信支付', alipay: '支付宝' }
const round = n => Math.round(n * 100) / 100

page({
  data: { method: '', companyId: '', couponId: '', q: null, qerr: '', done: null, code: '', paying: false, checking: false },
  onLoad() {
    wx.setNavigationBarTitle({ title: store.role === 'guest' ? '付款' : '收银台' })
    if (!store.demo) store.loadHealth().then(() => this.update(), () => {})
  },
  onShow() { if (this.lock()) this.data.code ? this.poll() : this.check(true) },
  onHide() { this.stop() },
  onUnload() { this.stop() },
  order() { return store.data && store.data.orders.find(x => x.id === this.q.id) },
  lock() { const o = this.order(); return o && o.paymentStatus === 'unpaid' ? o.pendingPayment : null },
  render(s) {
    const o = s.orders.find(x => x.id === this.q.id)
    if (!o) return { o: null }
    const guest = s.role === 'guest', d = this.data
    const c = s.customers.find(x => x.id === o.customerId)
    const lv = c && s.memberLevels.find(l => l.level === c.level)
    const list = []
    const on = p => store.health.providers.includes(p)
    if (!guest) list.push({ id: 'cash', name: '现金', desc: '当面收取后记账' })
    if (store.demo) {
      list.push({ id: 'wechat', name: '微信', desc: '模拟收款，仅记账' }, { id: 'alipay', name: '支付宝', desc: '模拟收款，仅记账' })
      if (!guest) list.push({ id: 'qr', name: '收款码', desc: '模拟收款，仅记账' })
    } else {
      // 正式通道：微信由住客本人发起，支付宝由前台出示收款码
      if (guest && on('wechat')) list.push({ id: 'wechat', name: '微信支付', desc: '调起微信付款', gate: true })
      if (!guest && on('alipay')) list.push({ id: 'alipay', name: '支付宝收款码', desc: '出示给客人扫码', gate: true })
    }
    if (c && c.level) {
      list.push({ id: 'balance', name: '会员余额', desc: '可用 ' + f.yuan(c.balance) + (o.kind !== 'stay' && c.discount < 1 ? '，享' + lv.name + f.zhe(c.discount) : '') })
      list.push({ id: 'points', name: '积分', desc: '现有 ' + c.points + ' 分，100 分抵 1 元' })
    }
    if (!guest) list.push({ id: 'credit', name: '企业挂账', desc: '先签单，日后统一结算' })
    list.forEach(x => { x.icon = ICON[x.id] })
    const rich = guest && c && c.level && c.balance >= o.total
    const method = list.some(x => x.id === d.method) ? d.method : rich ? 'balance' : list.length ? list[0].id : ''
    // 用券门槛按会员卡折后金额判断，与服务端一致
    const base = method === 'balance' && o.kind !== 'stay' && c ? round(o.total * c.discount) : o.total
    const day = o.kind === 'stay' ? o.checkIn : s.today
    const coupons = (s.coupons || []).filter(x => o.customerId && x.customerId === o.customerId && !x.usedOrderId && day >= x.start && day <= x.end && (!x.reservedFor || x.reservedFor === o.id))
      .map(x => ({ id: x.id, name: x.name, face: x.type === 'cash' ? f.yuan(x.value) : f.zhe(x.value), off: base < x.minSpend, why: x.minSpend ? '满 ' + f.yuan(x.minSpend) + ' 可用' : '无门槛' }))
    const co = s.companies.filter(x => !o.companyId || x.id === o.companyId).map(x => ({ id: x.id, name: x.name, left: f.yuan(x.limit - x.receivable) }))
    const pend = o.paymentStatus === 'unpaid' ? o.pendingPayment : null
    const out = {
      guest, list, method, coupons, companies: co, offline: !list.length,
      companyId: d.companyId || (co.length === 1 ? co[0].id : ''),
      couponId: coupons.some(x => x.id === d.couponId && !x.off) ? d.couponId : '',
      o: { id: o.id, title: o.title, total: f.yuan(o.total), who: o.guest, kind: f.KIND[o.kind], unpaid: o.paymentStatus === 'unpaid' && o.status !== 'cancelled' && !o.roomOrderId, payText: f.PAY[o.paymentStatus] },
      pend: pend ? { due: f.yuan(pend.due), name: GATE[pend.method] || pend.method, at: f.stamp(pend.createdAt), can: pend.method === (guest ? 'wechat' : 'alipay') } : null
    }
    if (!pend && d.code) out.code = ''
    if (out.o.unpaid && !pend && !d.done) this.plan(Object.assign({}, d, out))
    return out
  },
  params(d) {
    const p = { orderId: this.q.id, method: d.method }
    if (d.method === 'credit') p.companyId = d.companyId
    else if (d.couponId) p.couponId = d.couponId
    return p
  },
  plan(d) {
    if (!d.method) return
    if (d.method === 'credit' && !d.companyId) { this._sig = ''; this.setData({ q: null, qerr: '请选择签单企业' }); return }
    const p = this.params(d), sig = JSON.stringify(p) + d.o.total
    if (sig === this._sig) return
    this._sig = sig
    this.setData({ q: null, qerr: '' })
    store.act('order.quote', p).then(q => {
      if (sig !== this._sig) return
      const gate = (d.list.find(x => x.id === d.method) || {}).gate
      if (gate && !(q.due > 0)) return this.setData({ qerr: '抵扣后无需付款，请换会员余额或到前台结清' })
      this.due = q.due
      this.setData({ q: { due: f.yuan(q.due), off: q.discount ? f.yuan(q.discount) : '', points: q.pointsUsed } })
    }, e => sig === this._sig && this.setData({ qerr: e.message }))
  },
  pick(e) { this._sig = ''; this.setData({ method: e.currentTarget.dataset.v }); this.update() },
  pickCo(e) { this.setData({ companyId: e.currentTarget.dataset.v }); this.update() },
  pickCoupon(e) {
    const { v, off } = e.currentTarget.dataset
    if (off) return
    this.setData({ couponId: this.data.couponId === v ? '' : v })
    this.update()
  },
  submit() {
    const d = this.data
    if (!d.q || d.busy || d.paying) return
    const m = d.method
    if ((d.list.find(x => x.id === m) || {}).gate) return this.launch(Object.assign(this.params(d), { expectedDue: this.due }))
    this._sig = 'paying'
    this.setData({ paying: true })
    this.act('order.pay', Object.assign(this.params(d), { expectedDue: this.due })).then(o => {
      this.setData({ paying: false })
      if (!o) { this._sig = ''; return this.update() }
      this.finish(o, { due: d.q.due, method: f.METHOD[m], credit: m === 'credit', sim: ['wechat', 'alipay', 'qr'].includes(m), points: d.q.points })
    })
  },
  finish(o, x) {
    this.stop()
    this.setData({ code: '', done: Object.assign({ stay: o.kind === 'stay', status: o.status, hasCode: !!o.code && o.status === 'reserved' }, x) })
  },

  // 正式支付：发起不等于成功，一律以查单结果为准
  launch(p) {
    if (this.data.paying) return
    this.setData({ paying: true })
    store.post('/api/payment/create', p).then(r => {
      this.setData({ paying: false })
      store.refresh().catch(() => {})
      if (r.payment) {
        wx.requestPayment(Object.assign({}, r.payment, {
          success: () => this.poll(),
          fail: e => { if (!/cancel/.test((e && e.errMsg) || '')) wx.showToast({ title: '没能调起微信支付，请重试', icon: 'none' }); this.check(true) }
        }))
      } else if (r.qrCode) {
        this.setData({ code: qr(r.qrCode) })
        this.poll()
      }
    }, e => {
      this.setData({ paying: false })
      wx.showToast({ title: e.message, icon: 'none', duration: 3000 })
      store.refresh().catch(() => {}) // 单子可能已锁定，刷新后进入待确认
    })
  },
  resume() {
    const k = this.lock()
    if (!k) return
    this.launch(Object.assign({ orderId: this.q.id, method: k.method, expectedDue: k.due }, k.couponId ? { couponId: k.couponId } : {}))
  },
  check(quiet) {
    const k = this.lock()
    if (!k || this._asking) return Promise.resolve('')
    this._asking = true
    if (quiet !== true) this.setData({ checking: true })
    const end = () => { this._asking = false; this.setData({ checking: false }) }
    return store.post('/api/payment/query', { orderId: this.q.id }).then(r => {
      end()
      if (r.status === 'pending') {
        if (quiet !== true) wx.showToast({ title: '平台还没确认到账，稍后再查', icon: 'none' })
        return r.status
      }
      this.stop()
      return store.refresh().catch(() => {}).then(() => {
        if (r.status === 'paid') this.finish(this.order(), { due: f.yuan(k.due), method: GATE[k.method] })
        else { this._sig = ''; this.setData({ code: '' }); this.update(); wx.showToast({ title: '这次支付已关闭，可以重新付款', icon: 'none' }) }
        return r.status
      })
    }, e => { end(); if (quiet !== true) wx.showToast({ title: e.message, icon: 'none', duration: 3000 }) })
  },
  poll() {
    this.stop()
    let n = 0
    const step = () => {
      this._t = setTimeout(() => this.check(true).then(st => { if (this._t && st !== 'paid' && st !== 'closed' && ++n < 60) step() }), n ? 3000 : 800)
    }
    step()
  },
  stop() { clearTimeout(this._t); this._t = null },

  toOrder() {
    const ps = getCurrentPages()
    const prev = ps[ps.length - 2]
    if (prev && prev.route === 'pages/order/index' && prev.q && prev.q.id === this.q.id) return wx.navigateBack()
    wx.redirectTo({ url: '/pages/order/index?id=' + this.q.id })
  },
  home() { wx.reLaunch({ url: store.role === 'guest' ? '/pages/guest/index' : '/pages/staff/index' }) }
})
