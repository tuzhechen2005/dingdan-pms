# 多业态订单

## 微信端接口

以下动作均使用 [统一协议](contract.md)。金额以元计，折扣 1 为原价、0.8 为八折。每笔消费仅一个业态，跨业态用挂房组合。

- 店员和住客都能读到 `data.products`，元素为 `{id,kind,name,price,unit,discount,soldOut,stock?,billing?,weighted?,description?}`。kind 取 dining 餐饮、shop 商超、activity 娱乐、venue 场地、package 套餐。餐饮 weighted 为 true 可称重，数量最多三位小数。商超 stock 为库存件数。娱乐或场地 billing 为 hour 或 once，按小时单价或按次。店员独享 `data.stockLogs`，包括 `{id,productId,name,type,quantity,before,after,note,orderId?,createdAt}`。住客视图不含库存流水。
- `trade.create` 双端可用。参数 `{kind,items:[{productId,quantity}],customerId?,guest?,phone?,channel?,table?,note?,source?,date?,start?,minutes?,direct?,roomOrderId?,discount?}`。来源 source 支持 front 前台、table 桌码（必填 table）、reserve 预约、qr 统一码、online 线上。餐饮扫码可传 source 和 table，桌码样例 `?source=table&table=A01`，预约与统一码可用 `?source=reserve` 和 `?source=qr`。客端限本人，渠道固定微官网，不能用 front、direct、挂房、改价或优惠。
- 员工可给餐饮行增加 `price` 时价、`gift:true` 赠送、`discount` 单行折扣，可给餐饮传整单 discount。单行折扣优先于商品默认折扣。折扣最多四位小数，单价最多两位小数。逐行算到分，再应用整单折扣四舍五入至分。整单赠送记为零元已付。改价按下单时价格快照。
- 预约场地和娱乐必须单项。场地或小时计费需填 `date:'2026-12-18',start:'14:30',minutes:90`，数量 1，按小时计费的项目按分钟折算，按场计费的项目收取单场价，均不能跨日。同一资源同时段不能重叠。按次娱乐只要求 date 和整数 quantity。source=reserve 餐饮需 date 和 start。商超及套餐可直接下单。现场员工可传 direct=true 直接使用娱乐、场地或套餐（可不填 date 和 start，按时计费仍需 minutes），或传 roomOrderId 挂入在住房账。
- 上述动作返回订单，含通用字段及 `items:[{productId,name,price,unit,quantity,gift,discount,amount}],discount,source,table,date,start,minutes,code,roomOrderId?,verifiedAt?`。code 为核销码。预约单 reserved，现场餐饮/商超 active，直接使用的服务 completed。商超下单时扣库存。
- `trade.edit {orderId,items?,discount?,note?}` 员工用完整明细替换未付款餐饮订单的菜品，可退部分菜或换菜。只改备注、整单折扣时可不传 items。退整单用 `trade.cancel {orderId}`，双端可用，限未付款未完成，住客只能取消自己的未履约单。
- `trade.verify {orderId,code}` 店员核验预约凭证或交付商品，返回 completed 的订单。核销码错、非当日的有日期预约、重复核销均拒绝。收银统一用 order.pay，核销与付款分别记录。
- `trade.attach {orderId,roomOrderId}` 员工将未付款订单挂至未结算的在住房，返回带 roomOrderId 的消费子单，更新父单 total。所有改动单据的接口返回消费订单。若前台把住客消费挂入未绑定会员的在住房，住客读取时保留消费单与凭证，省略其不可见的 roomOrderId。
- `product.save {id?,kind,name,price,unit,discount?,soldOut?,weighted?,billing?,description?}` 员工新增或更新商品，编辑可仅传 id 与变化的字段。返回商品。新增商超商品初始库存为 0。
- `stock.move {productId,type:'in'|'out'|'count',quantity,note?}` 员工入库、出库、盘点，返回库存流水。盘点 quantity 是目标库存。
- `stock.export {}` 员工返回 `{rows:[{productId,name,quantity}]}`。`stock.import {rows:[{productId,quantity}]}` 员工批量设定已有商超商品库存，返回 `{count}`，整批校验。允许粘贴导出的 JSON 作为导入基础。

从化门店样例中，d1 为荔枝木烧鸡，d2 为称重山泉鲩鱼，s1 为山泉水，s2 为从化荔枝蜜礼盒。a1 为按次的溪畔自然寻宝，a2、a3 为按小时独立排期的温泉私汤，a4 为温泉日票。v1 会议厅按小时收费，v2 草坪按场次收费。p1 为双人山野下午茶，p3 为温泉双人晚餐套票。界面请动态读取商品以便店员修改。

## 服务端验收

在仓库根目录运行 `node scripts/run.cjs --test tests/trade.test.js`。收款、余额、企业挂账和住宿结账使用全店统一的账务接口。

| 编号 | 操作和读回 | 反例 |
| --- | --- | --- |
| T01 | 分别从前台、桌码、预约和前台统一码下单，读回来源、桌号、预约时间、整单备注 | 住客不能改价、打折、赠送菜品或代人挂房 |
| T02 | 一份时价称重菜、赠品和折扣菜同时下单，整单再打折。换菜或退掉部分菜，重读金额和变更记录 | 沽清商品不能新售，已结账的菜品不能改 |
| T03 | 线上购买商品后重读库存，再取消并核对出入库流水 | 同一商品拆行也不能超卖，重复取消不能重复回库 |
| T04 | 入库、出库、盘点到零、批量导入后导出并按商品逐项核对 | 任一行非法时整批不变，负库存拒绝 |
| T05 | 娱乐按次、按时计费，预约到店核销和直接使用分别读回 | 错误凭证或重复核销均不能生效 |
| T06 | 同一场地预订两个首尾相接的时段，取消后重订 | 部分重叠、完全包含、跨日或无效时间不得占用 |
| T07 | 预订套餐，在订单列表读回原始名称和下单价 | 后续改价不改变历史订单 |
| T08 | 直接给在住房加消费，或将独立订单挂入在住房，再查住宿账单 | 已付款、已挂房或已取消的消费不能重复挂入，非在住房不能收挂账 |
