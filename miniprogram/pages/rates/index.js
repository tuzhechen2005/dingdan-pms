const { page } = require('../../lib/page')
const store = require('../../lib/store')
const { yuan, addDays, nights, dow, md, md2, week, WEEK } = require('../../lib/fmt')

const SPAN = 14
const pad = n => String(n).padStart(2, '0')
const roomOpts = s => s.rooms.map(r => ({ value: r.id, label: r.name }))

page({
  data: { guest: false, tab: 'rate', tabs: [{ value: 'rate', label: '房价' }, { value: 'channel', label: '渠道开关房' }], room: '', ym: '', channel: '微官网', from: '', week: WEEK.map(w => w[1]), days: [], rows: [], heads: [] },
  onLoad(q) {
    this.setData({ tab: q.tab === 'channel' ? 'channel' : 'rate', room: q.room || '', channel: q.channel ? decodeURIComponent(q.channel) : '微官网' })
  },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const room = s.rooms.find(r => r.id === this.data.room) || s.rooms[0]
    if (!room) return { guest: false, none: true }
    const ym = this.data.ym || s.today.slice(0, 7)
    const price = {}
    s.rates.forEach(r => { if (r.roomId === room.id) price[r.date] = r.price })
    const stays = s.orders.filter(o => o.kind === 'stay' && (o.status === 'reserved' || o.status === 'active'))
    const sold = (id, d) => stays.some(o => o.roomIds.includes(id) && o.checkIn <= d && d < o.checkOut)
    const days = []
    for (let d = ym + '-01'; d.slice(0, 7) === ym; d = addDays(d, 1)) {
      const p = price[d]
      days.push({
        d, n: Number(d.slice(8)), p: p === undefined ? room.price : p, past: d < s.today, today: d === s.today, sold: sold(room.id, d),
        c: p === undefined || p === room.price ? '' : p > room.price ? 'up' : 'dn'
      })
    }
    const from = this.data.from && this.data.from >= s.today ? this.data.from : s.today
    const dates = Array.from({ length: SPAN }, (_, i) => addDays(from, i))
    const off = new Set(s.channelBlocks.filter(b => b.channel === this.data.channel).map(b => b.roomId + b.date))
    return {
      guest: false, none: false, ym, room: room.id, days, blank: dow(ym + '-01'),
      month: ym.slice(0, 4) + '年' + Number(ym.slice(5)) + '月', canPrev: ym > s.today.slice(0, 7),
      info: room.building + '，' + room.type, base: yuan(room.price),
      rooms: s.rooms.map(r => ({ id: r.id, name: r.name })),
      from, canBack: from > s.today, range: md(from) + ' 至 ' + md(dates[SPAN - 1]),
      heads: dates.map(d => ({ d, n: md2(d), w: week(d)[1], wk: dow(d) === 5 || dow(d) === 6 })),
      rows: s.rooms.map(r => ({ id: r.id, name: r.name, cells: dates.map(d => ({ d, off: off.has(r.id + d), sold: sold(r.id, d) })) })),
      closed: s.rooms.reduce((n, r) => n + dates.filter(d => off.has(r.id + d)).length, 0)
    }
  },
  pickRoom(e) { this.setData({ room: e.currentTarget.dataset.id }); this.update() },
  month(e) {
    let [y, m] = this.data.ym.split('-').map(Number)
    m += Number(e.currentTarget.dataset.d)
    if (m > 12) { m = 1; y++ }
    if (m < 1) { m = 12; y-- }
    const ym = y + '-' + pad(m)
    if (ym < store.data.today.slice(0, 7)) return
    this.setData({ ym })
    this.update()
  },
  shift(e) {
    const from = addDays(this.data.from, Number(e.currentTarget.dataset.d) * SPAN)
    this.setData({ from: from < store.data.today ? store.data.today : from })
    this.update()
  },
  day(e) {
    const x = this.data.days.find(i => i.d === e.currentTarget.dataset.d)
    if (x.past) return
    const r = store.data.rooms.find(i => i.id === this.data.room)
    this.sheet({
      title: md(x.d) + ' ' + week(x.d), sub: r.name + ' 房，基础价 ' + yuan(r.price) + (x.sold ? '。当晚已有预订，旧单价格不变' : ''),
      fields: [{ k: 'price', label: '当晚房价', type: 'number', unit: '元' }], values: { price: x.p }, ok: '保存', done: '房价已更新',
      submit: v => store.act('room.rate', { roomIds: [r.id], start: x.d, end: addDays(x.d, 1), price: v.price })
    })
  },
  // 表单里的「到」含当天，接口的 end 不含，提交时加一天
  span(v) {
    if (v.last < v.start) throw new Error('结束日期不能早于开始日期')
    return { roomIds: v.roomIds, start: v.start, end: addDays(v.last, 1) }
  },
  bulkRate() {
    const s = store.data
    const type = s.rooms.find(r => r.id === this.data.room).type
    this.sheet({
      title: '批量改价', sub: '已有订单保持原价',
      fields: [
        { k: 'roomIds', label: '房间', type: 'multi', options: roomOpts(s), hint: '已选中同房型' },
        { k: 'start', label: '从', type: 'date', min: s.today },
        { k: 'last', label: '到', type: 'date', min: s.today },
        { k: 'weekdays', label: '星期', type: 'multi', options: WEEK.map((w, i) => ({ value: i, label: w })), opt: true, hint: '不选则每天生效' },
        { k: 'price', label: '房价', type: 'number', unit: '元/晚' }
      ],
      values: { roomIds: s.rooms.filter(r => r.type === type).map(r => r.id), start: s.today, last: addDays(s.today, 30) },
      summary: v => {
        if (!v.start || !v.last || v.last < v.start || !v.roomIds.length) return ''
        let n = 0
        for (let i = 0, t = nights(v.start, v.last); i <= t && i < 366; i++) if (!v.weekdays.length || v.weekdays.includes(dow(addDays(v.start, i)))) n++
        return '将更新 ' + v.roomIds.length + ' 间房、共 ' + n * v.roomIds.length + ' 个房晚'
      },
      ok: '更新房价',
      submit: v => {
        const p = Object.assign(this.span(v), { price: v.price })
        if (v.weekdays) p.weekdays = v.weekdays
        return store.act('room.rate', p)
      },
      after: r => wx.showToast({ title: '已更新 ' + r.count + ' 个房晚', icon: 'none' })
    })
  },
  pickChannel() {
    const closed = {}
    store.data.channelBlocks.forEach(b => { if (b.date >= store.data.today) closed[b.channel] = (closed[b.channel] || 0) + 1 })
    this.sheet({
      title: '选择渠道',
      items: store.data.channels.map(c => ({
        label: c, on: c === this.data.channel, desc: closed[c] ? '已关闭 ' + closed[c] + ' 个房晚' : '',
        run: () => { this.setData({ channel: c }); this.update() }
      }))
    })
  },
  cell(e) {
    const { r, d } = e.currentTarget.dataset
    const row = this.data.rows.find(x => x.id === r)
    const off = row.cells.find(x => x.d === d).off
    this.act('room.channel', { roomIds: [r], start: d, end: addDays(d, 1), channel: this.data.channel, open: off },
      row.name + ' 房 ' + md(d) + (off ? ' 已开放' : ' 已关闭'))
  },
  bulkChannel() {
    const s = store.data
    this.sheet({
      title: '批量开关房', sub: '只影响所选渠道，其他渠道照常销售',
      fields: [
        { k: 'channel', label: '渠道', type: 'pick', options: s.channels },
        { k: 'open', label: '操作', type: 'chips', options: [{ value: false, label: '关房' }, { value: true, label: '开房' }] },
        { k: 'roomIds', label: '房间', type: 'multi', options: roomOpts(s) },
        { k: 'start', label: '从', type: 'date', min: s.today },
        { k: 'last', label: '到', type: 'date', min: s.today }
      ],
      values: { channel: this.data.channel, open: false, roomIds: s.rooms.map(r => r.id), start: this.data.from, last: addDays(this.data.from, 6) },
      ok: '确定',
      submit: v => store.act('room.channel', Object.assign(this.span(v), { channel: v.channel, open: v.open })),
      after: r => wx.showToast({ title: '已处理 ' + r.count + ' 个房晚', icon: 'none' })
    })
  }
})
