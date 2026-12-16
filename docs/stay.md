# 住宿接口

日期区间均含 start / checkIn，不含 end / checkOut。星期日为 0，星期一为 1。住客可调用 room.quote、room.book、room.cancel，其他操作仅前台可用。所有动作和返回值使用 [接口 v1](contract.md) 的 JSON 格式。

## 数据

- rooms[] 的字段为 id、name（房号字符串）、type（房型名）、building（楼栋名）、price（默认每晚元）、status（clean 净、dirty 脏、repair 维修、hold 保留）。示例 r101、r102、r103 在听竹楼，r201、r202、r203 在望湖楼，r301、r302 在松风院。
- rates[] 每条含 roomId、date、price，优先于默认房价。员工另见 channelBlocks[]，每条含 channel、roomId、date，表示当日关房。员工通过 orders 中 kind=stay 且 status=reserved 或 active 的 roomIds、checkIn、checkOut 计算房态。住客端改用 availability[] 的 roomId、start、end 排除已售和微官网关房时段。保留和维修另按 rooms.status 排除。脏房可预订，清洁后才能入住。
- 住宿订单除公共字段外含 roomIds、roomNames、checkIn、checkOut、nights、breakfast（每天全单早餐份数）、group（团队名）、building（包栋时有值）、companyId、originalTotal（标准价合计）、voucherDiscount、roomTotal（折后减预售券，未含挂房消费）和 lines[]（每间房 roomId、name、originalTotal、total）。在住单另含 checkedInAt，已离店单有 checkedOutAt。
- 员工专有 cleaners[] 为 id、name，tasks[] 为 id、roomId、cleanerId、status（pending 或 done）、createdAt、completedAt。breakfasts[] 为 orderId、date、count、createdAt。owners[] 为 id、name、roomIds、percent（0–100 数值）、balance。withdrawals[] 为 id、ownerId、amount、status、createdAt。audits[] 为 date、kind、orders、sales、paid、createdAt。房态、房价与渠道变更均可在公共 logs 读取。

## 下单

`room.book` 传 `{"roomIds":["r101"],"checkIn":"2027-04-16","checkOut":"2027-04-18","guest":"林女士","phone":"13800000001","breakfast":2}`，返回住宿订单。单次最多 90 晚。可传多个房号，或用 `"building":"听竹楼"` 替换 roomIds。可选 group、note、voucher（预售券码）；员工可选 customerId、companyId、channel，住客固定当前客户和微官网渠道。预售券若抵清房费，订单直接结清。联系人须填写，电话允许 6–20 个数字、空格、加号或连字符。

`room.quote` 同预订参数，可不填联系人、电话。不传预售券，返回含 originalTotal、roomTotal、lines 的试算结果，不占房。展示实际成交价以 room.book 返回为准。

## 每日房情

员工用 `GET /api/daily?date=2027-04-16` 查日期，今天的数据也见 `data.daily`。

- date 为所查营业日。rooms[] 含基础房间信息，price 使用当日定价，occupancy 为 available、reserved、active、repair 或 hold，orderId 为当晚占房订单或 null。counts 以这五种状态统计间数，另列 dirty 脏房数。脏净、维修、保留沿用当前房间设置。
- arrivals 为当日未入住的预抵订单 ID，departures 为当日尚未离店的预离订单 ID，staying 为当晚在住房单 ID。已退房记录按实际入住日期和退房日期复算。
- breakfast 含 expected 应供、used 已核销、remaining 剩余份数。housekeeping[] 每位保洁员一行，列出 cleanerId、name、assigned 当日派单、completed 当日完工和 pending 截至当日待处理数。

## 操作

|动作|请求字段|返回及效果|
|---|---|---|
|room.save|name、type、building、price，可选 id|新增房间，或按 id 更新指定字段。房号不可重复，已订或在住房仅允许改基础价|
|room.checkIn|orderId|预订变在住|
|room.checkOut|orderId|付清或企业签单后离店，房间转脏|
|room.cancel|orderId|未付款预订取消，住客限本人|
|room.status|roomId、status|变更房态|
|room.rate|roomIds、start、end、price，可选 weekdays 如 [5,6]|批量改价，返回 count|
|room.channel|roomIds、start、end、channel、open（布尔值）|单渠道开关房，返回 count|
|room.cleaner|name|设立保洁员|
|room.assign|roomId、cleanerId|给空闲脏房派单|
|room.clean|taskId|保洁完工，转净房|
|room.breakfast|orderId、count|每日入住次日至离店日退房前核销|
|room.owner|name、roomIds、percent|绑定房东及房费分成比例，每房限一个房东|
|room.withdraw|ownerId、amount|申请提现 pending，冻结对应可用余额，无外部打款|
|room.audit|start、end，可选 kinds 如 ["stay","dining"]|按业态逐日夜审，默认全业态，返回新增审计记录|

房价和渠道范围单次最多 366 天。夜审单次最多 90 天，只审已结束的营业日。订单数和下单额采用上海下单日，排除取消单。房费按 roomTotal 计入住宿，挂房消费计入各自业态。实收按收款单的业态和到账日期统计，企业签单待结算时不计入实收。房东按退房时的房费分成，预售券按房价比例分摊，挂房消费不参加分成。

## 住宿验收

以门店营业日为准。入住日计费，离店日不计费。测试使用独立样本，检查动作后的订单、房间、房务、房东、早餐和夜审记录。

|编号|操作|预期与反例|
|---|---|---|
|S01|同房预订一晚，次日再订，重复首单|相连两单成功，重叠下单失败。重复房号和无效日期都不占房|
|S02|团队多房、整栋及住客预订|整栋包含全部房间。任一间冲突则整单失败，单间与整栋互斥|
|S03|维修、保留、脏净房，办理入住及离店|停用房不可订，脏房不可入住，欠费不可退房，离店留脏房，取消释放空房|
|S04|选择日期、房间和星期改价；按渠道关房、恢复|仅命中规则的房晚变价。旧单保留原价，关房不影响别的渠道。操作记录可追溯|
|S05|新增保洁员，派发并完成打扫|同房不能同时派两单，完成后房态变净，重复完成不重复统计|
|S06|逐日核销早餐|仅在住时段的早餐在当日可用，不能超额，次日独立计算|
|S07|设置房东分成，结账后申请提现|只分摊所属房间，重复离店不重复入账，超额申请失败，申请不会发起真实转账|
|S08|选择多个营业日和业态夜审|时间和业态分开汇总，重复夜审不新增重复记录，未来营业日不可审|
|S09|预售券抵扣住宿及撤销|抵扣只生效一次，取消符合条件的订单归还券，不能跨客户挪用|
|S10|新建房间，按房号维护楼栋、房型和基础价|重名或改变已有包栋范围失败，后续改价不影响历史预订|
|S11|按日期查预抵、预离、在住、早餐和房务|离店日不占当晚库存，退房后仍能读到过去房晚，保洁跨日完工按完成日登记|
