/**
 * antd 重型档（二档）：页面级组件（表格/表单/选择器/弹窗/上传等）。
 *
 * 只允许在路由守卫里通过 `await import('./plugins/antdHeavy')` 加载；模块顶层 import
 * 即构成独立异步 chunk，注册完成后才放行路由组件渲染。壳层符号切不可重复放进这里
 * （重复注册无意义，且会让两种分档口径失真）。
 *
 * 子组件（a-table-column / a-tab-pane / a-select-option / a-menu-item 等）必须与父组件
 * 同时注册，否则模板解析会命中 "Failed to resolve component" → 白屏/空块。
 * 注册名以 ant-design-vue 4.2.6 的全量安装名称为准（对 SelectOption/TypographyText/
 * TypographyParagraph 做了显式修正，它们的组件 name 分别是 Option/Text/Paragraph）。
 */
import {
  LayoutSider,
  Space,
  Divider,
  Tooltip,
  Empty,
  Spin,
  Alert,
  Drawer,
  Form,
  FormItem,
  Input,
  InputNumber,
  InputSearch,
  Textarea,
  InputPassword,
  InputGroup,
  Select,
  SelectOption,
  Checkbox,
  CheckboxGroup,
  Radio,
  RadioButton,
  RadioGroup,
  Tabs,
  TabPane,
  DatePicker,
  RangePicker,
  Upload,
  Rate,
  Slider,
  Descriptions,
  DescriptionsItem,
  Timeline,
  TimelineItem,
  List,
  ListItem,
  ListItemMeta,
  Collapse,
  CollapsePanel,
  Steps,
  Step,
  PageHeader,
  Breadcrumb,
  BreadcrumbItem,
  Result,
  Pagination,
  Popconfirm,
  Segmented,
  TypographyText,
  TypographyParagraph,
  Table,
  TableColumn,
  Statistic,
  Skeleton,
  Image,
  Progress
} from 'ant-design-vue'
import { getAntdApp } from './antdShell'

export const ANTD_HEAVY_REGISTRY = Object.freeze({
  ALayoutSider: LayoutSider,
  ASpace: Space,
  ADivider: Divider,
  ATooltip: Tooltip,
  AEmpty: Empty,
  ASpin: Spin,
  AAlert: Alert,
  ADrawer: Drawer,
  AForm: Form,
  AFormItem: FormItem,
  AInput: Input,
  AInputNumber: InputNumber,
  AInputSearch: InputSearch,
  ATextarea: Textarea,
  AInputPassword: InputPassword,
  AInputGroup: InputGroup,
  ASelect: Select,
  ASelectOption: SelectOption,
  ACheckbox: Checkbox,
  ACheckboxGroup: CheckboxGroup,
  ARadio: Radio,
  ARadioButton: RadioButton,
  ARadioGroup: RadioGroup,
  ATabs: Tabs,
  ATabPane: TabPane,
  ADatePicker: DatePicker,
  ARangePicker: RangePicker,
  AUpload: Upload,
  ARate: Rate,
  ASlider: Slider,
  ADescriptions: Descriptions,
  ADescriptionsItem: DescriptionsItem,
  ATimeline: Timeline,
  ATimelineItem: TimelineItem,
  AList: List,
  AListItem: ListItem,
  AListItemMeta: ListItemMeta,
  ACollapse: Collapse,
  ACollapsePanel: CollapsePanel,
  ASteps: Steps,
  AStep: Step,
  APageHeader: PageHeader,
  ABreadcrumb: Breadcrumb,
  ABreadcrumbItem: BreadcrumbItem,
  AResult: Result,
  APagination: Pagination,
  APopconfirm: Popconfirm,
  ASegmented: Segmented,
  ATypographyText: TypographyText,
  ATypographyParagraph: TypographyParagraph,
  ATable: Table,
  ATableColumn: TableColumn,
  AStatistic: Statistic,
  ASkeleton: Skeleton,
  AImage: Image,
  AProgress: Progress
})

let installed = false
let installPromise = null

/**
 * 幂等注册重型组件；并发导航只加载/安装一次。
 * 壳层尚未安装（异常启动顺序）时抛错，由守卫捕获并继续导航（宁可无样式不可白屏）。
 */
export function ensureAntdHeavy() {
  if (installed) return Promise.resolve()
  if (installPromise) return installPromise
  installPromise = Promise.resolve()
    .then(() => {
      if (installed) return
      const app = getAntdApp()
      if (!app) throw new Error('[antd-heavy] shell is not installed yet')
      for (const [name, component] of Object.entries(ANTD_HEAVY_REGISTRY)) {
        app.component(name, component)
      }
      installed = true
    })
    .catch((e) => {
      // 失败不缓存，下一次导航（或首次进入）可重试
      installPromise = null
      throw e
    })
  return installPromise
}

export function isAntdHeavyInstalled() {
  return installed
}
