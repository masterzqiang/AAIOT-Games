Component({
  properties: {
    avatar: {
      type: String,
      value: '',
      observer() {
        this.setData({ failed: false })
      },
    },
    label: String,
    square: Boolean,
  },
  data: { failed: false },
  methods: {
    error() {
      this.setData({ failed: true })
    },
  },
})
