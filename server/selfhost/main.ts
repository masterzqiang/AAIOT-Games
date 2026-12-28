import { resolve } from 'node:path'
import { createApi, settings } from './api'
import { panelSettings } from './panel'

process.umask(0o077)
const options = process.argv[2] === '--panel'
  ? panelSettings(__dirname)
  : settings(process.env, resolve('events.sqlite'))
const app = createApi(options)
app.server.listen(18766, '127.0.0.1', () =>
  console.log('AAIOT ready on 127.0.0.1:18766. WeChat configured:', !!options.appSecret, 'Organizer configured:', !!options.admin))
function stop() {
  process.removeListener('SIGINT', stop)
  process.removeListener('SIGTERM', stop)
  void app.close().catch(() => { process.exitCode = 1 })
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
