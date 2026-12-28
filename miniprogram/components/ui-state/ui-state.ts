import { root } from '../../services/ui'
Component({
  properties: { error: String, loading: Boolean },
  methods: {
    again() {
      this.triggerEvent('again')
    },
    home() {
      root()
    },
  },
})
