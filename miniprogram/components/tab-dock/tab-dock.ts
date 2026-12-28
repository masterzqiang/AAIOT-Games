import { paths, replace, root, Tap } from '../../services/ui'
import { api, eventId } from '../../services/api'
import type { Home } from '../../shared/types'
Component({
  properties: { active: String },
  data: {
    items: [
      { key: 'teams', icon: 'home', title: '大厅' },
      { key: 'board', icon: 'tree', title: '对战图' },
      { key: 'book', icon: 'book', title: '图鉴' },
      { key: 'rules', icon: 'info', title: '规则' },
    ],
  },
  methods: {
    async choose(e: Tap) {
      const key = e.currentTarget.dataset.key as string
      if (key === 'book' || key === 'rules') {
        if (key === this.data.active) return
        // 切换图鉴分包时只替换当前页，避免重启整个页面栈导致 routeDone 指向已销毁的视图。
        if (key === 'book' || this.data.active === 'book') replace(paths[key])
        else root(paths[key])
        return
      }
      if (!eventId()) {
        root()
        return
      }
      try {
        const h = await api<Home>('getHome')
        if (!h.me && !h.isOwner) {
          root()
          return
        }
        if (h.phase === 'DRAFT') {
          root(h.isOwner ? paths.manage : paths.index)
          return
        }
        if (h.me && !h.revealed && h.phase === 'PAIRED') {
          root(paths.reveal)
          return
        }
        root(key === 'teams' && h.me ? paths.partner : paths[key])
      } catch {
        root(paths[key])
      }
    },
  },
})
