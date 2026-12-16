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
  const byId=new Map(s.orders.map(o=>[o.id,o]))
  const current=s.orders.filter(o=>o.status!=='cancelled')
  const settlement=o=>o.roomOrderId?byId.get(o.roomOrderId):o
  const inPeriod=iso=>iso && localDay(iso)>=start && localDay(iso)<=end
  // Attribute attached spend to its own business and day, never to both orders.
  const sale=o=>o.kind==='stay'?o.roomTotal:o.total
  const balance=(orders,status)=>sum(orders.filter(o=>settlement(o).paymentStatus===status),sale)
  const payments=s.payments.filter(x=>x.date>=start&&x.date<=end)
  const byDay=group(payments,'date',r=>r.amount).sort((a,b)=>a.name.localeCompare(b.name))
  const nights=s.orders.filter(o=>o.kind==='stay'&&o.status!=='cancelled').reduce((n,o)=>{
    const from=Math.max(Date.parse(o.arrivedOn||o.checkIn),Date.parse(start))
    const to=Math.min(Date.parse(o.checkedOutAt?localDay(o.checkedOutAt):o.checkOut),Date.parse(addDays(end,1)))
    return n+Math.max(0,to-from)/86400000*o.roomIds.length
  },0)
  const capacity=s.rooms.reduce((total,r)=>{
    if(!r.createdOn || r.createdOn<=start) return total+days
    return total+Math.max(0,(Date.parse(end)-Date.parse(r.createdOn))/86400000+1)
  },0)
  const amount=r=>r.amount
  return {start,end,orderCount:valid.length,cancelledCount:rows.length-valid.length,
    sales:sum(valid,sale),received:sum(payments,r=>r.amount),
    receivable:balance(valid,'credit'),unpaid:balance(valid,'unpaid'),
    outstandingCredit:balance(current,'credit'),outstandingUnpaid:balance(current,'unpaid'),
    occupancy:capacity?money(nights*100/capacity):0,
    voucherIssued:sum(s.vouchers.filter(v=>inPeriod(v.createdAt)),amount),
    voucherRedeemed:sum(valid,o=>o.voucherDiscount||0),
    voucherOutstanding:sum(s.vouchers.filter(v=>!v.usedOrderId && v.end>=c.today),amount),
    recharged:sum(s.walletEntries.filter(v=>v.type==='recharge' && inPeriod(v.createdAt)),amount),
    paymentDiscount:sum(current.filter(o=>inPeriod(o.paidAt)),o=>o.paymentDiscount||0),
    commission:sum(s.commissions.filter(v=>inPeriod(v.createdAt)),amount),
    byChannelReceived:group(payments.map(r=>({...r,channel:byId.get(r.orderId).channel})),'channel',amount),
    byKind:group(valid,'kind',sale),byChannel:group(valid,'channel',sale),
    byMethod:group(payments,'method',r=>r.amount),byDay}
}
module.exports={orders,reports}
