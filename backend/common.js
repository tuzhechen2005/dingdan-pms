'use strict'
function assert(value, message='参数无效', status=400) {
  if (!value) throw Object.assign(new Error(message),{status})
}
function money(n) {
  assert(Number.isFinite(n) && Math.abs(n) <= 9000000000000, '金额超出有效范围')
  const cents = Math.abs(n) * 100
  return Math.sign(n) * Math.round(cents + cents * Number.EPSILON) / 100
}
function date(str) {
  assert(typeof str === 'string' && /^\d{4}-\d\d-\d\d$/.test(str) &&
    Number.isFinite(Date.parse(str)) && new Date(str).toISOString().slice(0,10)===str,'日期无效')
  return str
}
const addDays = (str,n) => new Date(Date.parse(date(str))+86400000*n).toISOString().slice(0,10)
const localDay = iso => new Date(Date.parse(iso)+8*3600000).toISOString().slice(0,10)
module.exports={assert,money,date,addDays,localDay}
