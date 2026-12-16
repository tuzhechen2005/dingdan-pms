const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')
const od = require('../../lib/orders')

const TITLE = { dining: '餐单', shop: '山居小铺', activity: '体验', venue: '场地', package: '套餐' }
let key = 1
const cents = n => Math.round(n * 100)

page({
  data: { kind: 'dining', step: 'menu', cart: [], source: '', table: '', date: '', start: '', minutes: 60, f: { guest: '', phone: '', note: '' }, zhe: '', direct: false, pid: '', roomOrderId: '', customerId: '', soldOut: false },
  onLoad(q) {
    const guest = store.role === 'guest'
    const d = { kind: q.kind || 'dining', roomOrderId: q.roomOrderId || '', customerId: q.customerId || '', pid: q.pid || '', edit: q.edit || '' }
    d.source = q.source || (guest ? (d.kind === 'dining' ? 'reserve' : 'online') : 'front')
    d.table = q.table ? decodeURIComponent(q.table) : ''
    d.fixed = !!(q.source && q.table)
    d.direct = !!q.roomOrderId
    this.setData(d)
    wx.setNavigationBarTitle({ title: q.edit ? '退换菜' : TITLE[d.kind] })
  },
  render(s) {
    const d = this.data, guest = s.role === 'guest'
    const service = d.kind === 'activity' || d.kind === 'venue'
    const out = { guest, service, today: s.today, date: d.date || s.today }
    if (!this._init) {
      this._init = true
      if (d.edit) {
        const o = s.orders.find(x => x.id === d.edit)
        if (o) {
          const isStd = i => { const p = s.products.find(x => x.id === i.productId); return p && p.price === i.price && p.discount === i.discount && !i.gift }
          out.cart = o.items.map(i => Object.assign({ key: key++, productId: i.productId, quantity: i.quantity }, isStd(i) ? {} : { price: i.price, gift: i.gift, discount: i.discount }))
          out.zhe = o.discount < 1 ? String(Math.round(o.discount * 1000) / 100) : ''
          out.step = 'cart'
          this.before = o.total
        }
      }
      if (guest && s.customers[0]) out.f = Object.assign({}, d.f, { guest: s.customers[0].name, phone: s.customers[0].phone })
      const h = f.hour()
      out.start = d.start || (h < 22 ? String(Math.max(9, h + 1)).padStart(2, '0') + ':00' : '10:00')
      if (h >= 22 && !d.date) out.date = f.addDays(s.today, 1)
    }
    const cart = out.cart || d.cart
    const room = d.roomOrderId && s.orders.find(o => o.id === d.roomOrderId)
    out.roomShut = !!d.roomOrderId && !(room && od.canCharge(room))
    out.roomText = room ? room.roomNames.join('、') + ' 房 · ' + room.guest : ''
    out.kinds = d.roomOrderId && !d.edit ? Object.keys(TITLE).map(k => ({ value: k, label: f.KIND[k] })) : []
    const list = s.products.filter(p => p.kind === d.kind)
    out.list = list.map(p => {
      const mine = cart.filter(l => l.productId === p.id)
      return {
        id: p.id, name: p.name, desc: p.description || '', unit: p.unit, price: f.yuan(p.price * p.discount), origin: p.discount < 1 ? f.yuan(p.price) : '', off: f.zhe(p.discount),
        out: p.soldOut || (p.kind === 'shop' && p.stock <= 0), outText: p.soldOut ? '今日沽清' : '已售完', low: p.kind === 'shop' && p.stock > 0 && p.stock <= 5 ? '仅剩 ' + p.stock + p.unit : '',
        weighted: !!p.weighted, hour: p.billing === 'hour', n: Math.round(mine.reduce((a, l) => a + l.quantity, 0) * 1000) / 1000
      }
    }).sort((a, b) => a.out - b.out)
    if (service) Object.assign(out, this.slot(s, d, out, list))
    else {
      let sum = 0
      out.lines = cart.map(l => {
        const p = s.products.find(x => x.id === l.productId)
        const price = l.price !== undefined ? l.price : p.price
        const dis = l.discount !== undefined ? l.discount : p.discount
        const amt = l.gift ? 0 : Math.round(cents(price) * l.quantity * dis) / 100
        sum += amt
        return { key: l.key, name: p.name, unit: p.unit, qty: l.quantity, weighted: !!p.weighted, price: f.yuan(price) + '/' + p.unit, amount: f.yuan(amt), tags: [l.gift ? '赠送' : '', !l.gift ? f.zhe(dis) : '', l.price !== undefined && l.price !== p.price ? '时价' : ''].filter(Boolean) }
      })
      const z = Number(out.zhe !== undefined ? out.zhe : d.zhe) || 10
      const total = Math.round(cents(sum) * Math.min(10, z) / 10) / 100
      out.total = f.yuan(total)
      out.sum = z < 10 ? f.yuan(sum) : ''
      out.count = cart.length
      out.diff = d.edit && this.before !== undefined ? f.yuan(total - this.before) : ''
      out.diffUp = total > this.before
    }
    const opts = []
    if (d.kind === 'dining') {
      if (guest) opts.push(['table', '送到桌'], ['reserve', '预约用餐'], ['qr', '前台取餐'])
      else opts.push(['front', '堂食'], ['table', '桌号'], ['reserve', '预约'], ['qr', '统一码'])
    }
    out.sources = opts.map(([value, label]) => ({ value, label }))
    return out
  },
  // 场地、娱乐：展示当日已占用时段
  slot(s, d, o, list) {
    const p = list.find(x => x.id === d.pid) || null
    if (!p) return { p: null }
    const timed = p.billing === 'hour' || p.kind === 'venue'
    const start = o.start || d.start
    const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
    const taken = timed ? s.orders.filter(x => x.status !== 'cancelled' && x.date === o.date && x.minutes && x.items && x.items[0].productId === p.id).map(x => ({ id: x.id, a: mins(x.start), b: mins(x.start) + x.minutes, text: x.start + ' 起 ' + x.minutes + ' 分钟' })) : []
    const from = mins(start), to = from + d.minutes
    const pct = m => Math.round(Math.max(0, Math.min(960, m - 480)) / 960 * 1000) / 10 // 08:00–24:00
    const clash = timed && !d.direct && taken.some(t => t.a < to && from < t.b)
    const qty = timed ? 1 : Math.max(1, d.qty || 1)
    const est = p.billing === 'hour' ? p.price * p.discount * d.minutes / 60 : p.price * p.discount * qty
    return {
      p: { id: p.id, name: p.name, desc: p.description, unit: p.unit, price: f.yuan(p.price * p.discount), hour: p.billing === 'hour' }, timed, qty,
      taken: taken.map(t => ({ id: t.id, text: t.text, l: pct(t.a), w: pct(t.b) - pct(t.a) })), mineL: pct(from), mineW: pct(to) - pct(from), clash,
      durs: [60, 90, 120, 180].map(m => ({ m, t: m % 60 ? m / 60 + ' 小时' : m / 60 + ' 小时' })), dateText: f.md(o.date) + ' ' + f.week(o.date),
      endText: to > 1440 ? '' : String(Math.floor(to / 60)).padStart(2, '0') + ':' + String(to % 60).padStart(2, '0'), over: timed && !d.direct && to > 1440, total: f.yuan(est)
    }
  },
  pickKind(e) {
    if (this.data.cart.length) return wx.showToast({ title: '先提交或清空当前这单', icon: 'none' })
    this.setData({ kind: e.currentTarget.dataset.v, pid: '' })
    this.update()
  },
  add(e) {
    const { id, d } = e.currentTarget.dataset
    const p = store.data.products.find(x => x.id === id)
    const cart = this.data.cart.slice()
    const i = cart.findIndex(l => l.productId === id && l.price === undefined && !l.gift && l.discount === undefined)
    if (Number(d) < 0) {
      const j = i >= 0 ? i : cart.map(l => l.productId).lastIndexOf(id)
      if (j < 0) return
      if (p.weighted || cart[j].quantity <= 1) cart.splice(j, 1)
      else cart[j] = Object.assign({}, cart[j], { quantity: cart[j].quantity - 1 })
    } else if (p.weighted) {
      return this.weigh(p)
    } else {
      const n = cart.filter(l => l.productId === id).reduce((a, l) => a + l.quantity, 0)
      if (p.kind === 'shop' && n >= p.stock) return wx.showToast({ title: '库存只有 ' + p.stock + p.unit, icon: 'none' })
      if (i >= 0) cart[i] = Object.assign({}, cart[i], { quantity: cart[i].quantity + 1 })
      else cart.push({ key: key++, productId: id, quantity: 1 })
    }
    this.setData({ cart })
    this.update()
  },
  weigh(p) {
    this.sheet({
      title: p.name, sub: f.yuan(p.price) + '/' + p.unit + '，按实际重量计价', ok: '加入',
      fields: [{ k: 'quantity', label: '重量', type: 'number', unit: p.unit, min: .001, max: 1000 }],
      submit: v => { this.setData({ cart: this.data.cart.concat({ key: key++, productId: p.id, quantity: Math.round(v.quantity * 1000) / 1000 }) }); this.update() }
    })
  },
  editLine(e) {
    const k = e.currentTarget.dataset.key
    const l = this.data.cart.find(x => x.key === k)
    const p = store.data.products.find(x => x.id === l.productId)
    const full = store.role === 'staff' && p.kind === 'dining'
    const put = (key2, next) => { this.setData({ cart: next ? this.data.cart.map(x => x.key === key2 ? next : x) : this.data.cart.filter(x => x.key !== key2) }); this.update() }
    this.sheet({
      title: p.name, sub: '原价 ' + f.yuan(p.price) + '/' + p.unit, ok: '更新',
      fields: [
        p.weighted ? { k: 'quantity', label: '重量', type: 'number', unit: p.unit, min: .001, hint: '填 0 以外的数；要退掉请用列表里的减号' } : { k: 'quantity', label: '数量', type: 'step', min: 0, hint: '减到 0 即退掉这道' },
        full && { k: 'price', label: '时价', type: 'number', unit: '元/' + p.unit, min: .01, show: v => !v.gift },
        full && { k: 'zhe', label: '单品折扣', type: 'number', unit: '折', min: .01, max: 10, show: v => !v.gift, hint: '10 为不打折' },
        full && { k: 'gift', label: '赠送', type: 'switch' }
      ].filter(Boolean),
      values: { quantity: l.quantity, price: l.price !== undefined ? l.price : p.price, zhe: Math.round((l.discount !== undefined ? l.discount : p.discount) * 1000) / 100, gift: !!l.gift },
      submit: v => {
        if (!v.quantity) return put(k, null)
        const n = { key: k, productId: p.id, quantity: v.quantity }
        if (full) {
          if (v.gift) n.gift = true
          else {
            if (v.price !== p.price) n.price = v.price
            const dis = Math.round(v.zhe * 1000) / 10000
            if (dis !== p.discount) n.discount = dis
          }
        }
        put(k, n)
      }
    })
  },
  clear() { this.sheet({ title: '清空这一单？', ok: '清空', danger: true, submit: () => { this.setData({ cart: [], step: 'menu' }); this.update() } }) },
  toCart() { if (this.data.cart.length) { this.setData({ step: 'cart' }); wx.pageScrollTo({ scrollTop: 0, duration: 0 }) } },
  toMenu() { this.setData({ step: 'menu' }) },
  pickSource(e) { this.setData({ source: e.currentTarget.dataset.v }); this.update() },
  input(e) { this.setData({ ['f.' + e.currentTarget.dataset.k]: e.detail.value }) },
  inputTop(e) { this.setData({ [e.currentTarget.dataset.k]: e.detail.value }); this.update() },
  pickP(e) {
    const { id, out } = e.currentTarget.dataset
    if (out) return wx.showToast({ title: '暂不可订', icon: 'none' })
    this.setData({ pid: id, qty: 1 })
    this.update()
    wx.pageScrollTo({ scrollTop: 0, duration: 200 })
  },
  unpick() { this.setData({ pid: '' }); this.update() },
  setMin(e) { this.setData({ minutes: Number(e.currentTarget.dataset.m) }); this.update() },
  stepMin(e) { this.setData({ minutes: Math.max(30, Math.min(960, this.data.minutes + Number(e.currentTarget.dataset.d))) }); this.update() },
  stepQty(e) { this.setData({ qty: Math.max(1, (this.data.qty || 1) + Number(e.currentTarget.dataset.d)) }); this.update() },
  setDirect(e) { this.setData({ direct: e.currentTarget.dataset.v === 1 }); this.update() },
  pickCustomer() {
    wx.navigateTo({ url: '/pages/members/index?pick=1', events: { pick: c => { this.setData({ customerId: c.id, 'f.guest': c.name, 'f.phone': c.phone }); this.update() } } })
  },
  submit() {
    const d = this.data, guest = d.guest
    const say = t => wx.showToast({ title: t, icon: 'none' })
    if (d.edit) {
      if (!d.cart.length) return say('整单退掉请回订单里操作')
      const z = d.zhe === '' ? 10 : Number(d.zhe)
      if (!(z > 0 && z <= 10)) return say('折扣填 0 到 10 之间')
      return this.act('trade.edit', { orderId: d.edit, items: d.cart.map(this.clean), discount: Math.round(z * 1000) / 10000 }, '已更新菜品').then(o => o && wx.navigateBack())
    }
    if (d.roomShut) return say('这间房的账已结清、签单或正在支付，不能再记消费')
    const p = { kind: d.kind }
    if (d.f.guest.trim()) p.guest = d.f.guest.trim()
    if (d.f.phone.trim()) p.phone = d.f.phone.trim()
    if (d.f.note.trim()) p.note = d.f.note.trim()
    if (d.customerId && !guest) p.customerId = d.customerId
    if (d.roomOrderId) p.roomOrderId = d.roomOrderId
    if (d.service) {
      if (!d.p) return
      if (d.clash) return say('这个时段已被占用')
      if (d.over) return say('需在当天 24 点前结束')
      p.items = [{ productId: d.p.id, quantity: d.timed ? 1 : d.qty }]
      p.source = guest ? 'online' : d.direct ? 'front' : 'reserve'
      if (d.direct && !guest) p.direct = true
      else { p.date = d.date; if (d.timed) p.start = d.start }
      if (d.timed) p.minutes = d.minutes
    } else {
      if (!d.cart.length) return
      p.items = d.cart.map(this.clean)
      p.source = d.kind === 'dining' ? d.source : guest ? 'online' : 'front'
      if (d.kind === 'dining') {
        if (d.source === 'table') { if (!d.table.trim()) return say('请填写桌号'); p.table = d.table.trim() }
        if (d.source === 'reserve') { p.date = d.date; p.start = d.start }
        if (!guest && d.zhe !== '') {
          const z = Number(d.zhe)
          if (!(z > 0 && z <= 10)) return say('折扣填 0 到 10 之间')
          p.discount = Math.round(z * 1000) / 10000
        }
      }
      if (d.kind === 'package' && d.direct && !guest) p.direct = true
    }
    this.act('trade.create', p).then(o => {
      if (!o) return
      if (d.roomOrderId) { wx.showToast({ title: '已记入房账', icon: 'none' }); return wx.navigateBack() }
      const payNow = o.paymentStatus === 'unpaid' && (guest || d.kind !== 'dining')
      wx.redirectTo({ url: (payNow ? '/pages/cashier/index?id=' : '/pages/order/index?new=1&id=') + o.id })
    })
  },
  clean(l) {
    const { key: _, ...x } = l
    return x
  }
})
