# 住宿、房情与客房运营

## 入口

员工端房态、日历、订单详情和店务的房间档案、房价与开关房、房东分账、保洁、早餐、夜审。住客端选择日期和房型，订单中可取消。见 miniprogram/pages/staff/rooms 和 pages/booking、order、rooms、rates、owners、housekeeping、breakfast、audit。服务端 backend/domains/stay.js 的 actions 和 daily。

## 操作

S01–S11。按 [住宿用例](../../../../docs/stay.md) 在新库选择 101 房试算和预订，查相邻日期及团队包栋。办理入住、按早餐日核销、结账、退房、派单完工。为同楼栋设置周末价与单渠道关房，创建房东，查待提现余额及夜审。在模拟器外用 tests/http-stay.test.js 逐项对账。

## 预期

room.quote 不占房，room.book 与房态联动。room.cancel 释放库存，room.checkIn 与 room.checkOut 限制状态。room.status、room.save、room.rate、room.channel 写入后重查 GET /api/daily。room.cleaner、room.assign、room.clean 读回房务统计，room.breakfast 按日扣减。room.owner、room.withdraw 更新分成及申请记录，room.audit 逐日逐业态去重。

## 边界

日期不含离店日，预订之间可首尾相接。重复订房、维修房预订、脏房入住、重复派单、早餐超额与越权取消均不能改变原状态。提现止于本地申请。
