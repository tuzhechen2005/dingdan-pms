'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { generateKeyPairSync, randomUUID, sign, verify } = require('node:crypto')
const { alipayConfig, makeAlipay } = require('../backend/alipay')

// Both roles use synthetic key pairs generated for this process. All requests use a local transport.
const pair = () => generateKeyPairSync('rsa',{modulusLength:2048})
const merchant = pair()
const provider = pair()
const env = {
  ALIPAY_APP_ID:'0000000000000011', ALIPAY_SELLER_ID:'2088000000000000',
  ALIPAY_PRIVATE_KEY:merchant.privateKey.export({type:'pkcs8',format:'pem'}),
  ALIPAY_PUBLIC_KEY:provider.publicKey.export({type:'spki',format:'pem'})
}
const order = {outTradeNo:'PMS_0001',amount:128.05,subject:'测试餐单'}
const qr = {out_trade_no:order.outTradeNo,qr_code:'https://qr.alipay.com/test-only'}
const paid = {
  out_trade_no:order.outTradeNo,total_amount:'128.05',
  trade_status:'TRADE_SUCCESS',trade_no:'000000000000001'
}

function reply(data,{stale=false,corrupt=false,unsigned=false,status=200} = {}) {
  const body = typeof data === 'string' ? data : JSON.stringify(data,null,2)
  const timestamp = String(Date.now() - (stale ? 3600000 : 0))
  const nonce = randomUUID()
  const signature = sign('sha256',Buffer.from([timestamp,nonce,body,''].join('\n')),provider.privateKey)
  const headers = {'alipay-timestamp':timestamp,'alipay-nonce':nonce}
  if (!unsigned) headers['alipay-signature'] = signature.toString('base64')
  return new Response(corrupt ? body + ' ' : body,{headers,status})
}

function gateway(transport, config = {}) {
  return makeAlipay({...alipayConfig(env),...config,transport})
}

test('支付宝凭据缺失默认关闭，部分配置、无效 PEM 或复用应用公钥拒绝初始化', () => {
  assert.equal(alipayConfig({}),null)
  assert.throws(() => alipayConfig({ALIPAY_APP_ID:env.ALIPAY_APP_ID}))
  const offline = async () => { throw Error('不应发起请求') }
  assert.throws(() => gateway(offline,{privateKey:'invalid'}),/RSA/)
  assert.throws(() => gateway(offline,{alipayPublicKey:merchant.publicKey.export({type:'spki',format:'pem'})}),/RSA/)
  assert.throws(() => gateway(offline,{sellerId:'bad'}),/商户/)
  const escaped = alipayConfig({...env,ALIPAY_PRIVATE_KEY:env.ALIPAY_PRIVATE_KEY.replaceAll('\n','\\n')})
  assert.equal(escaped.privateKey,env.ALIPAY_PRIVATE_KEY)
})

test('支付宝 V3 请求签名可独立验证，二维码只表示预创建，商户绑定回传后查单收款', async () => {
  const sent = []
  const api = gateway(async (url,init) => {
    sent.push({url,...init})
    return sent.length === 1 ? reply(qr) : reply({...paid,passback_params:JSON.parse(sent[0].body).passback_params})
  })
  assert.deepEqual(await api.precreate(order),{outTradeNo:order.outTradeNo,qrCode:qr.qr_code})
  assert.deepEqual(await api.query(order),{outTradeNo:order.outTradeNo,status:'paid',amount:128.05,tradeNo:paid.trade_no})
  assert.equal(sent.length,2)
  const ids = new Set()
  for (const [i,request] of sent.entries()) {
    const path = '/v3/alipay/trade/' + (i ? 'query' : 'precreate')
    assert.equal(request.url,'https://openapi.alipay.com'+path)
    assert.equal(request.method,'POST')
    assert.equal(request.redirect,'error')
    const headers = new Headers(request.headers)
    const match = headers.get('authorization').match(/^ALIPAY-SHA256withRSA (app_id=\d+,nonce=[\w-]+,timestamp=\d{13}),sign=(.+)$/)
    assert.ok(match)
    assert.ok(match[1].startsWith('app_id='+env.ALIPAY_APP_ID+','))
    assert.ok(headers.get('alipay-request-id'))
    ids.add(headers.get('alipay-request-id'))
    const bytes = Buffer.from([match[1], 'POST', path, request.body, ''].join('\n'))
    assert.ok(verify('sha256',bytes,merchant.publicKey,Buffer.from(match[2],'base64')))
  }
  assert.equal(ids.size,2)
  const payload = JSON.parse(sent[0].body)
  assert.equal(payload.out_trade_no,order.outTradeNo)
  assert.equal(payload.seller_id,env.ALIPAY_SELLER_ID)
  assert.equal(payload.total_amount,'128.05')
  assert.equal(payload.subject,order.subject)
  assert.equal(payload.timeout_express,'5m')
  assert.ok(payload.passback_params)
  assert.deepEqual(JSON.parse(sent[1].body),{out_trade_no:order.outTradeNo})
})

