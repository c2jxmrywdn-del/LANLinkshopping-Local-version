// 个人资料 store：IndexedDB 缓存兜底 + 增量保存 + AES 加密草稿（刷新恢复未保存内容）
//
// P1-02：缓存/草稿/AES 密钥全部按 userId 命名空间隔离（profile:<uid>、ll_draft_profile:<uid>、
// ll_aes_key:<uid>），避免同页签 A 退出后 B 登录看到 A 的姓名/昵称/生日/简介或草稿恢复提示。
// 旧版全局 key（profile / ll_draft_profile / ll_aes_key）不再读取；因无法判定归属，也不主动删除，
// 避免误删同设备其他账号可能仍需要的草稿。
import { defineStore } from 'pinia'
import { userApi } from '../api'
import { getCache, setCache, idbDel } from '../utils/idb'
import { secureSet, secureGet, secureDel, secureClearKey } from '../utils/secureStore'
import { sanitizeBio } from '../utils/validators'
import { useUserStore } from './user'

const TTL = 24 * 60 * 60 * 1000 // 24h

function currentUid() {
  try { return useUserStore().user?.userId ?? null } catch (e) { return null }
}

function normUid(uid) {
  return uid == null || uid === '' ? null : String(uid)
}

function cacheKey(uid) {
  const u = normUid(uid)
  return u ? `profile:${u}` : null
}

function draftKey(uid) {
  const u = normUid(uid)
  return u ? `ll_draft_profile:${u}` : null
}

export const useProfileStore = defineStore('profile', {
  state: () => ({
    profile: null,   // 服务端最新数据（修改基准）
    loaded: false,
    loadError: false, // 无缓存且网络失败时展示重试
    epoch: 0          // 注销/换号代数：丢弃迟到的旧账号响应
  }),
  actions: {
    /** 缓存优先渲染，后台异步拉新；无缓存且失败则标记 loadError 供页面重试 */
    async load() {
      const uid = currentUid()
      const key = cacheKey(uid)
      const epoch = this.epoch
      const cached = key ? await getCache(key) : null
      if (epoch !== this.epoch) return
      if (cached) {
        this.profile = cached
        this.loaded = true
      }
      try {
        const data = await userApi.getProfile()
        if (epoch !== this.epoch) return
        this.profile = data
        this.loaded = true
        this.loadError = false
        if (key) setCache(key, data, TTL)
      } catch (e) {
        if (epoch === this.epoch && !cached) this.loadError = true
      }
    },
    /**
     * 增量保存：仅提交与基准不同的字段
     * @param {object} form 编辑后的完整表单
     * @returns {object|null} 提交后的 profile；无改动返回 null
     */
    async save(form) {
      const uid = currentUid()
      const key = cacheKey(uid)
      const epoch = this.epoch
      const base = this.profile || {}
      const patch = {}
      for (const k of ['realName', 'nickname', 'gender', 'birthday', 'bio']) {
        let v = form[k]
        if (k === 'bio') v = sanitizeBio(v) // 提交前内容合规预检
        if ((v ?? '') !== (base[k] ?? '')) patch[k] = v
      }
      if (Object.keys(patch).length === 0) return null
      const data = await userApi.putProfile(patch)
      // 注销/换号后迟到的响应：不写回内存与缓存，避免把 A 的资料带进 B 的会话
      if (epoch !== this.epoch) return null
      this.profile = data
      if (key) setCache(key, data, TTL)
      // 同步顶栏昵称
      const user = useUserStore()
      if (user.user && data.nickname) {
        user.user.nickname = data.nickname
        localStorage.setItem('ll_user', JSON.stringify(user.user))
      }
      this.clearDraft()
      return data
    },
    /** 头像上传成功后写回缓存 */
    applyAvatar(url) {
      const key = cacheKey(currentUid())
      if (this.profile) {
        this.profile.avatar = url
        if (key) setCache(key, this.profile, TTL)
      }
    },
    /** 换绑手机号/邮箱成功后写回 */
    applyContact(data) {
      const key = cacheKey(currentUid())
      if (data) {
        this.profile = data
        if (key) setCache(key, data, TTL)
      }
    },
    // ===== 草稿（AES 加密写 localStorage，key 与 AES 密钥都按 userId 隔离） =====
    saveDraft(form) {
      const uid = normUid(currentUid())
      if (!uid) return Promise.resolve(false)
      return secureSet(draftKey(uid), form, uid)
    },
    loadDraft() {
      const uid = normUid(currentUid())
      if (!uid) return Promise.resolve(null)
      return secureGet(draftKey(uid), uid)
    },
    clearDraft() {
      const uid = normUid(currentUid())
      if (uid) secureDel(draftKey(uid))
    },
    clear() {
      this.epoch += 1
      this.profile = null
      this.loaded = false
      this.loadError = false
    },
    /**
     * 注销/401 统一清理：只清「当前账号」的内存态、资料缓存、草稿与 AES 密钥；
     * 其他账号的 profile:<uid> 缓存与草稿原样保留（不越权删除）。
     */
    async clearForUser(uid = currentUid()) {
      this.clear()
      const u = normUid(uid)
      if (!u) return
      secureDel(draftKey(u))
      try { await secureClearKey(u) } catch (e) { /* IndexedDB 不可用忽略 */ }
      const key = cacheKey(u)
      if (key) {
        try { await idbDel(key) } catch (e) { /* IndexedDB 不可用忽略 */ }
      }
    }
  }
})
