'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { generateKeyPairSync, createCipheriv, randomBytes, sign, verify } = require('node:crypto')
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { createWechatPay, fromEnv } = require('../backend/wechatpay')

// The local doubles use two independent, ephemeral RSA key pairs. No real credential or network.
const merchant = generateKeyPairSync('rsa', { modulusLength: 2048 })
const platform = generateKeyPairSync('rsa', { modulusLength: 2048 })
const now = Date.parse('2026-12-15T01:01:02Z')
const apiV3Key = randomBytes(16).toString('hex')
const config = {
  appid: 'wxLocalSample', mchid: '1000000000', serialNo: '0123456789ABCDEF',
  privateKey: merchant.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  publicKey: platform.publicKey.export({ type: 'spki', format: 'pem' }),
  publicKeyId: 'PUB_KEY_ID_0000000000000001',
  apiV3Key, notifyUrl: 'https://payments.example.invalid/api/wechat/notify',
  now: () => now, fetch: async () => { throw Error('unexpected network request') }
}
const order = { outTradeNo: 'test_123456', total: 2350, openid: 'local-payer', description: '度假村房费' }
const transaction = {
  appid: config.appid, mchid: config.mchid, out_trade_no: order.outTradeNo, trade_type: 'JSAPI',
  trade_state: 'SUCCESS', transaction_id: '000000000000111111', success_time: '2026-12-15T09:01:01+08:00',
  payer: { openid: order.openid }, amount: { currency: 'CNY', total: order.total, payer_total: 2040 }
}
const expected = {
  outTradeNo: order.outTradeNo, total: order.total, openid: order.openid, tradeState: 'SUCCESS',
  transactionId: transaction.transaction_id, successTime: transaction.success_time
}

function headers(raw, delta = 0) {
  const timestamp = String(now / 1000 + delta)
  const nonce = randomBytes(16).toString('hex')
  const message = [timestamp, nonce, raw, ''].join('\n')
  return {
    'Wechatpay-Nonce': nonce, 'Wechatpay-Timestamp': timestamp,
    'Wechatpay-Serial': config.publicKeyId,
    'Wechatpay-Signature-Type': 'WECHATPAY2-SHA256-RSA2048',
    'Wechatpay-Signature': sign('sha256', Buffer.from(message), platform.privateKey).toString('base64')
  }
}

function notification(data = transaction) {
  const nonce = randomBytes(6).toString('hex')
  const associated = 'transaction'
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(apiV3Key), Buffer.from(nonce))
  cipher.setAAD(Buffer.from(associated))
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final(), cipher.getAuthTag()])
  return {
    id: 'local-message-id', event_type: 'TRANSACTION.SUCCESS', resource_type: 'encrypt-resource',
    resource: {
      algorithm: 'AEAD_AES_256_GCM', original_type: 'transaction', nonce,
      associated_data: associated, ciphertext: encrypted.toString('base64')
    }
  }
}

