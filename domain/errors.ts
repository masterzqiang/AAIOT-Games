export class RuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly latestVersion?: number,
    readonly currentName?: string,
  ) {
    super(message)
  }
}
export function check(condition: unknown, code: string, message: string): asserts condition {
  if (!condition) throw new RuleError(code, message)
}
export function version(expected: unknown, current: number, currentName?: string) {
  if (expected !== current)
    throw new RuleError('STALE_VERSION', '内容已更新，请刷新核对后再提交', current, currentName)
}
export function valid(condition: unknown, message = '请核对提交的内容'): asserts condition {
  check(condition, 'INVALID_INPUT', message)
}
