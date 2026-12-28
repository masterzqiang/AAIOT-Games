import { build } from 'esbuild'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

// 执行原生 Page 注册的真实控制器和 API。仅替换 wx 与网络边界，视图渲染另用官方模拟器验证。
export async function loadPage(
  path,
  send = async () => {
    throw Error('此页面不应调用云端')
  },
) {
  const result = await build({
    stdin: {
      contents:
        'import "./' +
        path +
        '.ts";export * as api from "./services/api";export * as board from "./services/board";export * as ui from "./services/ui";export * as viewport from "./shared/viewport";',
      loader: 'ts',
      resolveDir: resolve('miniprogram'),
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    plugins: [
      {
        name: 'test-transport',
        setup(b) {
          b.onResolve({ filter: /(?:^|\/)runtime$/ }, () => ({ path: 'runtime', namespace: 'test' }))
          b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
            contents:
              'export const initialEvent="event_test",storageKey="test",send=wx.transport,practice={roster:""}',
          }))
        },
      },
    ],
  })
  let page,
    actions = [],
    saved = {},
    transport = send
  const wx = {
    getStorageSync: k => saved[k] || '',
    setStorageSync(k, v) {
      saved[k] = v
    },
    transport: call => transport(call),
    getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, statusBarHeight: 47 }),
    getDeviceInfo: () => ({ benchmarkLevel: 22 }),
    getMenuButtonBoundingClientRect: () => ({ top: 52, height: 32, left: 288 }),
    setNavigationBarColor() {},
    showModal(options) {
      actions.push({ action: 'modal', message: options.content })
      options.success({ confirm: true })
    },
    showToast({ title }) {
      actions.push({ action: 'toast', title })
    },
    navigateBack() {
      actions.push({ action: 'back' })
    },
    reLaunch({ url }) {
      actions.push({ action: 'root', url })
    },
    redirectTo({ url }) {
      actions.push({ action: 'replace', url })
    },
    navigateTo({ url }) {
      actions.push({ action: 'navigate', url })
    },
    stopPullDownRefresh() {},
  }
  const mod = { exports: {} }
  const run = new Function('module', 'wx', 'Page', 'getCurrentPages', result.outputFiles[0].text)
  run(
    mod,
    wx,
    o => {
      page = o
    },
    () => [{}, {}],
  )
  assert.ok(page?.data, '没有注册 Page')
  page.setData = (patch, done) => {
    for (const [name, value] of Object.entries(patch)) {
      const keys = name.replace(/\[(\d+)\]/g, '.$1').split('.')
      const k = keys.pop()
      const parent = keys.reduce((obj, part) => obj[part], page.data)
      parent[k] = value
    }
    if (done) done()
  }
  return {
    page,
    actions,
    wx,
    saved,
    replaceTransport: fn => {
      transport = fn
    },
    ...mod.exports,
  }
}
export const input = (value, i = 0) => ({ detail: { value }, currentTarget: { dataset: { i } } })
export const tap = (i = 0, props = {}) => ({ currentTarget: { dataset: { i, ...props } } })