function checkRequest(request, method, endpoint) {
  const { url, options } = request
  assert.equal(url, 'https://api.mch.weixin.qq.com' + endpoint)
  assert.equal(options.method, method)
  assert.equal(options.redirect, 'error')
  const h = new Headers(options.headers)
  assert.equal(h.get('Wechatpay-Serial'), config.publicKeyId)
  const auth = h.get('Authorization')
  assert.ok(auth.startsWith('WECHATPAY2-SHA256-RSA2048 '))
  const fields = Object.fromEntries([...auth.matchAll(/([a-z_]+)="([^"]+)"/g)].map(m => [m[1], m[2]]))
  assert.equal(fields.mchid, config.mchid)
  assert.equal(fields.serial_no, config.serialNo)
  assert.equal(fields.timestamp, String(now / 1000))
  const message = [method, endpoint, fields.timestamp, fields.nonce_str, options.body || '', ''].join('\n')
  assert.ok(verify('sha256', Buffer.from(message), merchant.publicKey, Buffer.from(fields.signature, 'base64')))
}

test('WP01 环境配置仅接受完整商户密钥与平台公钥，失败不回显私钥或路径', t => {
  assert.equal(fromEnv({ WX_APP_ID: config.appid }), null)
  assert.throws(() => fromEnv({ WECHAT_PAY_MCHID: config.mchid }))
  const dir = mkdtempSync(join(tmpdir(), 'dingdanpay-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const env = {
    WX_APP_ID: config.appid, WECHAT_PAY_MCHID: config.mchid,
    WECHAT_PAY_PRIVATE_KEY_PATH: join(dir, 'merchant.pem'), WECHAT_PAY_SERIAL_NO: config.serialNo,
    WECHAT_PAY_PUBLIC_KEY_PATH: join(dir, 'platform.pem'), WECHAT_PAY_PUBLIC_KEY_ID: config.publicKeyId,
    WECHAT_PAY_API_V3_KEY: apiV3Key, WECHAT_PAY_NOTIFY_URL: config.notifyUrl
  }
  assert.throws(() => fromEnv(env), error => !error.message.includes(dir))
  writeFileSync(env.WECHAT_PAY_PRIVATE_KEY_PATH, config.privateKey, { mode: 0o600 })
  writeFileSync(env.WECHAT_PAY_PUBLIC_KEY_PATH, config.publicKey, { mode: 0o600 })
  const gateway = fromEnv(env)
  assert.equal(gateway.appid, config.appid)
  assert.equal(gateway.mchid, config.mchid)
  assert.ok(!JSON.stringify(gateway).includes(apiV3Key))
  for (const changes of [
    { publicKeyId: 'certificate-id' }, { apiV3Key: 'too-short' }, { serialNo: 'bad\nserial' },
    { notifyUrl: 'http://payments.example.invalid/pay' },
    { notifyUrl: 'https://payments.example.invalid/pay?token=sample' },
    { privateKey: 'malformed' }, { publicKey: config.privateKey }
  ]) assert.throws(() => createWechatPay({ ...config, ...changes }), err => !err.message.includes(apiV3Key))
})

test('WP02 下单以整数分服务端签名，回包验签后生成独立的小程序调起签名', async () => {
  const requests = []
  const gateway = createWechatPay({ ...config, fetch: async (url, options) => {
    requests.push({ url, options })
    const raw = '{ "prepay_id" : "wxlocalprepay" }'
    return new Response(raw, { headers: headers(raw) })
  } })
  for (const bad of [{ total: 0 }, { total: 1.2 }, { total: '100' }, { openid: '' },
    { outTradeNo: '../pay' }, { description: '房'.repeat(128) }]) {
    await assert.rejects(gateway.prepay({ ...order, ...bad }))
  }
  assert.equal(requests.length, 0)
  const { prepayId, payment } = await gateway.prepay(order)
  assert.equal(requests.length, 1)
  checkRequest(requests[0], 'POST', '/v3/pay/transactions/jsapi')
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    appid: config.appid, mchid: config.mchid, out_trade_no: order.outTradeNo,
    description: order.description, notify_url: config.notifyUrl,
    amount: { currency: 'CNY', total: order.total }, payer: { openid: order.openid }
  })
  assert.equal(prepayId, 'wxlocalprepay')
  assert.equal(payment.timeStamp, String(now / 1000))
  assert.equal(payment.signType, 'RSA')
  assert.equal(payment.package, 'prepay_id=wxlocalprepay')
  assert.ok(payment.nonceStr.length > 0 && payment.nonceStr.length <= 32)
  const message = [config.appid, payment.timeStamp, payment.nonceStr, payment.package, ''].join('\n')
  assert.ok(verify('sha256', Buffer.from(message), merchant.publicKey, Buffer.from(payment.paySign, 'base64')))
})

