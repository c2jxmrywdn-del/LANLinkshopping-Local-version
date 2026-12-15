import { defineStore } from 'pinia'
import { cartApi } from '../api'
import { trackEvent } from '../utils/analytics'

export const useCartStore = defineStore('cart', {
  state: () => ({ items: [], epoch: 0 }),
  getters: {
    count: (s) => s.items.reduce((n, i) => n + i.quantity, 0),
    checkedItems: (s) => s.items.filter((i) => i.checked),
    total: (s) => s.checkedItems.reduce((n, i) => n + Number(i.subtotal), 0)
  },
  actions: {
    async load() {
      const epoch = this.epoch
      const items = await cartApi.list() || []
      // clear 之后迟到的响应属于上一个账号：丢弃，避免跨账号串购物车
      if (epoch !== this.epoch) return
      this.items = items
    },
    /** 注销/切换账号时清空（服务端购物车按账号隔离，本地不能留上一个账号的快照） */
    clear() {
      this.epoch += 1
      this.items = []
    },
    async add(prodId, quantity) {
      await cartApi.add({ prodId, quantity })
      await this.load()
      trackEvent('add_to_cart', { prodId, quantity: Number(quantity) || 1 })
    },
    async remove(cartId) { await cartApi.remove(cartId); await this.load() },
    async setQty(cartId, q) { await cartApi.updateQty(cartId, q); await this.load() },
    async setChecked(cartId, checked) { await cartApi.setChecked(cartId, checked ? 1 : 0); const item=this.items.find(i=>i.cartId===cartId); if(item) item.checked=checked ? 1 : 0 },
    async setAllChecked(checked) { const targets=this.items.filter(i=>Boolean(i.checked)!==checked); await Promise.all(targets.map(i=>cartApi.setChecked(i.cartId, checked?1:0))); await this.load() }
  }
})
