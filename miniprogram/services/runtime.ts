import type { Call, Response } from '../shared/types'

interface Simulator {
  fixture: string
  role: string
  roster: string
  change(role: string): void
  reset(done: number): void
  request(call: Call): Promise<Response>
}
export const practice: Simulator = require('../dev/engine.js').simulator(wx)
export const initialEvent = practice.fixture
export const storageKey = 'aaiot:practice:active'
export function start() {
  /* 演示无需登录或连接云端。 */
}
export const send = (call: Call) => practice.request(call)
