const { tab } = require('../../../lib/page')
const f = require('../../../lib/fmt')
const od = require('../../../lib/orders')

tab({
  render(s) {
    const n = k => s.products.filter(p => p.kind === k && !p.soldOut).length
    const entry = [
      ['dining', '餐饮点单', '堂食、预约、称重与时价'],
      ['shop', '商超零售', '结账即扣库存'],
      ['activity', '娱乐项目', '按次或按时'],
      ['venue', '场地预约', '按时段占用'],
      ['package', '组合套餐', '即用或预约']
    ].map(([kind, name, desc]) => ({ kind, name, desc, n: n(kind), pick: (s.products.find(p => p.kind === kind && !p.soldOut) || {}).name || '' }))
    const open = s.orders.filter(o => o.kind !== 'stay' && o.status !== 'cancelled' && !o.roomOrderId && (o.paymentStatus === 'unpaid'))
    const book = s.orders.filter(o => o.kind !== 'stay' && o.status === 'reserved' && o.date === s.today)
    return { main: entry[0], entry: entry.slice(1), open: open.slice(0, 20).map(od.card), openSum: f.yuan(open.reduce((a, o) => a + od.due(o), 0)), openN: open.length, book: book.map(o => Object.assign(od.card(o), { start: o.start })).sort((a, b) => a.start < b.start ? -1 : 1) }
  }
})
