// 会话切换统一清理（P1-01/P1-02）
//
// 注销、401 踢出、换号登录前必须调用，避免同一页签里 A 的会员等级/折扣/订阅、购物车数量、
// 主题语言、个人资料缓存与草稿泄漏给 B。图片/头像等持久化缓存按 userId 命名空间隔离，
// 这里只清「当前账号」的数据（profile.clearForUser(uid)）。
import { useMembershipStore } from '../store/membership'
import { useCartStore } from '../store/cart'
import { useSettingsStore } from '../store/settings'
import { useProfileStore } from '../store/profile'
import { setLocale } from '../i18n'

function safely(fn) {
  try { return fn() } catch (e) { return undefined }
}

/** 注销/401 时清掉本机显式语言选择（登录前复位不清，保留“英文模式登录不弹回中文”的既有语义） */
function clearLocalLocale() {
  try { localStorage.removeItem('ll_locale') } catch (e) { /* 存储不可用忽略 */ }
}

/** 只复位内存态：换号登录前调用；不删除任何账号的持久化缓存 */
export function resetSessionStores() {
  safely(() => useMembershipStore().reset())
  safely(() => useCartStore().clear())
  safely(() => useSettingsStore().clear())
  safely(() => useProfileStore().clear())
}

/** 注销/401：复位内存态 + 清当前账号的资料缓存、草稿与 AES 密钥（不越权删除其他账号数据） */
export function cleanupSession(uid) {
  safely(() => useMembershipStore().reset())
  safely(() => useCartStore().clear())
  const settings = safely(() => useSettingsStore())
  const settingsPurged = settings ? safely(() => settings.clear()) : null
  // clear 的 applyAppearance 会按 A 的 ll_locale 应用/写回语言；随后：
  // 1) 移除本地覆盖；2) 仅内存复位默认语言（persist:false），不写回存储，
  // 保证 B 登录后服务端返回的语言（如 en-US）不被 A 会话遗留值覆盖
  safely(clearLocalLocale)
  safely(() => { Promise.resolve(setLocale('zh-CN', { persist: false })).catch(() => {}) })
  const profile = safely(() => useProfileStore())
  const profilePurged = profile ? safely(() => profile.clearForUser(uid)) : null
  // 等待两处 IndexedDB 删除完成，避免下一账号登录瞬间读到上一账号缓存
  return Promise.all([Promise.resolve(settingsPurged), Promise.resolve(profilePurged)]).catch(() => {})
}
