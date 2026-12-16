const { page } = require('../../lib/page')
const store = require('../../lib/store')
const { addDays, md, week, stamp, localDate } = require('../../lib/fmt')

page({
  data: { guest: false, rows: [], next: null, log: [] },
  onShow() { this.tomorrow() },
  tomorrow() {
    const s = store.data
    if (!s || s.role !== 'staff') return
    this.rev = s.revision
    store.get('/api/daily?date=' + addDays(s.today, 1)).then(d => this.setData({ next: d.breakfast.expected }), () => {})
  },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    if (this.rev !== s.revision) setTimeout(() => this.tomorrow(), 0)
    const used = id => s.breakfasts.reduce((n, b) => n + (b.orderId === id && b.date === s.today ? b.count : 0), 0)
    const rows = s.orders.filter(o => o.kind === 'stay' && o.status === 'active' && o.breakfast > 0 &&
      (o.arrivedOn || localDate(o.checkedInAt)) < s.today && s.today <= o.checkOut)
      .map(o => {
        const u = used(o.id)
        return { id: o.id, rooms: o.roomNames.join('、'), guest: o.guest, total: o.breakfast, used: u, left: o.breakfast - u, dots: Array.from({ length: Math.min(o.breakfast, 12) }, (_, i) => i < u) }
      }).sort((a, b) => (b.left > 0) - (a.left > 0) || (a.rooms > b.rooms ? 1 : -1))
    const b = s.daily.breakfast
    const log = s.breakfasts.filter(x => x.date === s.today).slice().reverse().map((x, i) => {
      const o = s.orders.find(y => y.id === x.orderId)
      return { key: x.createdAt + i, text: o ? o.roomNames.join('、') + ' 房 ' + o.guest : '', count: x.count, at: stamp(x.createdAt).split(' ')[1] }
    })
    return {
      guest: false, rows, log, day: md(s.today) + ' ' + week(s.today),
      expected: b.expected, usedAll: b.used, remaining: b.remaining, pct: b.expected ? Math.min(100, Math.round(b.used / b.expected * 100)) : 0
    }
  },
  use(e) {
    const r = this.data.rows.find(x => x.id === e.currentTarget.dataset.id)
    if (r.left === 1) return this.act('room.breakfast', { orderId: r.id, count: 1 }, r.rooms + ' 已核销 1 份')
    this.sheet({
      title: r.rooms + ' 房早餐', sub: r.guest + '，今日还有 ' + r.left + ' 份',
      fields: [{ k: 'count', label: '本次用餐', type: 'step', min: 1, max: r.left }],
      values: { count: r.left }, ok: '核销', done: '已核销',
      submit: v => store.act('room.breakfast', { orderId: r.id, count: v.count })
    })
  }
})
