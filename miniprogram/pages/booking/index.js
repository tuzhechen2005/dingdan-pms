const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')
const stay = require('../../lib/stay')
const land = require('../../lib/landscape')

page({
  data: { checkIn: '', checkOut: '', picked: [], building: '', type: '', f: { guest: '', phone: '', group: '', note: '', voucher: '' }, breakfast: 0, customerId: '', companyId: '', channel: '前台', more: false, lost: '', quote: null, qerr: '', quoting: false },
  onLoad(q) {
    const d = { picked: q.rooms ? q.rooms.split(',') : [], type: q.type ? decodeURIComponent(q.type) : '', from: q.from ? decodeURIComponent(q.from) : '', want: Number(q.count || 1) }
    if (q.checkIn) { d.checkIn = q.checkIn; d.checkOut = q.checkOut || f.addDays(q.checkIn, 1) }
    if (q.building) d.building = decodeURIComponent(q.building)
    if (q.customerId) d.customerId = q.customerId
    this.setData(d)
    wx.setNavigationBarTitle({ title: store.role === 'guest' ? '确认预订' : '新建预订' })
  },
  render(s) {
    if (this._sending) return null // 提交成功到跳转之间，不把自己的新单当成冲突
    const d = this.data, guest = s.role === 'guest'
    const checkIn = d.checkIn && d.checkIn >= s.today ? d.checkIn : s.today
    const checkOut = d.checkOut && d.checkOut > checkIn ? d.checkOut : f.addDays(checkIn, 1)
    const n = f.nights(checkIn, checkOut)
    const ch = guest ? '' : d.channel
    const why = {}
    s.rooms.forEach(r => { why[r.id] = stay.blockedWhy(s, r, checkIn, checkOut, ch) })
    let picked = d.picked.filter(id => why[id] === '')
    const out = { guest, checkIn, checkOut, n, in1: f.md(checkIn), in2: f.week(checkIn), out1: f.md(checkOut), out2: f.week(checkOut) }
    if (!this._init) {
      this._init = true
      if (guest) {
        // 从房型进入：自动挑选该房型的空房
        if (d.type && !picked.length) picked = s.rooms.filter(r => r.type === d.type && (!d.from || r.building === d.from) && why[r.id] === '').slice(0, d.want).map(r => r.id)
        const me = s.customers[0]
        if (me) out.f = Object.assign({}, d.f, { guest: me.name, phone: me.phone })
      } else if (d.customerId) {
        const c = s.customers.find(x => x.id === d.customerId)
        if (c) out.f = Object.assign({}, d.f, { guest: c.name, phone: c.phone })
      }
    }
    // 包栋：整栋都可订时才可选
    const names = stay.uniq(s.rooms.map(r => r.building))
    out.buildings = names.map(b => {
      const rs = s.rooms.filter(r => r.building === b)
      const free = rs.filter(r => !why[r.id])
      const all = d.building === b
      return {
        name: b, scene: land.ofBuilding(b), free: free.length, total: rs.length, canAll: free.length === rs.length, all,
        rooms: rs.map(r => ({ id: r.id, name: r.name, type: r.type, why: why[r.id], hint: stay.leaving(s, r, checkIn) ? '待退房' : r.status === 'dirty' && checkIn === s.today ? '待洁' : '', on: all || picked.includes(r.id), price: f.yuan(stay.priceSpan(s, r, checkIn, checkOut) / n) }))
      }
    })
    if (d.building) {
      const b = out.buildings.find(x => x.name === d.building)
      // 整栋有任何一间不可订，就整体作废并要求重选，不退化成散订
      if (!b || !b.canAll) {
        picked = []
        out.building = ''
        out.lost = d.building + '在所选日期' + (guest ? '' : '或渠道') + '已不能包栋，请换个日期，或重新选房'
        out.buildings.forEach(x => { x.all = false; x.rooms.forEach(r => { r.on = false }) })
      } else picked = s.rooms.filter(r => r.building === d.building).map(r => r.id)
    }
    if (guest) {
      // 不同楼可能有同名房型，按楼栋分开选
      out.types = stay.uniq(s.rooms.map(r => r.building + '/' + r.type)).map(key => {
        const rs = s.rooms.filter(r => r.building + '/' + r.type === key), free = rs.filter(r => !why[r.id])
        const mine = rs.filter(r => picked.includes(r.id)).length
        return { key, name: rs[0].type, building: rs[0].building, left: free.length, n: mine, price: f.yuan(free.length ? stay.priceSpan(s, free[0], checkIn, checkOut) / n : rs[0].price) }
      }).filter(t => t.left || t.n)
      out.vouchers = s.vouchers.filter(v => !v.usedOrderId && v.end >= checkIn).map(v => ({ code: v.code, text: f.yuan(v.amount), end: f.md(v.end) }))
    } else {
      const c = s.customers.find(x => x.id === d.customerId)
      out.customer = c ? c.name + (c.level ? ' · ' + (s.memberLevels.find(l => l.level === c.level) || {}).name : ' · 散客') : ''
      const co = s.companies.find(x => x.id === d.companyId)
      out.company = co ? co.name + (co.discount < 1 ? ' · ' + f.zhe(co.discount) : '') : ''
    }
    out.picked = picked
    out.roomNames = s.rooms.filter(r => picked.includes(r.id)).map(r => r.name).join('、')
    // 提示保留到用户重新选房为止
    if (!d.building && d.picked.length > picked.length) out.lost = '有房间在所选日期' + (guest ? '' : '或渠道') + '不可订，已取消选中'
    this.plan(Object.assign({}, d, out))
    return out
  },
  params(d) {
    const p = { checkIn: d.checkIn, checkOut: d.checkOut, breakfast: d.breakfast }
    if (d.building) p.building = d.building
    else p.roomIds = d.picked
    if (store.role === 'staff') {
      p.channel = d.channel
      if (d.customerId) p.customerId = d.customerId
      if (d.companyId) p.companyId = d.companyId
    }
    return p
  },
  // 报价随条件变化向服务端试算；只采用最后一次的结果
  plan(d) {
    if (!d.picked.length) { this._sig = ''; if (this.data.quote || this.data.qerr) this.setData({ quote: null, qerr: '', quoting: false }); return }
    const p = this.params(d), sig = JSON.stringify(p)
    if (sig === this._sig) return
    this._sig = sig
    clearTimeout(this._t)
    this.setData({ quoting: true })
    this._t = setTimeout(() => {
      store.act('room.quote', p).then(q => {
        if (sig !== this._sig) return
        this.setData({ quoting: false, qerr: '', quote: { total: f.yuan(q.roomTotal), origin: q.originalTotal > q.roomTotal ? f.yuan(q.originalTotal) : '', off: f.yuan(q.originalTotal - q.roomTotal) } })
      }, e => {
        if (sig !== this._sig) return
        this._sig = ''
        this.setData({ quoting: false, quote: null, qerr: e.message })
      })
    }, 200)
  },
  dates() {
    const d = this.data
    this.selectComponent('#dates').open({ title: '入住与离店', start: d.checkIn, end: d.checkOut, min: store.data.today, months: 12, done: (a, b) => { this.setData({ checkIn: a, checkOut: b }); this.update() } })
  },
  toggle(e) {
    const { id, why } = e.currentTarget.dataset
    if (why) return wx.showToast({ title: '这几天不可订：' + why, icon: 'none' })
    const p = this.data.picked
    this.setData({ lost: '', building: '', picked: p.includes(id) ? p.filter(x => x !== id) : p.concat(id) })
    this.update()
  },
  whole(e) {
    const b = e.currentTarget.dataset.b
    const on = this.data.building !== b.name
    if (on && !b.canAll) return wx.showToast({ title: '整栋需全部空房，现剩 ' + b.free + ' 间', icon: 'none' })
    this.setData({ lost: '', building: on ? b.name : '', picked: [] })
    this.update()
  },
  typeStep(e) {
    const { t, d } = e.currentTarget.dataset
    const s = store.data, p = this.data.picked
    const rs = s.rooms.filter(r => r.building + '/' + r.type === t)
    let next
    if (Number(d) < 0) {
      const mine = rs.filter(r => p.includes(r.id))
      if (!mine.length) return // 没有可减的，保持包栋不变
      next = p.filter(x => x !== mine[mine.length - 1].id)
    } else {
      const r = rs.find(x => !p.includes(x.id) && !stay.blockedWhy(s, x, this.data.checkIn, this.data.checkOut))
      if (!r) return wx.showToast({ title: '这个房型没有更多空房了', icon: 'none' })
      next = p.concat(r.id)
    }
    this.setData({ lost: '', building: '', picked: next })
    this.update()
  },
  input(e) { this.setData({ ['f.' + e.currentTarget.dataset.k]: e.detail.value }) },
  voucher(e) { const c = e.currentTarget.dataset.c; this.setData({ 'f.voucher': this.data.f.voucher === c ? '' : c }) },
  bf(e) { this.setData({ breakfast: Math.max(0, Math.min(99, this.data.breakfast + Number(e.currentTarget.dataset.d))) }); this.update() },
  toggleMore() { this.setData({ more: !this.data.more }) },
  pickCustomer() {
    wx.navigateTo({
      url: '/pages/members/index?pick=1',
      events: { pick: c => { this.setData({ customerId: c.id, 'f.guest': c.name, 'f.phone': c.phone }); this.update() } }
    })
  },
  clearCustomer() { this.setData({ customerId: '' }); this.update() },
  pickCompany() {
    const set = companyId => { this.setData({ companyId }); this.update() }
    this.sheet({ title: '协议企业', items: [{ label: '不使用协议价', on: !this.data.companyId, run: () => set('') }].concat(store.data.companies.map(c => ({ label: c.name, desc: f.zhe(c.discount) || '无折扣', on: c.id === this.data.companyId, run: () => set(c.id) }))) })
  },
  pickChannel() {
    this.sheet({ title: '预订渠道', items: store.data.channels.map(c => ({ label: c, on: c === this.data.channel, run: () => { this.setData({ channel: c }); this.update() } })) })
  },
  submit() {
    const d = this.data
    const say = t => wx.showToast({ title: t, icon: 'none' })
    if (!d.picked.length) return say('请先选房')
    if (!d.f.guest.trim()) return say('请填写入住人')
    if (!d.f.phone.trim()) return say('请填写联系电话')
    const p = Object.assign(this.params(d), { guest: d.f.guest.trim(), phone: d.f.phone.trim() })
    ;['group', 'note', 'voucher'].forEach(k => { if (d.f[k].trim()) p[k] = d.f[k].trim() })
    this._sending = true
    this.act('room.book', p).then(o => {
      if (!o) { this._sending = false; this._sig = ''; return this.update() }
      wx.redirectTo({ url: '/pages/order/index?new=1&id=' + o.id })
    })
  }
})
