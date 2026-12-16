const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')

const face = c => c.type === 'cash' ? f.yuan(c.value) : f.zhe(c.value)

page({
  data: { seg: 'coupon', segs: [{ value: 'coupon', label: '券活动' }, { value: 'voucher', label: '预售券' }, { value: 'dist', label: '分销' }] },
  onLoad(q) { if (q.seg) this.setData({ seg: q.seg }) },
  render(s) {
    if (s.role !== 'staff') return { denied: true }
    const who = id => (s.customers.find(c => c.id === id) || {}).name || '未知客户'
    const live = v => !v.usedOrderId && v.end >= s.today
    return {
      denied: false,
      templates: s.couponTemplates.map(t => {
        const got = s.coupons.filter(c => c.templateId === t.id)
        return {
          id: t.id, name: t.name, face: face(t), cond: t.minSpend ? '满 ' + f.yuan(t.minSpend) + ' 可用' : '无门槛', span: t.registration ? '办卡即送' : f.md(t.start) + ' – ' + f.md(t.end), gift: t.registration,
          state: t.registration ? '自动发放' : t.end < s.today ? '已结束' : t.start > s.today ? '可提前领' : '进行中', got: got.length, used: got.filter(c => c.usedOrderId).length
        }
      }),
      vouchers: s.vouchers.slice().reverse().map(v => ({ id: v.id, code: v.code, who: who(v.customerId), face: f.yuan(v.amount), end: f.md(v.end), state: v.usedOrderId ? '已核销' : v.end < s.today ? '已过期' : '未使用', on: live(v), order: v.usedOrderId || '' })),
      vLeft: f.yuan(s.vouchers.filter(live).reduce((a, v) => a + v.amount, 0)), vN: s.vouchers.filter(live).length,
      dists: s.distributors.map(d => ({ id: d.id, customerId: d.customerId, who: who(d.customerId), code: d.code, visits: d.visits, sales: f.yuan(d.sales), commission: f.yuan(d.commission) })).sort((a, b) => b.visits - a.visits),
      dSum: f.yuan(s.distributors.reduce((a, d) => a + d.commission, 0)),
      comms: s.commissions.slice().reverse().map(c => {
        const d = s.distributors.find(x => x.id === c.distributorId)
        return { id: c.id, who: d ? who(d.customerId) : '', amount: f.yuan(c.amount), at: f.stamp(c.createdAt) }
      })
    }
  },
  pickSeg(e) { this.setData({ seg: e.detail.value }) },
  open(e) { const id = e.currentTarget.dataset.id; if (id) wx.navigateTo({ url: '/pages/order/index?id=' + id }) },
  member(e) { wx.navigateTo({ url: '/pages/member/index?id=' + e.currentTarget.dataset.id }) },
  copy(e) { wx.setClipboardData({ data: e.currentTarget.dataset.t }) },
  coupon(t) {
    const today = store.data.today
    this.sheet({
      title: t ? '编辑券活动' : '新建券活动', sub: t ? '只影响之后领取的券，已领的不变' : '', ok: '保存',
      fields: [
        { k: 'name', label: '活动名称' },
        { k: 'type', label: '优惠方式', type: 'chips', options: [{ value: 'cash', label: '减金额' }, { value: 'discount', label: '打折' }] },
        { k: 'cash', label: '减', type: 'number', unit: '元', min: .01, show: v => v.type === 'cash' },
        { k: 'zhe', label: '打', type: 'number', unit: '折', min: .1, max: 9.9, hint: '如 8.5，最多一位小数', show: v => v.type === 'discount' },
        { k: 'minSpend', label: '使用门槛', type: 'number', unit: '元', min: 0, hint: '填 0 为无门槛' },
        { k: 'start', label: '可用自', type: 'date', hint: '住宿按入住日算，其他按付款日算' },
        { k: 'end', label: '可用至', type: 'date', min: today }
      ],
      values: t ? { name: t.name, type: t.type, cash: t.type === 'cash' ? t.value : '', zhe: t.type === 'discount' ? Math.round(t.value * 1000) / 100 : '', minSpend: t.minSpend, start: t.start, end: t.end } : { type: 'cash', minSpend: 0, start: today, end: f.addDays(today, 30) },
      submit: v => {
        if (v.end < v.start) throw new Error('结束日期不能早于开始日期')
        const value = v.type === 'cash' ? v.cash : Math.round(v.zhe * 10) / 100
        if (v.type === 'discount' && Math.abs(value * 10 - v.zhe) > 1e-9) throw new Error('折扣最多一位小数，如 8.5')
        return store.act('saveCouponTemplate', Object.assign(t ? { id: t.id } : {}, { name: v.name, type: v.type, value, minSpend: v.minSpend, start: v.start, end: v.end }))
      },
      done: '已保存'
    })
  },
  addCoupon() { this.coupon(null) },
  editCoupon(e) {
    const t = store.data.couponTemplates.find(x => x.id === e.currentTarget.dataset.id)
    if (t.registration) return wx.showToast({ title: '新会员礼券办卡时自动送，不能修改', icon: 'none' })
    this.coupon(t)
  },
  issue() {
    wx.navigateTo({
      url: '/pages/members/index?pick=1',
      events: { pick: c => setTimeout(() => this.issueTo(c), 400) }
    })
  },
  issueTo(c) {
    this.sheet({
      title: '售预售券给' + c.name, message: '请先在前台实际收款。这里只记门店账，不会向客人扣款。', ok: '发券',
      fields: [{ k: 'amount', label: '面额', type: 'number', unit: '元', min: .01 }, { k: 'end', label: '有效期至', type: 'date', opt: true, ph: '默认 90 天', min: store.data.today }],
      submit: v => store.act('issueVoucher', Object.assign({ customerId: c.id, amount: v.amount }, v.end ? { end: v.end } : {})),
      after: r => this.sheet({ title: '预售券已发放', message: '券码 ' + r.code + '，可抵房费 ' + f.yuan(r.amount) + '，' + f.md(r.end) + '前有效。', ok: '复制券码', after: () => wx.setClipboardData({ data: r.code }) })
    })
  },
  addDist() {
    wx.navigateTo({
      url: '/pages/members/index?pick=1',
      events: { pick: c => setTimeout(() => c.level ? this.act('applyDistributor', { customerId: c.id }, '已为' + c.name + '开通') : wx.showToast({ title: c.name + '还不是会员，请先办卡', icon: 'none' }), 400) }
    })
  }
})
