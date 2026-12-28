Component({
  properties: { game: Object, admin: Boolean },
  methods: {
    close() {
      this.triggerEvent('close')
    },
    score() {
      this.triggerEvent('score')
    },
    stay() {},
  },
})
