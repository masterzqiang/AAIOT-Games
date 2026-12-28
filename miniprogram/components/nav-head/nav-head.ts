import { back, windowMetrics, root } from '../../services/ui'
/* demo:start */
import { open } from '../../services/ui'
import { practice } from '../../services/runtime'
function roleLabel() {
  const key = practice.role
  return key === 'host' ? '组织者' : key === 'guest' ? '访客甲' : key === 'guest2' ? '访客乙' : key
}
/* demo:end */
Component({
  properties: { dark: Boolean, home: Boolean, caption: String, plain: Boolean },
  data: {
    metrics: windowMetrics(),
    /* demo:start */
    role: roleLabel(),
    /* demo:end */
  },
  lifetimes: {
    attached() {
      this.setData({ metrics: windowMetrics(), /* demo:start */ role: roleLabel() /* demo:end */ })
    },
  },
  pageLifetimes: {
    /* demo:start */ show() {
      this.setData({ role: roleLabel() })
    } /* demo:end */,
    resize() {
      this.setData({ metrics: windowMetrics() })
    },
  },
  methods: {
    prev() {
      back()
    },
    toHome() {
      if (!this.data.home) root()
    },
    /* demo:start */
    demo() {
      open('/pages/sandbox/sandbox')
    },
    /* demo:end */
  },
})
