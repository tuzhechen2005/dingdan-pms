const { page } = require('../../lib/page')
const store = require('../../lib/store')
const cfg = require('../../lib/config')

const WHO = { staff: ['门店员工', '房态、收银与经营'], guest: ['住客 李沐', '银卡会员，有预订和优惠券'], new: ['新客 林溪', '还没有入会'] }

page({
  data: { demo: store.demo, base: '', input: '', role: '', roles: [], state: '', msg: '' },
  onLoad() {
    this.setData({
      base: store.base, input: store.base, role: store.who,
      // 正式模式下身份来自微信登录，只区分住客端和员工端
      roles: store.demo
        ? Object.keys(cfg.TOKENS).map(k => ({ value: k, name: (WHO[k] || [k])[0], desc: (WHO[k] || ['', ''])[1] }))
        : [{ value: 'guest', name: '住客端', desc: '使用当前微信身份' }, { value: 'staff', name: '员工端', desc: '需在门店员工名单内' }]
    })
    this.check()
  },
  input(e) { if (!store.demo) return; this.setData({ input: e.detail.value.trim(), state: '' }) },
  probe(base) {
    return new Promise(resolve => {
      const t = Date.now()
      if (!/^https?:\/\/[^\s/]+/.test(base)) return resolve('地址要以 http:// 或 https:// 开头')
      wx.request({
        url: base.replace(/\/+$/, '') + '/api/health', timeout: 6000,
        success: r => resolve(r.statusCode === 200 && r.data && r.data.ok !== false ? Date.now() - t : '能连上，但不是本店的服务'),
        fail: () => resolve('连不上，请确认门店服务已启动')
      })
    })
  },
  async check() {
    const base = this.data.input
    this.setData({ state: 'ing', msg: '正在检测…' })
    const r = await this.probe(base)
    if (base !== this.data.input) return false
    const ok = typeof r === 'number'
    this.setData({ state: ok ? 'ok' : 'bad', msg: ok ? '连接正常，' + r + ' 毫秒' : r })
    return ok
  },
  async save() {
    if (!store.demo) return
    if (!(await this.check())) return
    store.setBase(this.data.input)
    this.setData({ base: store.base, input: store.base })
    store.refresh().catch(() => {})
    wx.showToast({ title: '已切换服务地址', icon: 'none' })
  },
  reset() { if (!store.demo) return; this.setData({ input: cfg.BASE }); this.check() },
  pick(e) {
    const role = e.currentTarget.dataset.v
    store.setRole(role)
    wx.reLaunch({ url: role === 'staff' ? '/pages/staff/index' : '/pages/guest/index' })
  }
})
