// 供自建版编译时使用。缺省地址只用于离线构建检查。
export function apiOrigin(input = process.env.WX_API_ORIGIN) {
  if (input === undefined || input === '') return 'https://sport.example.invalid'
  if (!/^https:\/\/(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}\/?$/i.test(input))
    throw Error('WX_API_ORIGIN 请填写 HTTPS 域名，不带路径、端口、账号或签名')
  return new URL(input).origin
}

export const origin = apiOrigin()
