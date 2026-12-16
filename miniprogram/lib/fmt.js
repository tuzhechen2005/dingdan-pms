const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function yuan(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100
  const [i, d] = Math.abs(v).toFixed(2).split('.')
  const s = i.replace(/\B(?=(\d{3})+$)/g, ',')
  return (v < 0 ? '-' : '') + '¥' + s + (d === '00' ? '' : '.' + d)
}
const utc = d => new Date(d + 'T00:00:00Z')
const addDays = (d, n) => new Date(utc(d).getTime() + n * 864e5).toISOString().slice(0, 10)
const nights = (a, b) => Math.round((utc(b) - utc(a)) / 864e5)
const dow = d => utc(d).getUTCDay()
const week = d => WEEK[dow(d)]
const md = d => d ? Number(d.slice(5, 7)) + '月' + Number(d.slice(8, 10)) + '日' : ''
const md2 = d => d ? Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10)) : ''
// ISO 时间戳 → 上海时间
const sh = iso => new Date(new Date(iso).getTime() + 8 * 36e5).toISOString()
const stamp = iso => iso ? md2(sh(iso).slice(0, 10)) + ' ' + sh(iso).slice(11, 16) : ''
const localDate = iso => iso ? sh(iso).slice(0, 10) : ''
const hour = () => Number(sh(new Date().toISOString()).slice(11, 13))
function rel(d, today) {
  const n = nights(today, d)
  return n === 0 ? '今天' : n === 1 ? '明天' : n === 2 ? '后天' : n === -1 ? '昨天' : ''
}
const zhe = d => !d || d >= 1 ? '' : Math.round(d * 1000) / 100 + '折'

const KIND = { stay: '住宿', dining: '餐饮', shop: '商超', activity: '娱乐', venue: '场地', package: '套餐' }
const STATUS = {
  stay: { reserved: '待入住', active: '在住', completed: '已离店', cancelled: '已取消' },
  dining: { reserved: '已预约', active: '进行中', completed: '已完成', cancelled: '已退单' },
  shop: { reserved: '待取货', active: '待交付', completed: '已交付', cancelled: '已取消' },
  other: { reserved: '待核销', active: '进行中', completed: '已使用', cancelled: '已取消' }
}
const PAY = { unpaid: '待付款', paid: '已付清', attached: '已挂房账', credit: '企业挂账' }
const METHOD = { cash: '现金', wechat: '微信', alipay: '支付宝', qr: '收款码', balance: '会员余额', points: '积分', credit: '企业挂账', company: '企业余额' }
const SOURCE = { front: '前台', table: '桌码', reserve: '预约', qr: '统一码', online: '线上' }
const ROOM = { clean: '空净', dirty: '脏房', repair: '维修', hold: '保留' }
const statusText = o => (STATUS[o.kind] || STATUS.other)[o.status] || o.status

module.exports = { yuan, addDays, nights, dow, week, md, md2, stamp, localDate, hour, rel, zhe, KIND, PAY, METHOD, SOURCE, ROOM, statusText, WEEK }
