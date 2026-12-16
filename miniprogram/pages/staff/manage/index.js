const { tab } = require('../../../lib/page')
const store = require('../../../lib/store')
const f = require('../../../lib/fmt')

const ICON = { housekeeping: 'broom', breakfast: 'coffee', rates: 'tag', channels: 'link', rooms: 'door', owners: 'key', products: 'bowl', stock: 'box', verify: 'scan', codes: 'qr', members: 'users', companies: 'building', distribution: 'ticket', reports: 'chart', audit: 'moon', logs: 'clock', settings: 'gear' }

tab({
  data: { r: null, bars: [] },
  render(s) {
    const key = s.today + '/' + s.revision // 跨日也要重新取数
    if (this._key !== key) {
      this._key = key
      const from = f.addDays(s.today, -6)
      store.get('/api/reports?start=' + from + '&end=' + s.today).then(w => {
        const day = {}
        w.byDay.forEach(x => { day[x.name] = x.amount })
        const max = Math.max(1, ...w.byDay.map(x => x.amount))
        const bars = []
        for (let d = from; d <= s.today; d = f.addDays(d, 1)) bars.push({ d, w: d === s.today ? '今' : f.week(d).slice(1), h: Math.max(4, Math.round((day[d] || 0) / max * 100)), on: d === s.today })
        this.setData({ bars, week: f.yuan(w.received) })
      }, () => this.setData({ bars: [], week: '' }))
      store.get('/api/reports?start=' + s.today + '&end=' + s.today).then(r => this.setData({
        r: { received: f.yuan(r.received), sales: f.yuan(r.sales), unpaid: f.yuan(r.unpaid), occ: Math.round(r.occupancy * 10) / 10, n: r.orderCount }
      }), () => { this._key = ''; this.setData({ r: null }) })
    }
    const d = s.daily || {}
    const dirty = s.rooms.filter(r => r.status === 'dirty').length
    const pend = s.tasks.filter(t => t.status === 'pending').length
    const yesterday = f.addDays(s.today, -1)
    const audited = s.audits.some(a => a.date === yesterday)
    const low = s.products.filter(p => p.kind === 'shop' && p.stock <= 5).length
    const warn = s.companies.filter(c => c.warning).length
    const bf = d.breakfast || { remaining: 0, expected: 0 }
    const g = (title, rows) => ({ title, rows: rows.map(([name, url, note, hot]) => ({ name, icon: ICON[url], url: '/pages/' + url + '/index', note: note || '', hot: !!hot })) })
    return {
      groups: [
        g('住宿', [
          ['保洁', 'housekeeping', dirty ? dirty + ' 间待打扫' + (pend ? '，已派 ' + pend : '') : '房间都干净', dirty > pend],
          ['早餐', 'breakfast', bf.expected ? '还剩 ' + bf.remaining + ' 份' : '今日无早餐'],
          ['房价与开关房', 'rates'],
          ['渠道订单', 'channels'],
          ['房间档案', 'rooms', s.rooms.length + ' 间'],
          ['房东分账', 'owners', s.owners.length ? s.owners.length + ' 位' : '']
        ]),
        g('店铺', [
          ['商品与价格', 'products', s.products.filter(p => p.soldOut).length ? s.products.filter(p => p.soldOut).length + ' 件沽清' : ''],
          ['库存', 'stock', low ? low + ' 件快卖完' : '', low],
          ['核销', 'verify'],
          ['桌码与点单码', 'codes']
        ]),
        g('客人', [
          ['客户与会员', 'members', s.customers.length + ' 位'],
          ['企业客户', 'companies', warn ? warn + ' 家额度预警' : '', warn],
          ['优惠与分销', 'distribution']
        ]),
        g('账目', [
          ['营业报表', 'reports'],
          ['夜审', 'audit', audited ? '昨日已审' : '昨日未审', !audited],
          ['操作记录', 'logs'],
          ['服务与连接', 'settings']
        ])
      ]
    }
  }
})
