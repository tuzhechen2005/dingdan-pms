'use strict'
const {assert,localDay,date,addDays,money}=require('./common')
const sum=(rows,f)=>money(rows.reduce((acc,o)=>acc+f(o),0))
function group(rows,key,value) {
  const totals=new Map()
  for(const row of rows) {
    const name=row[key]
    const v=totals.get(name)||{name,count:0,amount:0}
    v.count++
    v.amount=money(v.amount+value(row))
    totals.set(name,v)
  }
  return [...totals.values()].sort((a,b)=>b.amount-a.amount)
}
function orders(rows,p) {
  if(p.start) date(p.start)
  if(p.end) date(p.end)
  assert(!p.start || !p.end || p.end>=p.start,'结束日期不可早于开始日期')
  return rows.filter(o=>(!p.kind||p.kind===o.kind) && (!p.status||p.status===o.status) &&
    (!p.channel||p.channel===o.channel) && (!p.start||localDay(o.createdAt)>=p.start) &&
    (!p.end||localDay(o.createdAt)<=p.end))
}
function reports(s,p,c) {
  const start=date(p.start||c.today),end=date(p.end||c.today)
  const days=(Date.parse(end)-Date.parse(start))/86400000+1
  assert(days>0&&days<=366,'报表请选择 1 至 366 天')
  const rows=orders(s.orders,{start,end})
  const valid=rows.filter(o=>o.status!=='cancelled')
  const due=o=>o.total-(o.paymentDiscount||0)
  // Attribute attached spend to its own business and day, never to both orders.
  const sale=o=>o.kind==='stay'?o.roomTotal:o.total
  const payments=s.payments.filter(x=>x.date>=start&&x.date<=end)
  const byDay=group(payments,'date',r=>r.amount).sort((a,b)=>a.name.localeCompare(b.name))
  const nights=s.orders.filter(o=>o.kind==='stay'&&o.status!=='cancelled').reduce((n,o)=>{
    const from=Math.max(Date.parse(o.arrivedOn||o.checkIn),Date.parse(start))
    const to=Math.min(Date.parse(o.checkedOutAt?localDay(o.checkedOutAt):o.checkOut),Date.parse(addDays(end,1)))
    return n+Math.max(0,to-from)/86400000*o.roomIds.length
  },0)
  return {start,end,orderCount:valid.length,cancelledCount:rows.length-valid.length,
    sales:sum(valid,sale),received:sum(payments,r=>r.amount),
    receivable:sum(valid.filter(o=>o.paymentStatus==='credit'),due),
    unpaid:sum(valid.filter(o=>o.paymentStatus==='unpaid'),due),
    occupancy:s.rooms.length?money(nights*100/(s.rooms.length*days)):0,
    byKind:group(valid,'kind',sale),byChannel:group(valid,'channel',sale),
    byMethod:group(payments,'method',r=>r.amount),byDay}
}
module.exports={orders,reports}
