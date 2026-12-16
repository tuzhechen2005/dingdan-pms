# 单店小程序接口 v1

微信端只读写 miniprogram/、project.config.json、project.private.config.json，后端只读写 backend/、tests/、docs/ 和仓库根目录其他文件。禁止提交私有配置、报价表和账号信息。

开发地址 http://127.0.0.1:3789 。所有请求 JSON，GET /api/state 及 POST /api/actions/动作名 （含点，例如 room.book），请求头 Authorization 为 Bearer demo-staff 或 Bearer demo-guest 。demo-guest 对应 customerId 为 c1。POST 体直接传参数对象，可附 Idempotency-Key 标头避免重复提交。成功 {ok:true,data:全量最新角色视图,result:动作结果或null}，失败 4xx {ok:false,error:中文原因}。GET /api/reports?start=YYYY-MM-DD&end=YYYY-MM-DD （含首尾，员工可用）返回 {ok:true,data:报表}。所有金额为人民币元，折扣为 0.9 表示九折。日期为 YYYY-MM-DD，时间戳 ISO 字符串，门店按上海时区。测试支付只记账，无真实资金往来。详见 stay.md、trade.md、crm.md。

data 公共字段 revision, today, role ('staff'|'guest'), customerId (员工为 null), store:{name,address,phone}, orders:[], payments:[], logs:[], customers:[], companies:[], channels:[] (字符串)。各模块额外字段见分册。
订单 {id,kind:'stay'|'dining'|'shop'|'activity'|'venue'|'package',title,status:'reserved'|'active'|'completed'|'cancelled',total,paid,paymentStatus:'unpaid'|'paid'|'attached'|'credit',createdAt,customerId,guest,phone,channel,note, ...业务字段}。房账子单有 roomOrderId，父单 total 含子单。付清或企业签单后方可退房。通用收款 POST order.pay {orderId,method:'cash'|'wechat'|'alipay'|'qr'|'balance'|'points'|'credit',companyId?,couponId?}，order.quote 同参只报价。预订时产生全额未支付订单。客端不可现金、挂企业、收款码，外部支付方式为本机模拟。普通订单筛选可用 GET /api/orders?kind=&status=&start=&end=&channel=，返回 {ok:true,data:订单数组}。

## 后端开发契约

各模块 CommonJS 导出 {seed(today),actions,guestActions,guestView,...helpers}，seed 返回初始状态片段对象，guestActions 为允许客端调用的动作名数组，guestView(s,c) 返回可给住客的本模块字段白名单片段，无敏感库存日志等。actions 是 {'room.book': (s,p,c)=>订单, ...}。直接修改事务内 s，抛 Error(中文) 自动回滚。s.orders, s.payments, s.logs, s.channels, s.store, s.revision 由主模块初始化，其余各自 seed，例单由主模块调用动作创建。c={role,customerId,today,now,id(prefix),log(action,detail),order(fields)}。c.order 自动创建并 push 到 s.orders，返回同一对象，提供默认 id,paid:0,paymentStatus:'unpaid',status:'reserved',customerId:c.customerId||null,channel:'前台'或'微官网',guest:'',phone:'',note:'',createdAt:c.now；调用方提供 kind,title,total 与其余字段。c.now 为 ISO 字符串；c.today 为上海日期。共用 require('../common') 导出 {money(n), assert(condition,message), date(str), addDays(str,n)}，money 四舍五入元保留2位，date 校验 YYYY-MM-DD 失败抛错，返回原字符串。s.payments[] 格式 {id,orderId,kind,amount,method,createdAt,date,companyId?,customerId?}，s.logs[] 格式 {id,action,detail,createdAt}。测试可从 require('../backend/core') 导入 createState(today) 无例单、context(s,{role:'staff',customerId:null,now:ISO})。禁止操作各自以外的文件。请把给前端的契约先写进 docs/对应分册.md，后续实现时保持同步。

## 补充字段

- Bearer demo-new 对应尚未入会的 c2，便于测试住客开卡。门店名为栖湖山居。GET /api/health 不需要令牌。
- order.quote 返回 result 为 {due,discount,pointsUsed,couponId}。order.pay 返回 result 为更新后的订单，order.paymentMethod 为收款方式，order.paymentDiscount 为本次结算减免，原价保存在 total 中。挂房子单维持 attached，通过 roomOrderId 找到结算主体。住客无权查看父单时不返回该关联号，保留本人子单和核销凭证。企业签单为 credit，按单核销后为 paid。房单允许签单后离店。
- GET /api/reports 的 data 为 {start,end,orderCount,cancelledCount,sales,received,receivable,unpaid,occupancy,byKind,byChannel,byMethod,byDay}。occupancy 为已占用房晚占比百分数（0–100）。byKind、byChannel、byMethod、byDay 均为数组，每项 {name,count,amount}，前三者依次为业态枚举、渠道中文、支付方式枚举，byDay 按日期。业态、渠道按有效订单原始消费统计，支付方式和日期按实际收款统计。房账子单只计一次。未指定日期默认今日。
- 第三方渠道可设独立库存。开发环境可用员工动作 channel.import {externalId,channel,roomIds,checkIn,checkOut,guest,phone} 录入渠道订单，重复渠道单号防重。channel.cancel {externalId,channel} 撤单。员工可读 data.channelOrders[] {externalId,channel,orderId}。渠道联调使用本地适配接口，不连接外部商户。

- GET /api/daily?date=YYYY-MM-DD 仅员工查询单日与远期房情，省略日期为当日。data.daily 也提供当日摘要。见 [住宿分册](stay.md)。
- POST 可带 If-Match 标头，值为上次读取的 revision 数字。冲突返回 409。Idempotency-Key 按身份隔离，同参数重放返回初次 result 和最新 data，并标记 replayed。不同操作或参数重用相同键返回 409。order.pay 可携带 expectedDue，试算后金额变化会拒绝扣款。
- 报表 sales 按原有订单的成交价和下单日汇总，房单仅计 roomTotal，挂房子单计入自己所属的业态。received 包括余额、积分抵款及模拟收款，是经营结算口径，不等于现金流。挂企业账在结清时才计入 received。occupancy 用日期范围内已占房晚除以总可用房晚容量（含保留与维修库存），已退房取实际离店日。

## 财务字段

选期未付 unpaid 和应收 receivable 以各笔消费的下单日归属，跟随其结算主体的最新状态。outstandingUnpaid 与 outstandingCredit 是全店当前余额。byChannelReceived 按收款日与收款订单渠道分组。voucherIssued 为选期发行的预售券，voucherRedeemed 为选期有效房单已抵扣金额，voucherOutstanding 为全店当前未使用且有效的券面额。recharged 是选期充值额，paymentDiscount 为选期支付减免，commission 为选期分销佣金。这些单列项目不能再次加进 received。新客房自 createdOn 当日开始计入库存。
