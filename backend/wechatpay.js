'use strict'

// Direct merchant, WeChat Pay API v3. Sign exactly the bytes sent over the wire.
const { readFileSync } = require('node:fs')
const { randomBytes, createPrivateKey, createPublicKey, createDecipheriv, sign, verify } = require('node:crypto')
const { assert } = require('./common')
const { validPaymentTime } = require('./payment')

const ORIGIN = 'https://api.mch.weixin.qq.com'
const SCHEME = 'WECHATPAY2-SHA256-RSA2048'
const tradeNo = value => typeof value === 'string' && /^[\w|*-]{6,32}$/.test(value)
const cents = value => Number.isSafeInteger(value) && value > 0
const token = (value, max) => typeof value === 'string' && value.length <= max && /^[!-~]+$/.test(value)

function fromEnv(env = process.env) {
  if (!Object.keys(env).some(k => k.startsWith('WECHAT_PAY_'))) return null
  let privateKey, publicKey
  try {
    privateKey = readFileSync(env.WECHAT_PAY_PRIVATE_KEY_PATH, 'utf8')
    publicKey = readFileSync(env.WECHAT_PAY_PUBLIC_KEY_PATH, 'utf8')
  } catch {
    throw Error('无法读取微信支付商户私钥或平台公钥文件')
  }
  return createWechatPay({
    appid: env.WX_APP_ID, mchid: env.WECHAT_PAY_MCHID, serialNo: env.WECHAT_PAY_SERIAL_NO,
    privateKey, publicKey, publicKeyId: env.WECHAT_PAY_PUBLIC_KEY_ID,
    apiV3Key: env.WECHAT_PAY_API_V3_KEY, notifyUrl: env.WECHAT_PAY_NOTIFY_URL
  })
}

function loadKeys({ privateKey, publicKey, apiV3Key }) {
  try {
    assert(typeof apiV3Key === 'string' && Buffer.byteLength(apiV3Key) === 32)
    assert(/^-----BEGIN (RSA )?PUBLIC KEY-----/.test(String(publicKey).trim()))
    const merchant = createPrivateKey(privateKey)
    const platform = createPublicKey(publicKey)
    for (const key of [merchant, platform]) {
      assert(key.asymmetricKeyType === 'rsa' && key.asymmetricKeyDetails.modulusLength === 2048)
    }
    assert(!createPublicKey(merchant).equals(platform))
    return { merchant, platform, secret: Buffer.from(apiV3Key) }
  } catch {
    throw Error('微信支付密钥配置无效，请检查商户私钥、微信支付公钥和 APIv3 密钥')
  }
}

