'use strict'

const { createHash, timingSafeEqual } = require('node:crypto')
const { assert, date, addDays, localDay } = require('./common')
const { dispatch } = require('./actions')
const { daily } = require('./domains/stay')

const digest = value => createHash('sha256').update(value).digest()
const orderFields = ['externalId','roomIds','checkIn','checkOut','guest','phone','breakfast','note']

function credentials(keys) {
  assert(keys && typeof keys === 'object' && !Array.isArray(keys), '渠道凭据配置应为对象')
  const entries = []
  for (const [channel, secret] of Object.entries(keys)) {
    assert(typeof secret === 'string' && /^[A-Za-z0-9._~+\/=\-]{32,512}$/.test(secret), '渠道令牌长度或格式无效')
    const hash = digest(secret)
    assert(!entries.some(e => timingSafeEqual(e.hash, hash)), '各渠道必须使用独立令牌')
    entries.push({channel,hash})
  }
  return entries
}

function inventory(s, channel, query, today) {
  assert(s.channels.slice(2).includes(channel),'渠道身份无效',401)
  assert(query.size === 2 && query.has('start') && query.has('end'), '请指定唯一的 start、end')
  const start = date(query.get('start'))
  const end = date(query.get('end'))
  assert(start >= today && end > start && Date.parse(end)-Date.parse(start) <= 90*86400000,
    '请查询今天起的未来房晚，每次不超过 90 晚')
  const closed = new Set(s.channelBlocks.filter(row => row.channel === channel)
    .map(row => row.date + '/' + row.roomId))
  const nights = []
  for (let day = start; day < end; day = addDays(day,1)) {
    // 共用单日房态的占用与改价规则，只返回本渠道可售的房晚。
    for (const room of daily(s,day).rooms) {
      if (room.occupancy === 'available' && !closed.has(day + '/' + room.id)) {
        nights.push({roomId:room.id,date:day,type:room.type,price:room.price})
      }
    }
  }
  return {channel,start,end,nights}
}

function payload(params, cancel) {
  const fields = cancel ? ['externalId'] : orderFields
  assert(params && Object.keys(params).every(k => fields.includes(k)), '包含不允许的渠道字段')
  const {externalId,roomIds,checkIn,checkOut,guest,phone,breakfast = 0,note = ''} = params
  assert(typeof externalId === 'string' && /^[\w.-]{1,80}$/.test(externalId),'请输入有效渠道订单号')
  if (cancel) return {externalId}
  assert(Array.isArray(roomIds) && roomIds.length && roomIds.every(room => typeof room === 'string'),
    '请指定房间列表')
  assert([guest,phone,note].every(v => typeof v === 'string'),'请填写联系人电话及有效备注')
  assert(Number.isInteger(breakfast) && breakfast >= 0 && breakfast <= 100,'早餐份数应为 0 至 100 的整数')
  return {externalId,roomIds,checkIn:date(checkIn),checkOut:date(checkOut),
    guest:guest.trim(),phone:phone.trim(),breakfast,note:note.trim()}
}

function receive(db, channel, params, cancel, now) {
  const data = payload(params,cancel)
  const name = cancel ? 'channel.cancel' : 'channel.import'
  // 渠道和动作参与幂等键，外部令牌轮换、客户端重试均不能重复写入。
  const key = JSON.stringify([name,channel,data.externalId])
  const hash = digest(JSON.stringify(data)).toString('hex')
  const {state,result,replayed} = db.write({key,hash}, s => {
    assert(s.channels.slice(2).includes(channel),'渠道身份无效',401)
    // 权限仅用于调用固定的 PMS 入单和撤单动作，身份和计价始终由服务端决定。
    const order = dispatch(s,{role:'staff',now},name,{...data,channel})
    return order.id
  })
  // 重放时读当前状态。已撤销订单不会在重复请求中被报告成仍然有效。
  const order = state.orders.find(o => o.id === result && o.channel === channel)
  assert(order,'渠道订单关联异常',409)
  return {channel,externalId:data.externalId,status:order.status,roomTotal:order.roomTotal,replayed}
}

function makeChannelHandler({keys = {}} = {}) {
  const entries = credentials(keys)
  return (db,req,url,params) => {
    assert(entries.length,'未启用渠道接口',404)
    const token = req.headers.authorization?.match(/^Bearer ([^ ]+)$/)?.[1] || ''
    const presented = digest(token)
    let channel
    for (const entry of entries) {
      if (timingSafeEqual(entry.hash,presented)) channel = entry.channel
    }
    assert(channel,'渠道身份无效',401)
    const now = new Date().toISOString()
    if (req.method === 'GET' && url.pathname === '/api/channel/inventory') {
      return {data:inventory(db.read(),channel,url.searchParams,localDay(now))}
    }
    const cancel = url.pathname === '/api/channel/cancel'
    assert(req.method === 'POST' && (cancel || url.pathname === '/api/channel/order'),'未找到渠道接口',404)
    assert(!url.search,'渠道订单不接受查询参数')
    return {data:receive(db,channel,params,cancel,now)}
  }
}

module.exports = { makeChannelHandler }
