const { page } = require('../../lib/page')
const store = require('../../lib/store')
const { yuan, addDays, md, week, rel, localDate, KIND } = require('../../lib/fmt')
const KINDS = Object.keys(KIND)

page({
  data: { guest: false, days: [], open: '', span: 14, todo: 0, heads: KINDS.map(k => KIND[k]) },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const map = {}
    s.audits.forEach(a => { (map[a.date] || (map[a.date] = {}))[a.kind] = a })
    // 有流水却没审完的营业日才算待审
    const active = new Set(s.orders.filter(o => o.status !== 'cancelled').map(o => localDate(o.createdAt)).concat(s.payments.map(p => p.date)))
    const days = []
    for (let i = 1; i <= this.data.span; i++) {
      const d = addDays(s.today, -i)
      const m = map[d] || {}
      const rows = KINDS.filter(k => m[k]).map(k => ({ kind: KIND[k], orders: m[k].orders, sales: yuan(m[k].sales), paid: yuan(m[k].paid) }))
      const sum = f => KINDS.reduce((n, k) => n + (m[k] ? m[k][f] : 0), 0)
      days.push({
        d, name: md(d), wk: rel(d, s.today) || week(d), n: rows.length, cells: KINDS.map(k => !!m[k]), rows,
        sales: yuan(sum('sales')), paid: yuan(sum('paid')), due: active.has(d) && rows.length < KINDS.length
      })
    }
    return { guest: false, days, todo: days.filter(x => x.due).length }
  },
  toggle(e) { const d = e.currentTarget.dataset.d; this.setData({ open: this.data.open === d ? '' : d }) },
  more() { this.setData({ span: this.data.span + 30 }); this.update() },
  run(e) {
    const s = store.data
    const only = e.currentTarget.dataset.d
    const last = addDays(s.today, -1)
    this.sheet({
      title: only ? '夜审 ' + md(only) : '夜审', sub: '汇总已结束营业日的下单额与实收，已审过的会自动跳过',
      fields: (only ? [] : [
        { k: 'start', label: '从', type: 'date', max: last },
        { k: 'end', label: '到', type: 'date', max: last, hint: '含当天，单次最多 90 天' }
      ]).concat({ k: 'kinds', label: '业态', type: 'multi', options: KINDS.map(k => ({ value: k, label: KIND[k] })) }),
      values: { start: last, end: last, kinds: KINDS }, ok: '开始夜审',
      submit: v => {
        const a = only || v.start, b = only || v.end
        if (b < a) throw new Error('结束日期不能早于开始日期')
        return store.act('room.audit', { start: a, end: addDays(b, 1), kinds: v.kinds })
      },
      after: r => wx.showToast({ title: r && r.length ? '已生成 ' + r.length + ' 项审计记录' : '所选日期都已审过', icon: 'none' })
    })
  }
})