test('WP03 拒绝篡改、超时、公钥不符、签名探测和非成功应答，错误不透传上游报文', async () => {
  const body = '{"prepay_id":"wxlocalprepay"}'
  for (const response of [
    new Response(body + ' ', { headers: headers(body) }),
    new Response(body, { headers: headers(body, -301) }),
    new Response(body, { headers: headers(body, 301) }),
    new Response(body, { headers: { ...headers(body), 'Wechatpay-Serial': 'PUB_KEY_ID_99' } }),
    new Response(body, { headers: { ...headers(body), 'Wechatpay-Signature': 'WECHATPAY/SIGNTEST/local' } }),
    new Response(body, { headers: { ...headers(body), 'Wechatpay-Signature-Type': 'other' } }),
    new Response('{}', { headers: headers('{}') }),
    new Response(body, { status: 400, headers: headers(body) }),
    new Response(body)
  ]) {
    const gateway = createWechatPay({ ...config, fetch: async () => response })
    await assert.rejects(gateway.prepay(order), err => err.status === 502 && !err.message.includes('wxlocalprepay'))
  }
  const offline = createWechatPay({ ...config, fetch: async () => { throw Error('do-not-echo') } })
  await assert.rejects(offline.prepay(order), err => err.status === 502 && !err.message.includes('do-not-echo'))
})

test('WP04 通知使用原始报文验签并验证密文完整性，只接收本商户本应用的人民币成功交易', () => {
  const { notify } = createWechatPay(config)
  const envelope = notification()
  const raw = JSON.stringify(envelope, null, 2)
  const incoming = Object.fromEntries(new Headers(headers(raw)))
  assert.deepEqual(notify(incoming, Buffer.from(raw)), expected)
  assert.deepEqual(notify(headers(raw, -300), raw), expected)
  assert.throws(() => notify(incoming, JSON.stringify(envelope)))
  assert.throws(() => notify(headers(raw, -301), raw))
  assert.throws(() => notify({ ...incoming, 'wechatpay-serial': 'PUB_KEY_ID_2' }, raw))
  assert.throws(() => notify({}, raw))
  const invalid = [
    { ...envelope, event_type: 'REFUND.SUCCESS' },
    { ...envelope, resource_type: 'other' },
    ...[{ nonce: 'other' }, { associated_data: 'changed' }, { algorithm: 'unsupported' },
      { original_type: 'other' }, { ciphertext: 'AA==' }].map(p => ({ ...envelope, resource: { ...envelope.resource, ...p } })),
    ...[{ appid: 'wxOther' }, { mchid: '9999999999' }, { trade_state: 'NOTPAY' },
      { trade_type: 'NATIVE' }, { amount: { currency: 'USD', total: 100 } }, { amount: { currency: 'CNY', total: 1.5 } },
      { payer: {} }, { transaction_id: '' }, { success_time: 'invalid' }, { out_trade_no: '../' },
      { success_time: '2026-02-30T14:20:00+08:00' }, { success_time: '2026-09-18T24:00:00+08:00' },
      { success_time: '2026-09-18 13:30:00' }]
      .map(p => notification({ ...transaction, ...p }))
  ]
  for (const bad of invalid) {
    const body = JSON.stringify(bad)
    assert.throws(() => notify(headers(body), body), err => err.status === 400 && !err.message.includes(order.openid))
  }
})

test('WP05 主动查单包含完整查询串，拒绝错单、串商户、假签名，未支付状态不当作成功', async () => {
  const requests = []
  function gatewayFor(data, tamper = false) {
    return createWechatPay({ ...config, fetch: async (url, options) => {
      requests.push({ url, options })
      const body = JSON.stringify(data)
      return new Response(body, { headers: headers(tamper ? body + ' ' : body) })
    } })
  }
  assert.deepEqual(await gatewayFor(transaction).query(order.outTradeNo), expected)
  checkRequest(requests[0], 'GET', '/v3/pay/transactions/out-trade-no/test_123456?mchid=' + config.mchid)
  const unpaid = { mchid: config.mchid, appid: config.appid, out_trade_no: order.outTradeNo, trade_state: 'NOTPAY' }
  const result = await gatewayFor(unpaid).query(order.outTradeNo)
  assert.equal(result.tradeState, 'NOTPAY')
  assert.equal(result.transactionId, null)
  assert.equal(result.total, null)
  await assert.rejects(gatewayFor(transaction).query('test_another'))
  await assert.rejects(gatewayFor({ ...transaction, mchid: '2222222222' }).query(order.outTradeNo))
  await assert.rejects(gatewayFor(transaction, true).query(order.outTradeNo))
})
