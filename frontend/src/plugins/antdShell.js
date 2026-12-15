/**
 * antd 壳层（一档）：仅首屏壳层使用的 18 个符号（含 Modal：全局 CookieConsent 使用）。
 *
 * 由 main.js 在 app.mount 前动态 import 并 install，避免 ant-design-vue 进入 entry。
 * 这里只放 MainLayout/App 真正用到的组件（外加少量壳层通用件），页面级组件一律进
 * plugins/antdHeavy.js，由路由守卫在进入内容路由前按需注册。
 */
import {
  ConfigProvider,
  Layout,
  LayoutHeader,
  LayoutContent,
  LayoutFooter,
  Menu,
  MenuItem,
  MenuDivider,
  SubMenu,
  Dropdown,
  Badge,
  Tag,
  Card,
  Row,
  Col,
  Button,
  Switch,
  Modal,
  message
} from 'ant-design-vue'

export const ANTD_SHELL_REGISTRY = Object.freeze({
  AConfigProvider: ConfigProvider,
  ALayout: Layout,
  ALayoutHeader: LayoutHeader,
  ALayoutContent: LayoutContent,
  ALayoutFooter: LayoutFooter,
  AMenu: Menu,
  AMenuItem: MenuItem,
  AMenuDivider: MenuDivider,
  ASubMenu: SubMenu,
  ADropdown: Dropdown,
  ABadge: Badge,
  ATag: Tag,
  ACard: Card,
  ARow: Row,
  ACol: Col,
  AButton: Button,
  ASwitch: Switch,
  AModal: Modal
})

let installed = false
let appRef = null

/** 壳层安装时记住 app 实例，供 heavy 档注册与路由守卫复用（避免 router 直接依赖 app）。 */
export function bindAntdApp(app) {
  appRef = app
}

export function getAntdApp() {
  return appRef
}

export function isAntdShellInstalled() {
  return installed
}

/** 幂等安装壳层组件 + $message（模板中无 $message 用法，保留兼容旧代码/插件）。 */
export function installAntdShell(app) {
  if (installed) return
  if (!app) throw new Error('[antd-shell] app instance is required')
  bindAntdApp(app)
  for (const [name, component] of Object.entries(ANTD_SHELL_REGISTRY)) {
    app.component(name, component)
  }
  app.config.globalProperties.$message = message
  installed = true
}
