// 仅供首次部署时临时查询本人身份。独立于 event，查询后可删除整个临时函数。
const cloud = require('wx-server-sdk')

exports.main = async () => {
  cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
  const { OPENID, APPID } = cloud.getWXContext()
  if (!OPENID || !APPID || APPID !== process.env.ALLOWED_APPID)
    return { error: '请核对 ALLOWED_APPID 并从对应的微信小程序调用' }
  return { appid: APPID, openid: OPENID }
}
