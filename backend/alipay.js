'use strict'

const { createHash, createPrivateKey, createPublicKey, randomUUID, sign, verify } = require('node:crypto')
const { assert } = require('./common')
const { validPaymentTime } = require('./payment')

function alipayConfig(env) {
  const { ALIPAY_APP_ID:appId, ALIPAY_SELLER_ID:sellerId,
    ALIPAY_PRIVATE_KEY:privateKey, ALIPAY_PUBLIC_KEY:alipayPublicKey } = env
  if (![appId,sellerId,privateKey,alipayPublicKey].some(Boolean)) return null
  assert(appId && sellerId && privateKey && alipayPublicKey,'支付宝商户配置不完整')
  return {appId,sellerId,privateKey:privateKey.replaceAll('\\n','\n'),
    alipayPublicKey:alipayPublicKey.replaceAll('\\n','\n')}
}

function keys(privateKey, alipayPublicKey) {
  try {
    const merchant = createPrivateKey(privateKey)
    const platform = createPublicKey(alipayPublicKey)
    const rsa = k => k.asymmetricKeyType === 'rsa' && k.asymmetricKeyDetails.modulusLength >= 2048
    assert(rsa(merchant) && rsa(platform) && !platform.equals(createPublicKey(merchant)))
    return {merchant,platform}
  } catch {
    throw new Error('请分别配置应用 RSA 私钥和支付宝平台 RSA 公钥')
  }
}

function amountText(outTradeNo,amount) {
  assert(typeof outTradeNo === 'string' && /^[a-zA-Z0-9_]{1,64}$/.test(outTradeNo),'商户订单号格式错误')
  assert(Number.isFinite(amount) && amount >= 0.01 && amount <= 100000000 &&
    Math.round(amount * 100) / 100 === amount,'支付宝订单金额无效')
  return amount.toFixed(2)
}

function check(ok, message = '支付宝响应无法确认') {
  assert(ok,message,502)
}

// OpenAPI V3 的响应签名覆盖原始正文。先验签再解析，不能重新序列化 JSON。
async function verifiedResponse(response,platform) {
  check(response.status === 200)
  const timestamp = response.headers.get('alipay-timestamp')
  const nonce = response.headers.get('alipay-nonce')
  const signature = response.headers.get('alipay-signature')
  check(/^\d{13}$/.test(timestamp) && Math.abs(Date.now()-Number(timestamp)) <= 300000 && nonce && signature,
    '支付宝响应签名信息不全或已过期')
  const raw = Buffer.from(await response.arrayBuffer())
  const message = Buffer.concat([Buffer.from(timestamp+'\n'+nonce+'\n'),raw,Buffer.from('\n')])
  const bytes = Buffer.from(signature,'base64')
  check(bytes.toString('base64') === signature && verify('sha256',message,platform,bytes),'支付宝响应验签失败')
  const result = JSON.parse(raw.toString('utf8'))
  check(result && typeof result === 'object' && !Array.isArray(result) && !Object.hasOwn(result,'code'))
  return result
}

