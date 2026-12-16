const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')

// 占比条：以合计为分母，保留一位小数
function share(list, name) {
  const sum = list.reduce((a, x) => a + x.amount, 0)
  return list.map(x => {
    const p = sum > 0 ? Math.round(x.amount / sum * 1000) / 10 : 0
    return { key: x.name || '-', name: name(x.name), count: x.count, amount: f.yuan(x.amount), pct: p }
  })
}

page({
  data: { range: 'today', start: '', end: '', r: null, err: '', fetching: false, day: '', ranges: [{ value: 'today', label: '今日' }, { value: 'week', label: '近 7 日' }, { value: 'month', label: '本月' }, { value: 'custom', label: '自选' }] },
  span(s) {
    const r = this.data.range
    if (r === 'week') return [f.addDays(s.today, -6), s.today]
    if (r === 'month') return [s.today.slice(0, 8) + '01', s.today]
    if (r === 'custom' && this.data.start) return [this.data.start, this.data.end]
    return [s.today, s.today]
  },
  render(s) {
    if (s.role !== 'staff') return { denied: true }
    const [a, b] = this.span(s)
    const sig = [a, b, s.revision].join()
    if (sig !== this._sig) { this._sig = sig; this.fetch(a, b) }
    return { denied: false, spanText: a === b ? f.md(a) + ' ' + f.week(a) : f.md(a) + ' – ' + f.md(b) }
  },
  fetch(a, b) {
    const n = this._n = (this._n || 0) + 1
    const span = a + b
    // 换了日期就先清掉旧数字，避免错配；查询失败同样不保留
    this.setData(Object.assign({ fetching: true, err: '' }, span === this._span ? {} : { r: null }))
    this._span = span
    store.get('/api/reports?start=' + a + '&end=' + b).then(r => {
      if (n !== this._n) return
      this.setData({ fetching: false, r: this.shape(r, a, b) })
    }, e => n === this._n && this.setData({ fetching: false, r: null, err: e.message }))
  },
  refetch() { const [a, b] = this.span(store.data); this.fetch(a, b) },
  shape(r, a, b) {
    // 按日补齐没有收款的日子；超过 31 天按月合并，保证柱子可读
    const byDay = {}
    r.byDay.forEach(x => { byDay[x.name] = x.amount })
    const n = f.nights(a, b) + 1
    let bars = []
    if (n > 31) {
      const m = {}
      for (let d = a; d <= b; d = f.addDays(d, 1)) { const k = d.slice(0, 7); m[k] = (m[k] || 0) + (byDay[d] || 0) }
      bars = Object.keys(m).map(k => ({ id: k, v: m[k], x: Number(k.slice(5)) + '月', full: k.slice(0, 4) + '年' + Number(k.slice(5)) + '月' }))
    } else if (n > 1) {
      for (let d = a; d <= b; d = f.addDays(d, 1)) bars.push({ id: d, v: byDay[d] || 0, x: n <= 7 ? f.week(d).slice(1) : (Number(d.slice(8)) % 5 === 0 || d === a ? String(Number(d.slice(8))) : ''), full: f.md(d) + ' ' + f.week(d) })
    }
    const max = Math.max(0, ...bars.map(x => x.v))
    const top = bars.find(x => x.v === max && max > 0)
    const row = (name, v, note) => ({ name, v: f.yuan(v || 0), note: note || '' })
    this.setData({ day: top ? top.id : '' })
    return {
      received: f.yuan(r.received), sales: f.yuan(r.sales), occ: Math.round(r.occupancy * 10) / 10, orders: r.orderCount, cancelled: r.cancelledCount,
      empty: !r.orderCount && !r.received && !r.recharged && !r.voucherIssued && !r.voucherRedeemed && !r.commission,
      prepaid: !r.orderCount && !r.received && (r.recharged > 0 || r.voucherIssued > 0) ? '没有订单，另有' + [r.recharged > 0 ? '充值 ' + f.yuan(r.recharged) : '', r.voucherIssued > 0 ? '售券 ' + f.yuan(r.voucherIssued) : ''].filter(Boolean).join('、') : '',
      bars: bars.map(x => ({ id: x.id, x: x.x, full: x.full, amount: f.yuan(x.v), h: max > 0 ? Math.max(x.v > 0 ? 2 : 0, Math.round(x.v / max * 100)) : 0 })), hasBars: max > 0,
      owed: [row('本期未付', r.unpaid), row('本期企业挂账', r.receivable), row('全店累计未付', r.outstandingUnpaid), row('全店累计挂账', r.outstandingCredit)],
      other: [row('会员与企业充值', r.recharged, '不计入营业额'), row('预售券售出', r.voucherIssued, '不计入营业额'), row('预售券核销', r.voucherRedeemed, '本期房单已抵扣'), row('未使用预售券', r.voucherOutstanding, '全店当前有效面额'), row('结算减免', r.paymentDiscount, '券与会员折扣'), row('分销佣金', r.commission, '待门店兑付')],
      kinds: share(r.byKind, k => f.KIND[k] || k), channels: share(r.byChannel, k => k || '未注明'), channelsIn: share(r.byChannelReceived || [], k => k || '未注明'), methods: share(r.byMethod, k => f.METHOD[k] || k)
    }
  },
  pickRange(e) {
    const v = e.currentTarget.dataset.v
    if (v === 'custom') return this.custom()
    this.setData({ range: v })
    this.update()
  },
  custom() {
    const s = store.data
    const [a, b] = this.span(s)
    this.sheet({
      title: '自选日期', sub: '首尾两天都计入，最长一年', ok: '查看', values: { start: a, end: b },
      fields: [{ k: 'start', label: '从', type: 'date' }, { k: 'end', label: '到', type: 'date' }],
      submit: v => {
        if (v.end < v.start) throw new Error('结束日期不能早于开始日期')
        if (f.nights(v.start, v.end) > 365) throw new Error('最长可选 366 天')
        this.setData({ range: 'custom', start: v.start, end: v.end })
        this.update()
      }
    })
  },
  pickDay(e) { this.setData({ day: e.currentTarget.dataset.id }) }
})
