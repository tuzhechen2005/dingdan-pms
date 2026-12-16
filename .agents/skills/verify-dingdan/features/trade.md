# 组合订单、扫码和库存

## 入口

员工端开单，住宿详情记消费，住客预订，店务中的商品与价格、库存、核销、桌码与点单码。见 miniprogram/pages/staff/pos、pages/pos、scan、codes、verify、products、stock 及 lib/scan.js。backend/domains/trade.js 的 actions。

## 操作

T01–T08。按 [多业态用例](../../../../docs/trade.md) 选餐饮、商超、娱乐、场地或套餐。从桌码 A01、前台统一码、线上、预约进入餐单。依次测试称重、折扣、赠送、换菜、沽清、下单后挂房或直接记入房账。试订同一时段私汤，使用核销码。商品入库后盘点并导出、再批量导入。用 tests/http-trade.test.js 对账。

## 预期

product.save 保留历史价格。stock.move、stock.import、stock.export 与库存流水一致。trade.create 下单，trade.edit 变更餐单，trade.cancel 释放库存，trade.verify 核销单次，trade.attach 使父单增加一笔子消费。重开订单和报表复查总额。

## 边界

客人不能修改售价或代挂账。超卖、时段重叠、无效核销码、批量导入单行失败都要保留原库存。普通二维码编码的是小程序内路径，由应用内扫码解析。相册授权、摄像头和外部微信扫码唤起需另验。
