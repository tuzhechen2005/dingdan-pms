const { page } = require('../../lib/page')
const store = require('../../lib/store')
const { yuan, md, KIND, PAY, statusText, stamp, localDate } = require('../../lib/fmt')

const can = o => o.kind !== 'stay' && (o.status === 'reserved' || o.status === 'active') && o.code && !o.verifiedAt
const when = (o, today) => !o.date ? '不限日期' : (o.date === today ? '今天' : md(o.date)) + (o.start ? ' ' + o.start : '') + (o.minutes ? '，' + o.minutes + ' 分钟' : '')

page({
  data: { guest: false, code: '', id: '', hit: null, miss: '', list: [], done: [] },
  onLoad(q) { this.setData({ id: q.id || '', code: q.code || '' }) },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const { code, id } = this.data
    let hit = null, miss = ''
    if (code.length >= 6) {
      const all = s.orders.filter(o => o.code === code && (!id || o.id === id))
      const o = all.find(can) || all[0]
      if (!o) miss = '没有找到这个核销码，请核对后再输入'
      else {
        hit = {
          id: o.id, title: o.title, kind: KIND[o.kind], who: [o.guest, o.phone].filter(Boolean).join(' '), when: when(o, s.today),
          items: o.items.map(i => ({ name: i.name, n: i.quantity + i.unit })), total: yuan(o.total), pay: PAY[o.paymentStatus], unpaid: o.paymentStatus === 'unpaid',
          ok: can(o) && (!o.date || o.date === s.today),
          why: can(o) ? (o.date && o.date !== s.today ? '预约日期是 ' + md(o.date) + '，当天才能核销' : '') : o.verifiedAt ? stamp(o.verifiedAt) + ' 已核销过' : '订单' + statusText(o) + '，不能核销'
        }
      }
    }
    const row = o => ({ id: o.id, title: o.title, sub: [KIND[o.kind], o.guest, when(o, s.today)].filter(Boolean).join('，'), pay: o.paymentStatus === 'unpaid' ? PAY.unpaid : '' })
    return {
      guest: false, hit, miss,
      list: s.orders.filter(o => can(o) && (!o.date || o.date === s.today)).sort((a, b) => (a.start || '99') < (b.start || '99') ? -1 : 1).map(row),
      done: s.orders.filter(o => o.verifiedAt && localDate(o.verifiedAt) === s.today).map(o => ({ id: o.id, title: o.title, at: stamp(o.verifiedAt).split(' ')[1] }))
    }
  },
  input(e) {
    this.setData({ code: e.detail.value.replace(/\D/g, ''), id: '' })
    this.update()
  },
  clear() { this.setData({ code: '', id: '' }); this.update() },
  scan() {
    wx.scanCode({
      success: r => {
        const t = r.result || ''
        const code = (t.match(/[?&]code=(\d+)/) || t.match(/^(\d{6})$/) || [])[1]
        if (!code) return wx.showToast({ title: '这不是核销码', icon: 'none' })
        this.setData({ code, id: (t.match(/[?&]id=([\w-]+)/) || [])[1] || '' })
        this.update()
      },
      fail: e => { if (!/cancel/.test(e.errMsg)) wx.showToast({ title: '相机打不开，请手动输入核销码', icon: 'none' }) }
    })
  },
  async verify() {
    const h = this.data.hit
    const r = await this.act('trade.verify', { orderId: h.id, code: this.data.code }, '核销成功')
    if (r) this.clear()
  },
  pick(e) {
    const o = this.data.list.find(x => x.id === e.currentTarget.dataset.id)
    this.sheet({
      title: o.title, sub: o.sub, fields: [{ k: 'code', label: '核销码', type: 'tel', ph: '请住客出示 6 位数字' }], ok: '核销', done: '核销成功',
      submit: v => store.act('trade.verify', { orderId: o.id, code: v.code })
    })
  },
  pay() { wx.navigateTo({ url: '/pages/cashier/index?id=' + this.data.hit.id }) }
})
