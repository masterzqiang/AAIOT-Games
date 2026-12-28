import type { GameView } from '../../services/board'
import type { Tap } from '../../services/ui'
Component({
  properties: { matches: { type: Array, value: [] as GameView[] }, wide: Boolean },
  data: { routes: [0, 1] },
  methods: {
    select(e: Tap) {
      this.triggerEvent('select', { id: e.currentTarget.dataset.id })
    },
  },
})
