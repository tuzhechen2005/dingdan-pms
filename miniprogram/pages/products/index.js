const { page } = require('../../lib/page')
const store = require('../../lib/store')
const { yuan, zhe, KIND } = require('../../lib/fmt')
const KINDS = ['dining', 'shop', 'activity', 'venue', 'package']

page({
  data: { guest: false, kind: 'dining', list: [], tabs: [] },
  onLoad(q) { if (KINDS.includes(q.kind)) this.setData({ kind: q.kind }) },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const kind = this.data.kind
    return {
      guest: false, kindName: KIND[kind],
      tabs: KINDS.map(k => ({ value: k, label: KIND[k], n: s.products.filter(p => p.kind === k).length })),
      list: s.products.filter(p => p.kind === kind).map(p => ({
        id: p.id, name: p.name, desc: p.description || '', price: yuan(p.price), unit: p.unit, out: p.soldOut, zhe: zhe(p.discount),
        note: [p.weighted ? '按重量计价' : '', p.billing === 'hour' ? '按时计费' : '', p.kind === 'shop' ? '库存 ' + p.stock : ''].filter(Boolean).join('，')
      }))
    }
  },
  toggle(e) {
    const p = store.data.products.find(x => x.id === e.currentTarget.dataset.id)
    const name = this.data.kind === 'dining' ? '沽清' : '停售'
    this.act('product.save', { id: p.id, soldOut: !p.soldOut }, p.name + (p.soldOut ? ' 已恢复销售' : ' 已' + name))
  },
  edit(e) { this.form(store.data.products.find(x => x.id === e.currentTarget.dataset.id)) },
  add() { this.form() },
  form(p) {
    const kind = p ? p.kind : this.data.kind
    const timed = kind === 'activity' || kind === 'venue'
    this.sheet({
      title: p ? p.name : '新增' + KIND[kind], sub: p ? '改价只影响之后的订单' : kind === 'shop' ? '保存后到库存页入库' : '',
      fields: [
        { k: 'name', label: '名称' },
        { k: 'price', label: '单价', type: 'number', unit: '元', min: 0.01 },
        { k: 'unit', label: '单位', ph: '份、斤、小时…' },
        { k: 'zhe', label: '折扣', type: 'number', unit: '折', min: 0.1, max: 10, opt: true, ph: '不打折请留空' },
        { k: 'billing', label: '计费方式', type: 'chips', options: [{ value: 'once', label: '按次' }, { value: 'hour', label: '按小时' }], show: () => timed },
        { k: 'weighted', label: '按重量计价', type: 'switch', show: () => kind === 'dining' },
        { k: 'description', label: '介绍', type: 'area', opt: true, keep: true }
      ],
      values: p ? Object.assign({}, p, { zhe: p.discount < 1 ? Math.round(p.discount * 1000) / 100 : '' }) : { billing: 'once', unit: { dining: '份', shop: '件', activity: '次', venue: '场', package: '套' }[kind] },
      ok: '保存', done: '已保存',
      submit: v => {
        const d = { name: v.name, price: v.price, unit: v.unit, description: v.description, discount: v.zhe ? Math.round(v.zhe * 1000) / 10000 : 1 }
        if (p) d.id = p.id
        else d.kind = kind
        if (timed) d.billing = v.billing
        if (kind === 'dining') d.weighted = v.weighted
        return store.act('product.save', d)
      }
    })
  }
})
