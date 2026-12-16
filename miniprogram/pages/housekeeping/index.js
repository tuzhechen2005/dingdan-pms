const { page } = require('../../lib/page')
const store = require('../../lib/store')
const { stamp, localDate } = require('../../lib/fmt')

page({
  data: { guest: false, wait: [], doing: [], done: [], team: [] },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const room = id => s.rooms.find(r => r.id === id) || { name: '', type: '', building: '' }
    const who = id => (s.cleaners.find(c => c.id === id) || { name: '' }).name
    const busy = new Set(), arriving = new Set()
    s.orders.forEach(o => {
      if (o.kind !== 'stay') return
      if (o.status === 'active') o.roomIds.forEach(id => busy.add(id))
      if (o.status === 'reserved' && o.checkIn <= s.today) o.roomIds.forEach(id => arriving.add(id))
    })
    const pending = s.tasks.filter(t => t.status === 'pending')
    const row = r => ({ roomId: r.id, name: r.name, desc: r.building + '，' + r.type, soon: arriving.has(r.id) })
    const first = (a, b) => b.soon - a.soon
    const wait = s.rooms.filter(r => r.status === 'dirty' && !busy.has(r.id) && !pending.some(t => t.roomId === r.id)).map(row).sort(first)
    const doing = pending.map(t => Object.assign(row(room(t.roomId)), { id: t.id, who: who(t.cleanerId), at: stamp(t.createdAt) })).sort(first)
    const done = s.tasks.filter(t => t.status === 'done' && localDate(t.completedAt) === s.today)
      .sort((a, b) => a.completedAt < b.completedAt ? 1 : -1)
      .map(t => ({ id: t.id, name: room(t.roomId).name, who: who(t.cleanerId), at: stamp(t.completedAt).split(' ')[1] }))
    return { guest: false, wait, doing, done, team: s.daily.housekeeping }
  },
  assign(e) {
    const only = e.currentTarget.dataset.id
    const s = store.data
    const load = id => s.tasks.filter(t => t.cleanerId === id && t.status === 'pending').length
    if (!s.cleaners.length) return this.addCleaner()
    const rooms = this.data.wait
    this.sheet({
      title: only ? rooms.find(r => r.roomId === only).name + ' 房派给谁' : '派保洁',
      fields: [
        { k: 'rooms', label: '房间', type: 'multi', options: rooms.map(r => ({ value: r.roomId, label: r.name + (r.soon ? ' 急' : '') })), show: () => !only },
        { k: 'cleanerId', label: '保洁员', type: 'chips', options: s.cleaners.map(c => ({ value: c.id, label: c.name + (load(c.id) ? '（手上 ' + load(c.id) + ' 间）' : '') })) }
      ],
      values: { rooms: rooms.map(r => r.roomId), cleanerId: s.cleaners.length === 1 ? s.cleaners[0].id : '' },
      ok: '派单', done: '已派单',
      submit: async v => {
        // 已派成功的房间会随数据刷新离开待派清单，重试时自动跳过
        for (const roomId of only ? [only] : v.rooms) {
          if (store.data.tasks.some(t => t.roomId === roomId && t.status === 'pending')) continue
          await store.act('room.assign', { roomId, cleanerId: v.cleanerId })
        }
      }
    })
  },
  finish(e) {
    const t = e.currentTarget.dataset
    this.act('room.clean', { taskId: t.id }, t.name + ' 已转为空净')
  },
  addCleaner() {
    this.sheet({
      title: '添加保洁员', fields: [{ k: 'name', label: '姓名' }], ok: '添加', done: '已添加',
      submit: v => store.act('room.cleaner', v)
    })
  }
})
