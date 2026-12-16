const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')
const od = require('../../lib/orders')

const ENTRY = { recharge: '充值', purchase: '消费', reward: '消费积分', settle: '结算' }
const face = c => c.type === 'cash' ? f.yuan(c.value) : f.zhe(c.value)
const splitTags = t => Array.from(new Set((t || '').split(/[，,、\s]+/).filter(Boolean)))

page({
  data: { seg: 'orders', segs: [{ value: 'orders', label: '订单' }, { value: 'tickets', label: '券' }, { value: 'ledger', label: '账本' }] },
  me() { return store.data.customers.find(c => c.id === this.q.id) },
  render(s) {
    const c = s.role === 'staff' && s.customers.find(x => x.id === this.q.id)
    if (!c) return { c: null }
    const lv = s.memberLevels.find(l => l.level === c.level)
    const next = c.level ? s.memberLevels.filter(l => l.level > c.level).sort((a, b) => a.level - b.level)[0] : null
    const own = x => x.customerId === c.id
    const orders = s.orders.filter(own)
    const d = s.distributors.find(own)
    const from = s.distributors.find(x => x.id === c.distributorId)
    const fromWho = from && s.customers.find(x => x.id === from.customerId)
    const dead = x => x.usedOrderId ? '已使用' : x.end < s.today ? '已过期' : ''
    return {
      c: { id: c.id, name: c.name, av: c.name.slice(0, 1), phone: c.phone, tags: c.tags, level: c.level, levelName: lv ? lv.name : '', zhe: f.zhe(c.discount), card: c.cardNo, balance: f.yuan(c.balance), points: c.points, spent: f.yuan(c.spent) },
      next: next ? { text: '再消费 ' + f.yuan(Math.max(0, next.threshold - c.spent)) + ' 自动升' + next.name, pct: Math.min(100, Math.round(c.spent / next.threshold * 100)) } : null,
      orders: orders.map(od.card),
      tickets: s.coupons.filter(own).map(x => ({ id: x.id, name: x.name, face: face(x), sub: (x.minSpend ? '满 ' + f.yuan(x.minSpend) + '，' : '') + f.md(x.end) + '前', dead: dead(x), order: x.usedOrderId || '' }))
        .concat(s.vouchers.filter(own).map(x => ({ id: x.id, name: '预售券 ' + x.code, face: f.yuan(x.amount), sub: f.md(x.end) + '前入住', dead: dead(x), order: x.usedOrderId || '' })))
        .sort((a, b) => !!a.dead - !!b.dead),
      ledger: s.walletEntries.filter(own).slice().reverse().map(e => ({ id: e.id, name: ENTRY[e.type] || '调整', at: f.stamp(e.createdAt), amount: e.amount ? (e.amount > 0 ? '+' : '') + f.yuan(e.amount) : '', points: e.points ? (e.points > 0 ? '+' : '') + e.points + ' 分' : '', up: e.amount > 0 || e.points > 0 })),
      dist: d ? { code: d.code, text: '带来 ' + d.visits + ' 位，成交 ' + f.yuan(d.sales) + '，佣金 ' + f.yuan(d.commission) } : null,
      from: from ? (fromWho ? fromWho.name : from.code) : ''
    }
  },
  pickSeg(e) { this.setData({ seg: e.detail.value }) },
  open(e) { const id = e.currentTarget.dataset.id; if (id) wx.navigateTo({ url: '/pages/order/index?id=' + id }) },
  call() { wx.makePhoneCall({ phoneNumber: this.data.c.phone, fail() {} }) },
  book() { wx.navigateTo({ url: '/pages/booking/index?customerId=' + this.q.id }) },
  edit() {
    const c = this.me()
    this.sheet({
      title: '编辑资料', ok: '保存', values: { name: c.name, phone: c.phone, tags: c.tags.join('，') },
      fields: [{ k: 'name', label: '姓名' }, { k: 'phone', label: '手机号', type: 'tel' }, { k: 'tags', label: '标签', opt: true, keep: true, ph: '用逗号隔开' }],
      submit: v => store.act('saveCustomer', { id: c.id, name: v.name, phone: v.phone, tags: splitTags(v.tags) }), done: '已保存'
    })
  },
  join() {
    const c = this.me()
    this.sheet({
      title: '办理会员卡', sub: '自动发放新会员礼券', ok: '办卡', values: { name: c.name, phone: c.phone },
      fields: [{ k: 'name', label: '姓名' }, { k: 'phone', label: '手机号', type: 'tel' }],
      submit: v => store.act('joinMember', { customerId: c.id, name: v.name, phone: v.phone }), done: '已转为会员'
    })
  },
  setLevel() {
    const c = this.me()
    this.sheet({
      title: '调整会员等级', sub: '消费达标也会自动升级，不会自动降级', ok: '保存', values: { level: c.level },
      fields: [{ k: 'level', label: '等级', type: 'chips', options: store.data.memberLevels.filter(l => l.level).map(l => ({ value: l.level, label: l.name + ' ' + f.zhe(l.discount) })) }],
      submit: v => store.act('setLevel', { customerId: c.id, level: v.level }), done: '等级已调整'
    })
  },
  recharge() {
    this.sheet({
      title: '会员充值', message: '请先在前台实际收款。这里只记门店账，不会向客人扣款。', ok: '记入余额',
      fields: [{ k: 'amount', label: '金额', type: 'number', unit: '元', min: .01 }],
      submit: v => store.act('recharge', { customerId: this.q.id, amount: v.amount }), done: '余额已增加'
    })
  },
  coupon() {
    const s = store.data
    const has = s.coupons.filter(x => x.customerId === this.q.id).map(x => x.templateId)
    const list = s.couponTemplates.filter(t => !t.registration && t.end >= s.today)
    if (!list.length) return wx.showToast({ title: '还没有进行中的券活动', icon: 'none' })
    this.sheet({
      title: '发一张优惠券', sub: '每个活动每人限一张',
      items: list.map(t => ({
        label: face(t) + '  ' + t.name, desc: has.includes(t.id) ? '已领过' : (t.minSpend ? '满 ' + f.yuan(t.minSpend) + ' 可用，' : '') + f.md(t.start) + ' – ' + f.md(t.end), off: has.includes(t.id), why: '这位客人已领过',
        run: () => this.act('claimCoupon', { customerId: this.q.id, templateId: t.id }, '券已发放')
      }))
    })
  },
  voucher() {
    this.sheet({
      title: '售预售券', message: '请先在前台实际收款。这里只记门店账，不会向客人扣款。', ok: '发券',
      fields: [{ k: 'amount', label: '面额', type: 'number', unit: '元', min: .01 }, { k: 'end', label: '有效期至', type: 'date', opt: true, ph: '默认 90 天', min: store.data.today }],
      submit: v => store.act('issueVoucher', Object.assign({ customerId: this.q.id, amount: v.amount }, v.end ? { end: v.end } : {})),
      after: r => this.sheet({ title: '预售券已发放', message: '券码 ' + r.code + '，可抵房费 ' + f.yuan(r.amount) + '，' + f.md(r.end) + '前有效。', ok: '复制券码', after: () => wx.setClipboardData({ data: r.code }) })
    })
  },
  distribute() { this.act('applyDistributor', { customerId: this.q.id }, '已开通分销') },
  refer() {
    this.sheet({ title: '绑定推荐人', sub: '只能绑定一次，不能填自己的码', ok: '绑定', fields: [{ k: 'code', label: '邀请码' }], submit: v => store.act('applyReferral', { customerId: this.q.id, code: v.code.toUpperCase() }), done: '已绑定' })
  },
  copyCode() { wx.setClipboardData({ data: this.data.dist.code }) }
})
