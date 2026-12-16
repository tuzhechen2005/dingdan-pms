const { page } = require('../../lib/page')
const store = require('../../lib/store')
const { stamp } = require('../../lib/fmt')
const TYPE = { in: '入库', out: '出库', count: '盘点' }

// 接受表格粘贴（名称 数量）或导出的原始数据
function parse(text, products) {
  const t = text.trim()
  if (!t) return []
  if (/^[[{]/.test(t)) {
    let j
    try { j = JSON.parse(t) } catch (e) { throw new Error('内容不完整，请重新复制') }
    const rows = Array.isArray(j) ? j : j.rows
    if (!Array.isArray(rows)) throw new Error('没有找到商品行')
    return rows.map(r => ({ productId: r.productId, quantity: r.quantity }))
  }
  return t.split(/\n+/).map(l => l.trim()).filter(l => l && !/^(名称|商品)/.test(l)).map(l => {
    const m = l.match(/^(.+?)[\s,，\t]+(\d+)$/)
    if (!m) throw new Error('这一行看不懂：' + l)
    const hit = products.filter(p => p.name === m[1].trim())
    if (hit.length !== 1) throw new Error(hit.length ? '有重名商品：' + m[1] : '没有这个商品：' + m[1])
    return { productId: hit[0].id, quantity: Number(m[2]) }
  })
}

page({
  data: { guest: false, tab: 'now', tabs: [{ value: 'now', label: '现有库存' }, { value: 'log', label: '出入库流水' }], list: [], log: [], more: false, n: 60 },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const logs = s.stockLogs.slice().sort((a, b) => a.createdAt < b.createdAt ? 1 : -1)
    return {
      guest: false,
      list: s.products.filter(p => p.kind === 'shop').map(p => ({ id: p.id, name: p.name, unit: p.unit, stock: p.stock, off: p.soldOut })),
      log: logs.slice(0, this.data.n).map(l => ({
        id: l.id, name: l.name, type: TYPE[l.type], d: (l.after >= l.before ? '+' : '') + (l.after - l.before), neg: l.after < l.before,
        flow: l.before + ' → ' + l.after, note: l.note || '', at: stamp(l.createdAt)
      })),
      more: logs.length > this.data.n
    }
  },
  onReachBottom() { if (this.data.more) { this.setData({ n: this.data.n + 60 }); this.update() } },
  move(e) {
    const p = store.data.products.find(x => x.id === e.currentTarget.dataset.id)
    this.sheet({
      title: p.name, sub: '现有 ' + p.stock + ' ' + p.unit,
      fields: [
        { k: 'type', label: '操作', type: 'chips', options: Object.keys(TYPE).map(k => ({ value: k, label: TYPE[k] })) },
        { k: 'quantity', label: '数量', type: 'int', min: 0, unit: p.unit },
        { k: 'note', label: '备注', opt: true, ph: '供应商、损耗原因等' }
      ],
      values: { type: 'in' },
      summary: v => {
        const q = Number(v.quantity)
        if (v.quantity === '' || !v.type || !Number.isInteger(q)) return ''
        const n = v.type === 'count' ? q : v.type === 'in' ? p.stock + q : p.stock - q
        return n < 0 ? '库存不够，最多可出 ' + p.stock : '操作后库存 ' + n + ' ' + p.unit
      },
      ok: '确定', done: '库存已更新',
      submit: v => store.act('stock.move', Object.assign({ productId: p.id }, v))
    })
  },
  tools() {
    this.sheet({
      title: '批量处理',
      items: [
        { label: '导出库存', desc: '复制成表格，可直接贴进 Excel', run: () => this.export() },
        { label: '导入盘点结果', desc: '粘贴「商品名 数量」，覆盖现有库存', run: () => this.import() }
      ]
    })
  },
  async export() {
    const r = await this.act('stock.export', {})
    if (!r) return
    wx.setClipboardData({ data: '名称\t数量\n' + r.rows.map(x => x.name + '\t' + x.quantity).join('\n') })
  },
  import() {
    const products = store.data.products.filter(p => p.kind === 'shop')
    this.sheet({
      title: '导入盘点结果',
      fields: [{ k: 'text', label: '每行一个商品，名称和数量用空格隔开', type: 'area', ph: products.slice(0, 2).map(p => p.name + ' ' + p.stock).join('\n') }],
      summary: v => { try { const n = parse(v.text, products).length; return n ? '识别到 ' + n + ' 件商品' : '' } catch (e) { return e.message } },
      ok: '覆盖库存',
      submit: v => store.act('stock.import', { rows: parse(v.text, products) }),
      after: r => wx.showToast({ title: '已更新 ' + r.count + ' 件商品', icon: 'none' })
    })
  }
})
