const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')
const od = require('../../lib/orders')
const stay = require('../../lib/stay')
const qr = require('../../lib/qr')
const land = require('../../lib/landscape')

page({
  render(s) {
    const o = s.orders.find(x => x.id === this.q.id)
    if (!o) return { o: null }
    const guest = s.role === 'guest'
    const isStay = o.kind === 'stay'
    const due = od.due(o), paying = !!o.pendingPayment // 支付中只能查结果或继续付，不能改单
    const open = o.status !== 'cancelled'
    const v = {
      guest, isStay, fresh: !!this.q.new && o.status === 'reserved',
      o: {
        id: o.id, title: o.title, kind: o.kind, kindText: f.KIND[o.kind], status: o.status, statusText: f.statusText(o), guest: o.guest, phone: o.phone,
        note: o.note, channel: o.channel, group: o.group, pay: o.paymentStatus, payText: paying ? '支付中' : f.PAY[o.paymentStatus], paying, total: f.yuan(o.total), dueText: f.yuan(due), due: due > 0 && open && !o.roomOrderId,
        created: f.stamp(o.createdAt), no: o.id.replace(/^o_/, '').slice(0, 10).toUpperCase(), table: o.table, source: f.SOURCE[o.source] || ''
      }
    }
    const pays = s.payments.filter(p => p.orderId === o.id)
    v.pays = pays.map(p => ({ id: p.id, text: f.METHOD[p.method] || p.method, amount: f.yuan(p.amount), at: f.stamp(p.createdAt), sim: !!p.simulated }))
    v.off = o.paymentDiscount ? f.yuan(o.paymentDiscount) : ''
    const company = s.companies.find(c => c.id === o.companyId)
    v.company = company ? company.name : ''
    let main = null
    const more = []
    if (isStay) {
      const kids = s.orders.filter(x => x.roomOrderId === o.id)
      const used = (s.breakfasts || []).filter(b => b.orderId === o.id)
      const today = used.filter(b => b.date === s.today).reduce((a, b) => a + b.count, 0)
      Object.assign(v, {
        rooms: o.roomNames, building: o.building || '', scene: land.ofBuilding((s.rooms.find(r => o.roomIds.includes(r.id)) || {}).building || ''), roomTypes: stay.uniq(s.rooms.filter(r => o.roomIds.includes(r.id)).map(r => r.building + ' ' + r.type)).join('、'),
        in1: f.md(o.checkIn), in2: f.week(o.checkIn), out1: f.md(o.checkOut), out2: f.week(o.checkOut), nights: o.nights,
        lines: o.lines.map(l => ({ id: l.roomId, name: l.name + ' 房', total: f.yuan(l.total), origin: l.originalTotal > l.total ? f.yuan(l.originalTotal) : '' })),
        voucherOff: o.voucherDiscount ? f.yuan(o.voucherDiscount) : '', roomTotal: f.yuan(o.roomTotal),
        kids: kids.map(k => ({ id: k.id, title: k.title, sub: f.KIND[k.kind] + ' · ' + f.stamp(k.createdAt), total: f.yuan(k.total) })),
        kidTotal: f.yuan(kids.reduce((a, k) => a + k.total, 0)), breakfast: o.breakfast, bfToday: today, bfAll: used.reduce((a, b) => a + b.count, 0),
        marks: [['预订', o.createdAt], ['入住', o.checkedInAt], ['离店', o.checkedOutAt]].map(([k, t]) => ({ k, t: f.stamp(t), on: !!t }))
      })
      v.dirty = !guest && o.status === 'reserved' && o.checkIn <= s.today ? s.rooms.filter(r => o.roomIds.includes(r.id) && r.status !== 'clean').map(r => ({ id: r.id, name: r.name, st: f.ROOM[r.status] })) : []
      if (!guest) {
        if (o.status === 'reserved') main = o.checkIn <= s.today && s.today < o.checkOut ? { id: 'checkIn', t: '办理入住' } : null
        if (o.status === 'active') main = due > 0 ? null : { id: 'checkOut', t: '办理退房' }
        if (od.canCharge(o)) more.push({ id: 'spend', t: '记消费' })
        if (o.status === 'active' && o.breakfast) more.push({ id: 'breakfast', t: '核早餐' })
      }
      if (o.status === 'reserved' && due > 0 && !paying) more.push({ id: 'cancelStay', t: '取消预订', d: 1 })
    } else {
      const parent = o.roomOrderId && s.orders.find(x => x.id === o.roomOrderId)
      Object.assign(v, {
        first: o.items[0] ? o.items[0].name : '', items: o.items.map((i, n) => Object.assign(od.line(i, o), { n })), discount: f.zhe(o.discount), when: o.date ? f.md(o.date) + ' ' + f.week(o.date) + (o.start ? ' ' + o.start : '') + (o.minutes ? '，' + o.minutes + ' 分钟' : '') : '',
        parent: parent ? { id: parent.id, t: parent.roomNames.join('、') + ' 房 · ' + parent.guest } : null,
        code: open && !o.verifiedAt && o.status !== 'completed' ? o.code : '', codeA: o.code ? o.code.slice(0, 3) : '', codeB: o.code ? o.code.slice(3) : '', verified: f.stamp(o.verifiedAt)
      })
      v.codeSrc = v.code && guest ? qr('pages/verify/index?id=' + o.id + '&code=' + o.code) : ''
      const live = o.status === 'reserved' || o.status === 'active'
      if (!guest) {
        if (live) more.push({ id: 'verify', t: o.kind === 'shop' ? '核对交付' : '核销' })
        if (due > 0 && open && !o.roomOrderId && !paying) more.push({ id: 'attach', t: '挂房账' })
        if (o.kind === 'dining' && live && due > 0 && !paying) more.push({ id: 'editItems', t: '退换菜' }, { id: 'editNote', t: '整单折扣与备注' })
      }
      if (due > 0 && !paying && (o.status === 'reserved' || (o.status === 'active' && !guest))) more.push({ id: 'cancelTrade', t: guest ? '取消订单' : '整单退掉', d: 1 })
    }
    v.main = main
    v.more = more
    v.bar = v.o.due || !!main
    return v
  },
  run(e) { this[e.currentTarget.dataset.id]() },
  id() { return this.q.id },
  order() { return store.data.orders.find(x => x.id === this.q.id) },
  pay() { wx.navigateTo({ url: '/pages/cashier/index?id=' + this.q.id }) },
  call() { wx.makePhoneCall({ phoneNumber: String(this.data.o.phone), fail() {} }) },
  copy() { wx.setClipboardData({ data: this.q.id }) },
  open(e) { wx.navigateTo({ url: '/pages/order/index?id=' + e.currentTarget.dataset.id }) },
  checkIn() {
    const o = this.order()
    this.sheet({
      title: '为 ' + o.guest + ' 办理入住', message: o.roomNames.join('、') + ' 房，' + stay.stayText(o) + (od.due(o) ? '。房费 ' + f.yuan(od.due(o)) + ' 尚未收取，可以离店时一起结。' : '。房费已结清。'),
      ok: '确认入住', submit: () => store.act('room.checkIn', { orderId: o.id }), done: '已入住'
    })
  },
  checkOut() {
    const o = this.order()
    this.sheet({
      title: o.roomNames.join('、') + ' 房退房', message: (o.paymentStatus === 'credit' ? '账单已由企业签单。' : '账单已结清。') + '退房后房间转为待打扫' + (o.checkOut > store.data.today ? '，注意：原定 ' + f.md(o.checkOut) + ' 离店，现在是提前退房' : '') + '。',
      ok: '确认退房', submit: () => store.act('room.checkOut', { orderId: o.id }), done: '已退房',
      after: () => this.sheet({ title: '房间待打扫', message: '现在就把 ' + o.roomNames.join('、') + ' 房派给保洁吗？', ok: '去派保洁', after: () => wx.navigateTo({ url: '/pages/housekeeping/index' }) })
    })
  },
  cancelStay() {
    this.sheet({ title: '取消这笔预订？', message: '房间会立即释放，已用的预售券会退回。取消后不能恢复，需重新预订。', ok: '取消预订', danger: true, submit: () => store.act('room.cancel', { orderId: this.q.id }), done: '已取消' })
  },
  cancelTrade() {
    const shop = this.order().kind === 'shop'
    this.sheet({ title: '取消这笔订单？', message: (shop ? '商品会退回库存。' : '') + '取消后不能恢复。', ok: '确认取消', danger: true, submit: () => store.act('trade.cancel', { orderId: this.q.id }), done: '已取消' })
  },
  spend() { wx.navigateTo({ url: '/pages/pos/index?roomOrderId=' + this.q.id }) },
  breakfast() {
    const o = this.order(), left = o.breakfast - this.data.bfToday
    this.sheet({ title: '核销今日早餐', sub: '今日还可用 ' + left + ' 份', fields: [{ k: 'count', label: '份数', type: 'step', min: 1, max: Math.max(1, left) }], values: { count: Math.max(1, left) }, ok: '核销', submit: v => store.act('room.breakfast', { orderId: o.id, count: v.count }), done: '早餐已核销' })
  },
  verify() { wx.navigateTo({ url: '/pages/verify/index?id=' + this.q.id }) },
  attach() {
    const o = this.order()
    const rooms = od.roomsFor(store.data, o)
    if (!rooms.length) return wx.showToast({ title: '没有可挂的在住房：需未结清，且与这位客人一致', icon: 'none' })
    this.sheet({ title: '挂到哪间房', sub: o.title + ' ' + f.yuan(o.total), items: rooms.map(r => ({ label: r.roomNames.join('、') + ' 房', desc: r.guest + ' · 现欠 ' + f.yuan(r.total), run: () => this.act('trade.attach', { orderId: o.id, roomOrderId: r.id }, '已挂到 ' + r.roomNames[0] + ' 房') })) })
  },
  editItems() { wx.navigateTo({ url: '/pages/pos/index?kind=dining&edit=' + this.q.id }) },
  editNote() {
    const o = this.order()
    this.sheet({
      title: '整单折扣与备注', fields: [{ k: 'zhe', label: '整单折扣', type: 'number', unit: '折', min: .01, max: 10, hint: '8.5 即八五折，10 为原价' }, { k: 'note', label: '备注', type: 'area', opt: true, keep: true }],
      values: { zhe: Math.round(o.discount * 1000) / 100, note: o.note }, ok: '保存',
      submit: v => store.act('trade.edit', { orderId: o.id, discount: Math.round(v.zhe * 1000) / 10000, note: v.note || '' }), done: '已更新'
    })
  },
  openRoom(e) {
    const { id, name } = e.currentTarget.dataset
    const r = store.data.rooms.find(x => x.id === id)
    this.sheet({ title: name + ' 房', sub: '当前' + f.ROOM[r.status], items: [{ label: '已打扫好，标为净房', run: () => this.act('room.status', { roomId: id, status: 'clean' }, name + ' 已标为净房') }, { label: '去派保洁', run: () => wx.navigateTo({ url: '/pages/housekeeping/index' }) }] })
  }
})