function checkConfig({ appid, mchid, serialNo, publicKeyId, notifyUrl }) {
  assert(token(appid, 32) && token(mchid, 32) && /^\d+$/.test(mchid), '请配置微信小程序 ID 和商户号')
  assert(token(serialNo, 128) && /^[A-Fa-f0-9]+$/.test(serialNo), '请输入商户 API 证书序列号')
  assert(token(publicKeyId, 100) && /^PUB_KEY_ID_\d+$/.test(publicKeyId), '请输入微信支付公钥 ID')
  const url = URL.parse(notifyUrl)
  assert(url && url.protocol === 'https:' && !url.username && !url.password &&
    !/[?#\s]/.test(notifyUrl) && !/^(localhost|127\.|10\.|0\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(url.hostname),
  '请配置无查询参数的公网 HTTPS 通知地址')
}

// Reject noncanonical encodings. Buffer.from by itself silently skips invalid base64 characters.
function decode(text) {
  assert(typeof text === 'string' && text.length > 0)
  const bytes = Buffer.from(text, 'base64')
  assert(bytes.toString('base64') === text)
  return bytes
}

function decrypt({ event_type, resource_type, resource }, secret) {
  assert(event_type === 'TRANSACTION.SUCCESS' && resource_type === 'encrypt-resource')
  const { original_type, algorithm, ciphertext, nonce, associated_data = '' } = resource
  assert(original_type === 'transaction' && algorithm === 'AEAD_AES_256_GCM')
  assert(token(nonce, 16) && typeof associated_data === 'string')
  const payload = decode(ciphertext)
  assert(payload.length > 16)
  const decipher = createDecipheriv('aes-256-gcm', secret, Buffer.from(nonce), { authTagLength: 16 })
  decipher.setAuthTag(payload.subarray(-16))
  decipher.setAAD(Buffer.from(associated_data))
  const clear = Buffer.concat([decipher.update(payload.subarray(0, -16)), decipher.final()])
  return JSON.parse(clear.toString('utf8'))
}

function createWechatPay(options) {
  checkConfig(options)
  const { merchant, platform, secret } = loadKeys(options)
  const {
    appid, mchid, serialNo, publicKeyId, notifyUrl,
    fetch: send = globalThis.fetch, now = Date.now, nonce = () => randomBytes(16).toString('hex')
  } = options
  const seconds = () => Math.floor(now() / 1000)
  const signature = (...parts) => sign('sha256', Buffer.from([...parts, ''].join('\n')), merchant).toString('base64')

  function verified(headers, rawBody) {
    const h = headers instanceof Headers ? headers : new Headers(headers)
    const timestamp = h.get('Wechatpay-Timestamp')
    const random = h.get('Wechatpay-Nonce')
    const type = h.get('Wechatpay-Signature-Type')
    assert(h.get('Wechatpay-Serial') === publicKeyId && (type === null || type === SCHEME))
    assert(/^\d{1,12}$/.test(timestamp) && Math.abs(seconds() - Number(timestamp)) <= 300)
    assert(token(random, 128))
    const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody)
    const message = Buffer.concat([Buffer.from(timestamp + '\n' + random + '\n'), raw, Buffer.from('\n')])
    assert(verify('sha256', message, platform, decode(h.get('Wechatpay-Signature'))))
    return JSON.parse(raw.toString('utf8'))
  }

  async function request(method, path, payload, read) {
    const timestamp = String(seconds())
    const random = nonce()
    const body = payload ? JSON.stringify(payload) : ''
    const signed = signature(method, path, timestamp, random, body)
    const credentials = ['mchid="' + mchid + '"', 'nonce_str="' + random + '"', 'timestamp="' + timestamp + '"',
      'serial_no="' + serialNo + '"', 'signature="' + signed + '"']
    try {
      const response = await send(ORIGIN + path, {
        method, redirect: 'error', signal: AbortSignal.timeout(8000), body: body || undefined,
        headers: {
          Accept: 'application/json', 'Content-Type': 'application/json',
          'Wechatpay-Serial': publicKeyId, Authorization: SCHEME + ' ' + credentials.join(',')
        }
      })
      const bytes = Buffer.from(await response.arrayBuffer())
      const data = verified(response.headers, bytes)
      assert(response.status === 200)
      return read(data)
    } catch {
      // A timeout, invalid response or error code never proves that a payment failed.
      assert(false, '微信支付平台暂未确认交易，请查询订单状态', 502)
    }
  }

  async function prepay({ outTradeNo, description, total, openid }) {
    assert(tradeNo(outTradeNo) && token(openid, 128), '微信支付单号或付款人无效')
    assert(typeof description === 'string' && description.trim() && [...description].length <= 127, '请填写有效支付说明')
    assert(cents(total), '微信支付金额须为正整数分')
    const prepayId = await request('POST', '/v3/pay/transactions/jsapi', {
      appid, mchid, description, out_trade_no: outTradeNo, notify_url: notifyUrl,
      amount: { total, currency: 'CNY' }, payer: { openid }
    }, data => {
      assert(token(data.prepay_id, 64))
      return data.prepay_id
    })
    const timeStamp = String(seconds())
    const nonceStr = nonce()
    const pack = 'prepay_id=' + prepayId
    const paySign = signature(appid, timeStamp, nonceStr, pack)
    return { prepayId, payment: { timeStamp, nonceStr, package: pack, signType: 'RSA', paySign } }
  }

  function proof(data) {
    assert(data.appid === appid && data.mchid === mchid && tradeNo(data.out_trade_no))
    const state = data.trade_state
    assert(['SUCCESS', 'REFUND', 'NOTPAY', 'CLOSED', 'REVOKED', 'USERPAYING', 'PAYERROR'].includes(state))
    if (data.trade_type != null) assert(data.trade_type === 'JSAPI')
    if (state === 'SUCCESS') {
      assert(data.trade_type === 'JSAPI' && token(data.transaction_id, 32))
      assert(data.amount?.currency === 'CNY' && cents(data.amount.total))
      assert(token(data.payer?.openid, 128))
      assert(data.success_time == null || validPaymentTime(data.success_time))
    }
    return {
      outTradeNo: data.out_trade_no, tradeState: state, transactionId: data.transaction_id ?? null,
      total: data.amount?.total ?? null, openid: data.payer?.openid ?? null, successTime: data.success_time ?? null
    }
  }

  async function query(outTradeNo) {
    assert(tradeNo(outTradeNo), '微信支付单号无效')
    const path = '/v3/pay/transactions/out-trade-no/' + encodeURIComponent(outTradeNo) + '?mchid=' + mchid
    return request('GET', path, null, data => {
      assert(data.out_trade_no === outTradeNo)
      return proof(data)
    })
  }

  function notify(headers, rawBody) {
    try {
      const result = proof(decrypt(verified(headers, rawBody), secret))
      assert(result.tradeState === 'SUCCESS')
      return result
    } catch {
      assert(false, '微信支付通知校验失败', 400)
    }
  }

  return { appid, mchid, prepay, query, notify }
}

module.exports = { createWechatPay, fromEnv }
