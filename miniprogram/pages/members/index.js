const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')

const splitTags = t => Array.from(new Set((t || '').split(/[，,、\s]+/).filter(Boolean)))

page({
  data: { q: '', level: '' },
  onLoad(q) {
    this.setData({ pick: !!q.pick })
    if (q.pick) wx.setNavigationBarTitle({ title: '选择客户' })
  },
  render(s) {
    if (s.role !== 'staff') return { denied: true, rows: [], levels: [] }
    const t = this.data.q.trim(), lv = this.data.level
    const name = {}
    s.memberLevels.forEach(l => { name[l.level] = l.name })
    const rows = s.customers.filter(c => (lv === '' || c.level === lv) && (!t || [c.name, c.phone, c.cardNo].concat(c.tags).some(x => x && x.includes(t))))
    return {
      denied: false, total: s.customers.length,
      levels: [{ value: '', label: '全部' }].concat(s.memberLevels.map(l => ({ value: l.level, label: l.name + ' ' + s.customers.filter(c => c.level === l.level).length }))),
      rows: rows.map(c => ({ id: c.id, name: c.name, av: c.name.slice(0, 1), phone: c.phone, levelName: name[c.level], member: c.level > 0, tags: c.tags, spent: f.yuan(c.spent), balance: c.level ? f.yuan(c.balance) : '' }))
    }
  },
  input(e) { this.setData({ q: e.detail.value }); this.update() },
  pickLevel(e) { this.setData({ level: e.currentTarget.dataset.v }); this.update() },
  open(e) {
    const id = e.currentTarget.dataset.id
    if (!this.data.pick) return wx.navigateTo({ url: '/pages/member/index?id=' + id })
    this.choose(store.data.customers.find(c => c.id === id))
  },
  choose(c) {
    const ch = this.getOpenerEventChannel && this.getOpenerEventChannel()
    if (ch && ch.emit) ch.emit('pick', c)
    wx.navigateBack()
  },
  add() {
    const t = this.data.q.trim()
    this.sheet({
      title: '新建客户', ok: '建档',
      fields: [{ k: 'name', label: '姓名' }, { k: 'phone', label: '手机号', type: 'tel' }, { k: 'tags', label: '标签', opt: true, ph: '如 亲子、自驾，用逗号隔开' }],
      values: /^\d+$/.test(t) ? { phone: t } : { name: t },
      submit: v => store.act('saveCustomer', { name: v.name, phone: v.phone, tags: splitTags(v.tags) }), done: '已建档',
      after: c => this.data.pick ? this.choose(c) : wx.navigateTo({ url: '/pages/member/index?id=' + c.id })
    })
  }
})
