const { page } = require('../../lib/page')
const { md, week, rel, stamp, localDate, METHOD } = require('../../lib/fmt')

const NAME = {
  'room.book': '新建预订', 'room.cancel': '取消预订', 'room.checkIn': '办理入住', 'room.checkOut': '办理退房', 'room.save': '房间档案', 'room.status': '变更房态',
  'room.rate': '调整房价', 'room.channel': '渠道开关房', 'room.cleaner': '保洁员', 'room.assign': '保洁派单', 'room.clean': '保洁完工', 'room.breakfast': '早餐核销',
  'room.owner': '绑定房东', 'room.withdraw': '房东提现', 'room.share': '房东分成', 'room.audit': '夜审', 'channel.import': '渠道订单', 'channel.cancel': '渠道撤单',
  'order.pay': '收款', 'trade.create': '消费下单', 'trade.edit': '修改菜单', 'trade.verify': '核销', 'trade.cancel': '退单', 'trade.attach': '挂房账',
  'product.save': '商品资料', 'stock.move': '库存变动', 'stock.import': '库存导入', saveCustomer: '客户资料', setLevel: '调整等级', joinMember: '会员开卡',
  saveCouponTemplate: '优惠券活动', claimCoupon: '领券', recharge: '充值', saveCompany: '企业资料', settleCompany: '企业结算', applyDistributor: '开通分销',
  applyReferral: '绑定推荐人', issueVoucher: '售出预售券', redeemVoucher: '使用预售券', releaseVoucher: '退回预售券'
}
const AREA = {
  stay: ['room.book', 'room.cancel', 'room.checkIn', 'room.checkOut', 'room.breakfast', 'channel.import', 'channel.cancel'],
  room: ['room.save', 'room.status', 'room.rate', 'room.channel', 'room.cleaner', 'room.assign', 'room.clean'],
  money: ['order.pay', 'recharge', 'settleCompany', 'room.share', 'room.withdraw', 'room.owner', 'room.audit'],
  trade: ['trade.create', 'trade.edit', 'trade.verify', 'trade.cancel', 'trade.attach', 'product.save', 'stock.move', 'stock.import']
}
const TABS = [['', '全部'], ['stay', '住宿'], ['room', '房务'], ['money', '账务'], ['trade', '消费'], ['crm', '客户']].map(([value, label]) => ({ value, label }))
const LV = ['散客', '银卡', '金卡', '黑金卡']

page({
  data: { guest: false, area: '', word: '', n: 80, tabs: TABS, groups: [], more: false },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const { area, word, n } = this.data
    const names = {}
    s.customers.forEach(c => { names[c.id] = c.name })
    s.companies.forEach(c => { names[c.id] = c.name })
    s.couponTemplates.forEach(t => { names[t.id] = t.name })
    s.coupons.forEach(c => { names[c.id] = (names[c.customerId] || '') + ' ' + c.name })
    s.vouchers.forEach(v => { names[v.id] = (names[v.customerId] || '') + ' ' + v.code })
    s.distributors.forEach(d => { names[d.id] = (names[d.customerId] || '') + ' ' + d.code })
    const orders = {}
    s.orders.forEach(o => { orders[o.id] = o.title })
    const say = l => {
      let t = l.detail
      if (l.action === 'setLevel') t = t.replace(/等级 (\d)$/, (_, i) => LV[i] || '')
      if (l.action === 'order.pay') t = t.replace(/ · (\w+) (?=¥)/, (_, m) => '，' + (METHOD[m] || m) + ' ')
      if (/^trade\.(create|edit|verify|cancel)/.test(l.action)) t = t.replace(/^\S+ /, '')
      return t.split(' ').map(w => orders[w] || names[w] || w).filter(Boolean).join(' ')
    }
    const known = [].concat(...Object.values(AREA))
    const rows = s.logs.filter(l => !area || (area === 'crm' ? !known.includes(l.action) : AREA[area].includes(l.action)))
      .map(l => ({ id: l.id, d: localDate(l.createdAt), at: stamp(l.createdAt).split(' ')[1], name: NAME[l.action] || '其他操作', text: say(l), guest: l.role === 'guest' }))
      .filter(r => !word || (r.name + r.text).includes(word.trim()))
    const groups = []
    rows.slice(0, n).forEach(r => {
      let g = groups[groups.length - 1]
      if (!g || g.d !== r.d) groups.push(g = { d: r.d, name: md(r.d), sub: rel(r.d, s.today) || week(r.d), rows: [] })
      g.rows.push(r)
    })
    return { guest: false, groups, more: rows.length > n }
  },
  onReachBottom() { if (this.data.more) { this.setData({ n: this.data.n + 80 }); this.update() } }
})
