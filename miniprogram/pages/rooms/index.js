const { page } = require('../../lib/page')
const store = require('../../lib/store')
const { ofBuilding } = require('../../lib/landscape')
const { yuan, ROOM } = require('../../lib/fmt')

const open = o => o.kind === 'stay' && (o.status === 'reserved' || o.status === 'active')

page({
  data: { guest: false, groups: [], total: 0 },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const groups = []
    s.rooms.forEach(r => {
      let g = groups.find(x => x.name === r.building)
      if (!g) groups.push(g = { name: r.building, scene: ofBuilding(r.building), rooms: [] })
      const orders = s.orders.filter(o => open(o) && o.roomIds.includes(r.id))
      const inhouse = orders.some(o => o.status === 'active')
      g.rooms.push({
        id: r.id, name: r.name, type: r.type, price: yuan(r.price),
        state: inhouse ? '在住' : ROOM[r.status], cls: inhouse ? 'active' : r.status === 'dirty' ? 'ochre' : r.status === 'clean' ? 'woods' : '',
        booked: orders.length ? orders.length + ' 张未离店订单' : ''
      })
    })
    return { guest: false, groups, total: s.rooms.length }
  },
  form(room) {
    const s = store.data
    const locked = room && s.orders.some(o => open(o) && o.roomIds.includes(room.id))
    const uniq = k => Array.from(new Set(s.rooms.map(r => r[k])))
    const NEW = '__new'
    const pick = (k, label) => [
      { k, label, type: 'chips', options: uniq(k).concat({ value: NEW, label: '新建' }) },
      { k: k + 'New', label: '新' + label, show: v => v[k] === NEW }
    ]
    this.sheet({
      title: room ? room.name + ' 房' : '新增房间',
      sub: locked ? '有未离店订单，目前只能调整基础价' : '',
      fields: (locked ? [] : [{ k: 'name', label: '房号' }].concat(pick('building', '楼栋'), pick('type', '房型')))
        .concat({ k: 'price', label: '基础价', type: 'number', unit: '元/晚', hint: '指定日期的价格在「房价与渠道」里设置' }),
      values: room || {},
      ok: '保存',
      done: '已保存',
      submit: v => {
        const p = { price: v.price }
        if (room) p.id = room.id
        if (!locked) {
          p.name = v.name
          p.building = v.building === NEW ? v.buildingNew : v.building
          p.type = v.type === NEW ? v.typeNew : v.type
        }
        return store.act('room.save', p)
      }
    })
  },
  add() { this.form() },
  tap(e) {
    const room = store.data.rooms.find(r => r.id === e.currentTarget.dataset.id)
    this.sheet({
      title: room.name + ' 房',
      sub: room.building + '，' + room.type,
      items: [
        { label: '编辑档案', desc: '房号、楼栋、房型与基础价', run: () => this.form(room) }
      ].concat(Object.keys(ROOM).map(k => ({
        label: '设为' + ROOM[k], on: room.status === k, off: room.status === k,
        desc: { repair: '停用，不可预订', hold: '暂不对外销售' }[k] || '',
        run: () => this.act('room.status', { roomId: room.id, status: k }, room.name + ' 已设为' + ROOM[k])
      })))
    })
  }
})
