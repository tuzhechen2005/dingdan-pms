const { tab } = require('../../../lib/page')
const store = require('../../../lib/store')
const f = require('../../../lib/fmt')
const stay = require('../../../lib/stay')
const od = require('../../../lib/orders')
const land = require('../../../lib/landscape')

const CW = 104 // 日历每日宽度 rpx
const SPAN = 14

tab({
  data: { view: 'day', views: [{ value: 'day', label: '单日' }, { value: 'cal', label: '日历' }], date: '', type: '', stat: '', cw: CW, span: SPAN },
  render(s) {
    const date = this.data.date || s.today
    const types = stay.uniq(s.rooms.map(r => r.type))
    const { type, stat, view } = this.data
    const all = s.rooms.map(r => {
      const d = stay.dayState(s, r, date)
      const o = d.order
      const arriving = d.next && d.next.checkIn === date && d.next.status === 'reserved'
      return {
        id: r.id, name: r.name, type: r.type, building: r.building, st: d.st, stText: stay.ST[d.st],
        guest: o ? (o.group || o.guest || '住客') : '', owe: !!o && o.paymentStatus === 'unpaid',
        sub: o ? (d.st === 'out' ? (arriving ? '续 ' + d.next.guest : '离店') : d.st === 'rsv' ? (d.dirty && date === s.today ? '房未净' : f.nights(o.checkIn, o.checkOut) + '晚') : '至 ' + f.md2(o.checkOut)) : d.st === 'clean' || d.st === 'dirty' ? f.yuan(stay.priceOn(s, r, date)) : '停售',
        arr: arriving || (o && o.status === 'reserved' && o.checkIn === date)
      }
    })
    const has = { clean: t => t.st === 'clean', arr: t => t.arr, in: t => t.st === 'in' || t.st === 'out', out: t => t.st === 'out', dirty: t => t.st === 'dirty' }
    const stats = [['clean', '可售'], ['arr', '预抵'], ['in', '在住'], ['out', '预离'], ['dirty', '待洁']].map(([id, name]) => ({ id, name, n: all.filter(has[id]).length }))
    const tiles = all.filter(t => (!type || t.type === type) && (!stat || has[stat](t)))
    const buildings = stay.uniq(s.rooms.map(r => r.building)).map(b => {
      const rs = all.filter(t => t.building === b)
      return { name: b, scene: land.ofBuilding(b), free: rs.filter(has.clean).length, all: rs.length, rooms: tiles.filter(t => t.building === b) }
    }).filter(b => b.rooms.length)
    const out = {
      date, today: s.today, types, stats, buildings,
      dateText: f.md(date), weekText: f.week(date), relText: f.rel(date, s.today), past: date < s.today
    }
    if (view === 'cal') Object.assign(out, this.calendar(s, date, type))
    return out
  },
  calendar(s, start, type) {
    const days = []
    for (let i = 0; i < SPAN; i++) {
      const d = f.addDays(start, i)
      days.push({ d, n: Number(d.slice(8)), m: i === 0 || d.slice(8) === '01' ? Number(d.slice(5, 7)) + '月' : '', w: f.WEEK[f.dow(d)].slice(1), we: f.dow(d) === 0 || f.dow(d) === 6, td: d === s.today })
    }
    const end = f.addDays(start, SPAN)
    const rooms = s.rooms.filter(r => !type || r.type === type)
    const live = s.orders.filter(stay.live)
    const rows = rooms.map(r => {
      const bars = live.filter(o => o.roomIds.includes(r.id) && stay.overlap(start, end, o.checkIn, f.addDays(o.status === 'active' && o.checkOut < s.today ? s.today : o.checkOut, 1))).map(o => {
        // 从入住日中线画到离店日中线，首尾相接的两单一眼可辨
        const to = o.status === 'active' && o.checkOut < s.today ? s.today : o.checkOut
        const a = Math.max(0, (f.nights(start, o.checkIn) + .5) * CW)
        const b = Math.min(SPAN * CW, (f.nights(start, to) + .5) * CW)
        return { id: o.id, left: a + 2, width: b - a - 4, name: o.group || o.guest || '住客', st: o.status, owe: o.paymentStatus === 'unpaid', cut: o.checkIn < start }
      })
      return {
        id: r.id, name: r.name, type: r.type, off: r.status === 'repair' || r.status === 'hold', offText: f.ROOM[r.status], dirty: r.status === 'dirty', bars,
        cells: days.map(x => ({ d: x.d, p: stay.blockedWhy(s, r, x.d, f.addDays(x.d, 1)) || live.some(o => o.roomIds.includes(r.id) && o.checkOut === x.d) ? '' : stay.priceOn(s, r, x.d), we: x.we }))
      }
    })
    // 每日剩余可售间数
    days.forEach(x => { x.left = rooms.filter(r => !stay.blockedWhy(s, r, x.d, f.addDays(x.d, 1))).length })
    return { days, rows }
  },
  views_(e) { this.set(e) },
  move(e) {
    this.setData({ date: f.addDays(this.data.date, Number(e.currentTarget.dataset.n) * (this.data.view === 'cal' ? 7 : 1)) })
    this.update()
  },
  toToday() { this.setData({ date: '' }); this.update() },
  pickDate(e) { this.setData({ date: e.detail.value }); this.update() },
  pickType(e) { this.setData({ type: e.currentTarget.dataset.v }); this.update() },
  pickStat(e) {
    const v = e.currentTarget.dataset.v
    this.setData({ stat: this.data.stat === v ? '' : v })
    this.update()
  },
  clear() { this.setData({ type: '', stat: '' }); this.update() },
  book() { wx.navigateTo({ url: '/pages/booking/index' + (this.data.date > store.data.today ? '?checkIn=' + this.data.date : '') }) },
  openOrder(e) { wx.navigateTo({ url: '/pages/order/index?id=' + e.currentTarget.dataset.id }) },
  openCell(e) {
    const { room, d } = e.currentTarget.dataset
    if (d < store.data.today) return
    const r = store.data.rooms.find(x => x.id === room)
    if (r.status === 'repair' || r.status === 'hold') return this.openRoom({ currentTarget: { dataset: { id: room } } })
    wx.navigateTo({ url: '/pages/booking/index?rooms=' + room + '&checkIn=' + d })
  },
  openRoom(e) {
    const s = store.data
    const date = this.data.date || s.today
    const r = s.rooms.find(x => x.id === e.currentTarget.dataset.id)
    const { st, order, next } = stay.dayState(s, r, date)
    const nav = url => () => wx.navigateTo({ url })
    const to = (status, label, desc) => r.status !== status && { label, desc, run: () => this.act('room.status', { roomId: r.id, status }, r.name + ' 已设为' + f.ROOM[status]) }
    const task = (s.tasks || []).find(t => t.roomId === r.id && t.status === 'pending')
    const busy = order && order.status === 'active'
    const items = [
      order && { label: (order.guest || '住客') + ' 的房单', desc: f.statusText(order) + ' · ' + stay.stayText(order), run: nav('/pages/order/index?id=' + order.id) },
      next && { label: '后续：' + next.guest, desc: stay.stayText(next), run: nav('/pages/order/index?id=' + next.id) },
      date >= s.today && r.status !== 'repair' && r.status !== 'hold' && !stay.blockedWhy(s, r, date, f.addDays(date, 1)) && { label: st === 'out' ? '预订今晚' : '预订这间房', desc: (st === 'out' ? '退房并打扫后可入住 · ' : f.md(date) + '起 · ') + f.yuan(stay.priceOn(s, r, date)), run: nav('/pages/booking/index?rooms=' + r.id + '&checkIn=' + date) },
      order && od.canCharge(order) && { label: '记一笔消费', desc: '挂到这间房的房账', run: nav('/pages/pos/index?roomOrderId=' + order.id) },
      r.status === 'dirty' && !busy && (task
        ? { label: '打扫完成', desc: '转为空净房', run: () => this.act('room.clean', { taskId: task.id }, r.name + ' 已打扫') }
        : { label: '派保洁', desc: '选一位保洁员', run: () => this.assign(r) }),
      !busy && to('clean', r.status === 'dirty' ? '直接标为净房' : '恢复可售', ''),
      !busy && to('dirty', '标为脏房', ''),
      !busy && to('repair', '设为维修', '停止售卖'),
      !busy && to('hold', '设为保留', '停止售卖')
    ]
    this.sheet({ title: r.name + '  ' + r.type, sub: r.building + ' · ' + stay.ST[st], items })
  },
  assign(r) {
    const cs = store.data.cleaners || []
    if (!cs.length) return wx.navigateTo({ url: '/pages/housekeeping/index' })
    this.sheet({ title: '派保洁 · ' + r.name, items: cs.map(c => ({ label: c.name, run: () => this.act('room.assign', { roomId: r.id, cleanerId: c.id }, '已派给' + c.name) })) })
  }
})
