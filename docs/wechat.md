# 微信身份与环境隔离

默认本机只监听 127.0.0.1，使用开发身份与演示账本。请勿对公网暴露演示服务。GET /api/health 公开返回 ok、version、mode（demo 或 wechat）。正式小程序需要自行提供所属主体的 AppID、AppSecret、员工 OpenID 名单、已备案的服务域名及 HTTPS 反向代理。

仅当 PMS_MODE=wechat 且 WX_APP_ID、WX_APP_SECRET 已配置时启用微信登录。WX_STAFF_OPENIDS 是用逗号分隔的员工 OpenID 列表，未列入的账号只能进入住客端。密钥只放服务环境。身份模式使用单独数据库，演示密钥在微信模式下一律拒绝。

小程序使用 wx.login 取得临时 code，POST /api/login 传 {code,role:"guest"} 或 {code,role:"staff"}，成功返回 {ok:true,data:{token,expiresAt,role,customerId}}。后续 GET/POST 的 Authorization 为 Bearer 加空格及 token。切换身份需要重新登录。服务端换取身份，不向客户端返回 OpenID、会话密钥或 AppSecret。token 仅驻留进程两小时，服务重启或 401 后需要重新登录。首次住客默认为未入会档案，注册时补真实姓名和电话。手机号相同也不会自动合并档案。

微信模式不接受模拟的微信、支付宝和收款码入账，亦不允许住客自行加余额或发行预售券。没有支付服务商交易凭据时需到店，由员工确认实际收款后记账。员工操作应遵循门店授权和对账流程。接入资料不随仓库发布。