test('支付宝查单区分等待、关闭、完成、买家已付卖家未收，状态未知时不入账', async () => {
  const check = fields => gateway(async () => reply({...paid,seller_id:env.ALIPAY_SELLER_ID,...fields})).query(order)
  for (const [trade_status,status] of [
    ['WAIT_BUYER_PAY','pending'], ['TRADE_CLOSED','closed'], ['TRADE_FINISHED','paid']
  ]) assert.equal((await check({trade_status})).status,status)
  assert.equal((await check({additional_status:'SELLER_NOT_RECEIVED'})).status,'pending')
  await assert.rejects(check({trade_status:'UNKNOWN'}))
  await assert.rejects(check({trade_status:'TRADE_CLOSED',send_pay_date:'2026-01-01 12:00:00'}))
  await assert.rejects(check({credit_pay_mode:'creditAdvanceV2'}))
})

test('支付宝付款时间按北京时间解析，不接受自动进位或含糊日期', async () => {
  const query = send_pay_date => gateway(async () =>
    reply({...paid,seller_id:env.ALIPAY_SELLER_ID,send_pay_date})).query(order)
  assert.equal((await query('2026-09-18 23:59:59')).successTime,'2026-09-18T23:59:59+08:00')
  for (const invalid of ['2026-02-30 12:00:00', '2026-09-18 24:00:00', '2026-09-18', 123, '']) {
    await assert.rejects(query(invalid), {status:502})
  }
})

test('即使签名有效，商户、单号、金额、币种或绑定标识异常也不能收款', async () => {
  for (const change of [
    {seller_id:'2088000000000001'}, {app_id:'0000000000000012'}, {out_trade_no:'OTHER'},
    {total_amount:'128.06'}, {total_amount:'128.050'}, {total_amount:'1.2805e2'}, {total_amount:undefined},
    {trade_no:''}, {seller_id:undefined}, {passback_params:'wrong'}, {trans_currency:'USD'}, {code:'BAD'}
  ]) {
    const api = gateway(async () => reply({...paid,seller_id:env.ALIPAY_SELLER_ID,...change}))
    await assert.rejects(api.query(order), {status:502})
  }
})

test('签名丢失、数据被改动、响应超时、HTTP 或解析异常时拒绝成功', async () => {
  for (const options of [{stale:true},{corrupt:true},{unsigned:true},{status:400}]) {
    const api = gateway(async () => reply({...paid,seller_id:env.ALIPAY_SELLER_ID},options))
    await assert.rejects(api.query(order), {status:502})
  }
  await assert.rejects(gateway(async () => reply('invalid')).query(order), {status:502})
  await assert.rejects(gateway(async () => {throw Object.assign(Error('PRIVATE-DATA'),{status:502})}).precreate(order),
    err => err.status === 502 && !err.message.includes('PRIVATE-DATA'))
})

test('支付宝预创建拒绝错误交易、来源异常的二维码，非法请求不触发传输', async () => {
  for (const change of [
    {out_trade_no:'OTHER'}, {qr_code:'https://qr.alipay.com.example.invalid/a'},
    {qr_code:'https://qr.alipay.com@sample.invalid/'}, {qr_code:''}, {total_amount:'1.00'},
    {seller_id:'2088000000000001'}
  ]) {
    await assert.rejects(gateway(async () => reply({...qr,...change})).precreate(order), {status:502})
  }
  let calls = 0
  const api = gateway(async () => {calls++; return reply(qr)})
  for (const change of [{amount:0},{amount:1.001},{amount:NaN},{outTradeNo:'X/Y'},{subject:'X&Y'}]) {
    await assert.rejects(api.precreate({...order,...change}), {status:400})
  }
  assert.equal(calls,0)
})
