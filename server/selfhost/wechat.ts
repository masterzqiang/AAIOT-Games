import { RuleError } from '../../domain/errors'

interface WxResult {
  errcode?: number
  openid?: string
  access_token?: string
  expires_in?: number
  result?: { suggest?: string }
}

// Never log URLs, login codes, raw responses, OpenIDs or text. Numeric upstream
// error codes are sufficient to diagnose bad configuration and missing scopes.
export function wechat(appid: string, secret: string, request = fetch) {
  async function call(endpoint: string, query: Record<string, string>, body?: object) {
    const url = new URL('https://api.weixin.qq.com' + endpoint)
    url.search = new URLSearchParams(query).toString()
    const r = await request(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(5500),
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    })
    if (!r.ok) {
      await r.body?.cancel()
      throw Error('WeChat HTTP error')
    }
    const value = (await r.json()) as WxResult
    if (typeof value?.errcode === 'number' && value.errcode)
      console.warn('WeChat', endpoint, value.errcode)
    return value
  }
  let cache: { token: string; until: number } | undefined
  let pending: Promise<string> | undefined
  async function accessToken() {
    if (cache && cache.until > Date.now()) return cache.token
    if (!pending) {
      pending = call('/cgi-bin/stable_token', {}, {
        grant_type: 'client_credential', appid, secret, force_refresh: false,
      }).then(value => {
        if (value.errcode || typeof value.access_token !== 'string' || !value.access_token ||
            typeof value.expires_in !== 'number' || !(value.expires_in > 0))
          throw Error('WeChat token unavailable')
        cache = { token: value.access_token, until: Date.now() + Math.max(0, value.expires_in - 240) * 1000 }
        return cache.token
      }).finally(() => { pending = undefined })
    }
    return pending
  }
  return {
    async login(code: string) {
      const value = await call('/sns/jscode2session', {
        appid, secret, js_code: code, grant_type: 'authorization_code',
      })
      if (value.errcode === 40029 || value.errcode === 40163) return null
      if (value.errcode || typeof value.openid !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(value.openid))
        throw Error('WeChat login unavailable')
      return value.openid
    },
    async review(openid: string, text: string, scene: 1 | 2) {
      if (text.length > 2400) throw new RuleError('INVALID_INPUT', '请缩短需要审核的文字')
      try {
        const token = await accessToken()
        const value = await call('/wxa/msg_sec_check', { access_token: token }, {
          version: 2, scene, openid, content: text,
        })
        if (value.errcode === 0 && value.result?.suggest === 'pass') return
        if (value.errcode === 0 && ['risky', 'review'].includes(value.result?.suggest || ''))
          throw new RuleError('CONTENT_REJECTED', '文字未通过审核，请检查后重新提交')
        if (cache?.token === token && [40001, 40014, 42001].includes(value.errcode || 0)) cache = undefined
      } catch (err) {
        if (err instanceof RuleError) throw err
      }
      throw new RuleError('REVIEW_UNAVAILABLE', '文字审核服务暂不可用，请稍后再试或联系组织者检查微信接口权限')
    },
  }
}