function makeAlipay({appId,sellerId,privateKey,alipayPublicKey,transport = fetch}) {
  assert(typeof appId === 'string' && /^\d{16}$/.test(appId) &&
    typeof sellerId === 'string' && /^2088\d{12}$/.test(sellerId),'支付宝应用或收款商户编号无效')
  const {merchant,platform} = keys(privateKey,alipayPublicKey)
  assert(typeof transport === 'function','支付宝传输配置错误')

  function binding(outTradeNo,total) {
    // 查询模型不保证返回 seller_id。将签入预单的商户和订单信息绑定到回传参数。
    return createHash('sha256').update(JSON.stringify([appId,sellerId,outTradeNo,total])).digest('hex')
  }

  async function request(action,payload,total) {
    const path = '/v3/alipay/trade/' + action
    const body = JSON.stringify(payload)
    const auth = 'app_id=' + appId + ',nonce=' + randomUUID() + ',timestamp=' + Date.now()
    const signed = Buffer.from([auth,'POST',path,body,''].join('\n'))
    const signature = sign('sha256',signed,merchant).toString('base64')
    const headers = {
      'authorization':'ALIPAY-SHA256withRSA ' + auth + ',sign=' + signature,
      'alipay-request-id':randomUUID(), 'content-type':'application/json', accept:'application/json'
    }
    let data
    try {
      const response = await transport('https://openapi.alipay.com'+path,
        {method:'POST',body,headers,redirect:'error',signal:AbortSignal.timeout(8000)})
      data = await verifiedResponse(response,platform)
    } catch {
      // 传输错误可能带有原始请求、响应或签名，禁止直接暴露给调用方。
      check(false,'支付宝服务暂不可用，请稍后查单确认')
    }
    check(data.out_trade_no === payload.out_trade_no,'支付宝商户订单号不符')
    if (data.app_id !== undefined) check(data.app_id === appId,'支付宝应用编号不符')
    if (data.seller_id !== undefined) check(data.seller_id === sellerId,'支付宝收款商户不符')
    if (data.passback_params !== undefined) {
      check(data.passback_params === binding(payload.out_trade_no,total),'支付宝交易绑定信息不符')
    }
    if (action === 'query' || data.total_amount !== undefined) {
      const value = data.total_amount
      check(typeof value === 'string' && /^\d{1,9}(\.\d{1,2})?$/.test(value) &&
        Number(value).toFixed(2) === total,'支付宝交易金额不符')
    }
    return data
  }

  async function precreate({outTradeNo,amount,subject}) {
    const total = amountText(outTradeNo,amount)
    assert(typeof subject === 'string' && subject.trim() && subject.length <= 256 &&
      !/[\x00-\x1f/=&]/.test(subject),'支付宝订单标题无效')
    const data = await request('precreate',{
      out_trade_no:outTradeNo, total_amount:total, subject, seller_id:sellerId,
      product_code:'FACE_TO_FACE_PAYMENT',timeout_express:'5m',qr_code_timeout_express:'5m',
      passback_params:binding(outTradeNo,total)
    },total)
    check(typeof data.qr_code === 'string' && /^https:\/\/qr\.alipay\.com\/[^\s\\]+$/.test(data.qr_code),
      '支付宝收款码无效')
    return {outTradeNo,qrCode:data.qr_code}
  }

  async function query({outTradeNo,amount}) {
    const total = amountText(outTradeNo,amount)
    const data = await request('query',{out_trade_no:outTradeNo},total)
    check(data.seller_id === sellerId || data.passback_params === binding(outTradeNo,total),
      '支付宝收款商户无法核对')
    check(!data.trans_currency || data.trans_currency === 'CNY','支付宝交易币种不符')
    check(!data.credit_pay_mode && !data.auth_trade_pay_mode,'暂不支持该支付宝交易类型')
    if (data.trade_status === 'WAIT_BUYER_PAY' || data.additional_status === 'SELLER_NOT_RECEIVED') {
      return {outTradeNo,amount,status:'pending'}
    }
    check(!data.additional_status,'支付宝交易附加状态需核实')
    if (data.trade_status === 'TRADE_CLOSED') {
      check(!data.send_pay_date,'支付宝已关闭交易存在付款记录，请人工核实')
      return {outTradeNo,amount,status:'closed'}
    }
    check(['TRADE_SUCCESS','TRADE_FINISHED'].includes(data.trade_status),'支付宝交易状态无法确认')
    check(typeof data.trade_no === 'string' && /^\d{1,64}$/.test(data.trade_no),'支付宝交易号无效')
    const result = {outTradeNo,amount,status:'paid',tradeNo:data.trade_no}
    if (data.send_pay_date != null) {
      const stamp = data.send_pay_date
      check(typeof stamp === 'string','支付宝付款时间无效')
      result.successTime = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(stamp)
        ? stamp.replace(' ','T') + '+08:00' : stamp
      check(validPaymentTime(result.successTime),'支付宝付款时间无效')
    }
    return result
  }
  return {precreate,query}
}

module.exports = { alipayConfig, makeAlipay }
