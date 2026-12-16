const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')
const od = require('../../lib/orders')

const dueOf = o => Math.round((o.total - (o.paymentDiscount || 0)) * 100) / 100

page({
  data: { open: '' },
  render(s) {
    if (s.role !== 'staff') return { denied: true, rows: [] }
    return {
      denied: false, owe: f.yuan(s.companies.reduce((a, c) => a + c.receivable, 0)),
      rows: s.companies.map(c => {
        const os = s.orders.filter(o => o.companyId === c.id)
        const credit = os.filter(o => o.paymentStatus === 'credit')
        return {
          id: c.id, name: c.name, zhe: f.zhe(c.discount) || '原价', balance: f.yuan(c.balance), limit: f.yuan(c.limit), receivable: f.yuan(c.receivable), left: f.yuan(c.limit - c.receivable),
          warning: c.warning, pct: c.limit ? Math.min(100, Math.round(c.receivable / c.limit * 100)) : 0, count: os.length, on: this.data.open === c.id,
          credit: credit.map(o => Object.assign(od.card(o), { name: o.title, dueText: f.yuan(dueOf(o)), short: dueOf(o) > c.balance }))
        }
      })
    }
  },
  toggle(e) { const id = e.currentTarget.dataset.id; this.setData({ open: this.data.open === id ? '' : id }); this.update() },
  openOrder(e) { wx.navigateTo({ url: '/pages/order/index?id=' + e.currentTarget.dataset.id }) },
  form(c) {
    this.sheet({
      title: c ? '编辑企业' : '新增企业', ok: '保存',
      fields: [
        { k: 'name', label: '企业名称' },
        { k: 'zhe', label: '协议房价', type: 'number', unit: '折', min: .1, max: 10, hint: '8.5 即八五折，10 为不打折' },
        { k: 'limit', label: '授信上限', type: 'number', unit: '元', min: 0, hint: '可挂账的最高金额，用到八成会预警' }
      ],
      values: c ? { name: c.name, zhe: Math.round(c.discount * 1000) / 100, limit: c.limit } : { zhe: 10 },
      submit: v => {
        const discount = Math.round(v.zhe * 10) / 100
        if (Math.abs(discount * 10 - v.zhe) > 1e-9) throw new Error('折扣最多一位小数，如 8.5')
        return store.act('saveCompany', Object.assign(c ? { id: c.id } : {}, { name: v.name, discount, limit: v.limit }))
      },
      done: '已保存'
    })
  },
  add() { this.form(null) },
  edit(e) { this.form(store.data.companies.find(c => c.id === e.currentTarget.dataset.id)) },
  recharge(e) {
    const c = store.data.companies.find(x => x.id === e.currentTarget.dataset.id)
    this.sheet({
      title: c.name + '预存', message: '请先确认企业款项到账。这里只记门店账，不会发起收款。', ok: '记入余额',
      fields: [{ k: 'amount', label: '金额', type: 'number', unit: '元', min: .01 }],
      submit: v => store.act('recharge', { companyId: c.id, amount: v.amount }), done: '余额已增加'
    })
  },
  settle(e) {
    const { id, company } = e.currentTarget.dataset
    const c = store.data.companies.find(x => x.id === company)
    const o = store.data.orders.find(x => x.id === id)
    const due = dueOf(o)
    if (due > c.balance) return wx.showToast({ title: '余额 ' + f.yuan(c.balance) + ' 不够，请先记一笔预存', icon: 'none' })
    this.sheet({ title: '结清 ' + f.yuan(due), message: o.title + '。从' + c.name + '的余额扣除，结后余额 ' + f.yuan(c.balance - due) + '。仅门店记账。', ok: '确认结清', submit: () => store.act('settleCompany', { companyId: c.id, orderId: id }), done: '已结清' })
  }
})
