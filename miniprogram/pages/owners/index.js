const { page } = require('../../lib/page')
const store = require('../../lib/store')
const { yuan, stamp } = require('../../lib/fmt')

page({
  data: { guest: false, list: [], log: [], free: 0 },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const name = id => (s.rooms.find(r => r.id === id) || { name: '' }).name
    const taken = new Set()
    const list = s.owners.map(o => {
      o.roomIds.forEach(id => taken.add(id))
      const out = s.withdrawals.filter(w => w.ownerId === o.id).reduce((n, w) => n + w.amount, 0)
      return { id: o.id, name: o.name, percent: o.percent, rooms: o.roomIds.map(name).join('、'), balance: yuan(o.balance), raw: o.balance, out: out ? yuan(out) : '' }
    })
    const log = s.withdrawals.map(w => ({
      id: w.id, at: w.createdAt, time: stamp(w.createdAt), text: (s.owners.find(o => o.id === w.ownerId) || { name: '' }).name + ' 申请提现', amount: '-' + yuan(w.amount), tag: w.status === 'pending' ? '待打款' : ''
    })).concat(s.logs.filter(l => l.action === 'room.share').map(l => {
      const [room, share] = l.detail.split(' · ')
      const i = share.lastIndexOf(' 分成 ')
      return { id: l.id, at: l.createdAt, time: stamp(l.createdAt), text: share.slice(0, i) + '，' + room, amount: '+' + share.slice(i + 4), tag: '' }
    })).sort((a, b) => a.at < b.at ? 1 : -1)
    return { guest: false, list, log, free: s.rooms.length - taken.size }
  },
  add() {
    const s = store.data
    const taken = new Set([].concat(...s.owners.map(o => o.roomIds)))
    this.sheet({
      title: '绑定房东', sub: '退房时按比例把房费计入房东余额，挂房消费不分成',
      fields: [
        { k: 'name', label: '房东姓名' },
        { k: 'roomIds', label: '托管房间', type: 'multi', options: s.rooms.filter(r => !taken.has(r.id)).map(r => ({ value: r.id, label: r.name })) },
        { k: 'percent', label: '分成比例', type: 'number', unit: '%', min: 0.01, max: 100 }
      ],
      ok: '绑定', done: '已绑定', submit: v => store.act('room.owner', v)
    })
  },
  withdraw(e) {
    const o = this.data.list.find(x => x.id === e.currentTarget.dataset.id)
    this.sheet({
      title: o.name + ' 申请提现', sub: '可提 ' + o.balance,
      message: '这里只登记申请并冻结余额，不会自动打款，请财务线下转账。',
      fields: [{ k: 'amount', label: '金额', type: 'number', unit: '元', max: o.raw }],
      values: { amount: o.raw }, ok: '提交申请', done: '申请已登记',
      submit: v => store.act('room.withdraw', { ownerId: o.id, amount: v.amount })
    })
  }
})
