const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')
const g = require('../../lib/guest')

const ENTRY = { recharge: '充值', purchase: '消费', reward: '消费积分', settle: '结算' }
const face = c => c.type === 'cash' ? f.yuan(c.value) : f.zhe(c.value)
const signed = n => (n > 0 ? '+' : '') + f.yuan(n)

page({
  data: { seg: 'ticket', segs: [{ value: 'ticket', label: '券' }, { value: 'ledger', label: '明细' }, { value: 'share', label: '邀请' }] },
  onLoad(q) { if (q.seg) this.setData({ seg: q.seg }) },
  onShow() {
    // 从“去办卡”进入时直接打开办卡表单，只弹一次
    if (!this.q.join || this._asked || !store.data || store.role !== 'guest') return
    this._asked = true
    const me = store.data.customers[0]
    if (me && !me.level) setTimeout(() => this.join(), 350)
  },
  render(s) {
    const L = s.role === 'guest' ? g.level(s) : null
    if (!L) return { me: null }
    const me = L.me, d = s.distributors[0]
    const mine = s.coupons.map(c => c.templateId)
    const info = c => (c.minSpend ? '满 ' + f.yuan(c.minSpend) + ' 可用' : '无门槛') + '，' + (c.start > s.today ? f.md(c.start) + ' – ' : '') + f.md(c.end) + '前有效'
    const dead = x => x.usedOrderId ? '已使用' : x.end < s.today ? '已过期' : ''
    return {
      demo: store.demo,
      me: { level: me.level, levelName: L.cur.name, zhe: f.zhe(me.discount), balance: f.yuan(me.balance), points: me.points },
      levels: s.memberLevels.filter(l => l.level).map(l => ({ name: l.name, zhe: f.zhe(l.discount), need: l.threshold ? '累计 ' + f.yuan(l.threshold) : '办卡即得', on: l.level === me.level })),
      claim: s.couponTemplates.filter(c => !c.registration && c.end >= s.today && !mine.includes(c.id)).map(c => ({ id: c.id, name: c.name, face: face(c), info: info(c) })),
      coupons: s.coupons.map(c => ({ id: c.id, name: c.name, face: face(c), info: info(c), dead: dead(c), order: c.usedOrderId || '' })).sort((a, b) => !!a.dead - !!b.dead),
      vouchers: s.vouchers.map(v => ({ id: v.id, code: v.code, face: f.yuan(v.amount), info: f.md(v.end) + '前入住', dead: dead(v), order: v.usedOrderId || '' })).sort((a, b) => !!a.dead - !!b.dead),
      entries: s.walletEntries.slice().reverse().map(e => ({ id: e.id, name: ENTRY[e.type] || '调整', at: f.stamp(e.createdAt), amount: e.amount ? signed(e.amount) : '', points: e.points ? (e.points > 0 ? '+' : '') + e.points + ' 分' : '', up: e.amount > 0 || e.points > 0 })),
      dist: d ? { code: d.code, visits: d.visits, sales: f.yuan(d.sales), commission: f.yuan(d.commission) } : null,
      comms: s.commissions.slice().reverse().map(c => ({ id: c.id, amount: f.yuan(c.amount), at: f.stamp(c.createdAt) })),
      referred: !!me.referred
    }
  },
  pick(e) { this.setData({ seg: e.detail.value }) },
  join() {
    const me = store.data.customers[0]
    this.sheet({
      title: '办理会员卡', sub: '免费办理，办好即送新会员礼券', ok: '办卡', values: { name: me.name, phone: me.phone },
      fields: [{ k: 'name', label: '姓名' }, { k: 'phone', label: '手机号', type: 'tel' }],
      submit: v => store.act('joinMember', { name: v.name, phone: v.phone }), done: '会员卡办好了'
    })
  },
  recharge() {
    this.sheet({
      title: '会员充值', message: '这里是演示记账，不会真的扣款。', ok: '充值',
      fields: [
        { k: 'pick', label: '金额', type: 'chips', opt: true, options: [500, 1000, 3000].map(v => ({ value: v, label: f.yuan(v) })) },
        { k: 'amount', label: '其他金额', type: 'number', unit: '元', opt: true, min: .01, show: v => !v.pick }
      ],
      submit: v => {
        const amount = v.pick || v.amount
        if (!amount) throw new Error('请选择或填写金额')
        return store.act('recharge', { amount })
      },
      done: '余额已增加'
    })
  },
  claim(e) { this.act('claimCoupon', { templateId: e.currentTarget.dataset.id }, '已放进卡包') },
  voucher() {
    this.sheet({
      title: '买预售券', message: '先备好房费，订房时抵扣。每单用一张，超出部分不退，90 天内有效。这里是演示购买，不会真的扣款。', ok: '购买',
      fields: [{ k: 'amount', label: '面额', type: 'chips', options: [100, 300, 500].map(v => ({ value: v, label: f.yuan(v) })) }], values: { amount: 300 },
      submit: v => store.act('issueVoucher', { amount: v.amount }), done: '已放进卡包'
    })
  },
  open(e) { const id = e.currentTarget.dataset.id; if (id) wx.navigateTo({ url: '/pages/order/index?id=' + id }) },
  copy() { wx.setClipboardData({ data: this.data.dist.code }) },
  apply() { this.act('applyDistributor', {}, '邀请码已开通') },
  refer() {
    this.sheet({ title: '填写邀请码', sub: '只能绑定一次', ok: '绑定', fields: [{ k: 'code', label: '邀请码' }], submit: v => store.act('applyReferral', { code: v.code.toUpperCase() }), done: '已绑定' })
  },
  onShareAppMessage() {
    const d = this.data.dist
    return { title: '来栖湖山居住两天' + (d ? '，邀请码 ' + d.code : ''), path: '/pages/guest/index' }
  }
})
