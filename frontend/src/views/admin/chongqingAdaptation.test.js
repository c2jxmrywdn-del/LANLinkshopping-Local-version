import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import complianceNoteSource from '../../components/techservice/TechComplianceNote.vue?raw'
import techPoliciesSource from '../../views/techservice/TechPolicies.vue?raw'
import techPilotSource from '../../views/techservice/TechPilot.vue?raw'
import adminTechServiceSource from '../../views/admin/AdminTechService.vue?raw'
import aboutUsSource from '../../views/AboutUs.vue?raw'
import merchantApplySource from '../../views/MerchantApply.vue?raw'
import shipModalSource from '../../components/merchant/ShipModal.vue?raw'
import addressPanelSource from '../../components/account/AddressPanel.vue?raw'
import centerFinanceSource from '../../views/merchant/CenterFinance.vue?raw'
import centerStoreSource from '../../views/merchant/CenterStore.vue?raw'
import reconciliationSource from '../../components/logistics/ReconciliationWorkbench.vue?raw'
import traceDrawerSource from '../../components/merchant/TraceDrawer.vue?raw'
import corporateBankCardSource from '../../components/payment/MerchantCorporateBankCard.vue?raw'
import i18nExtraSource from '../../i18n/zh-en-extra.js?raw'
import techServiceSource from '../techservice/TechService.vue?raw'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../../../..')
const backendSrc = path.resolve(repoRoot, 'backend/src/main/java/com/lanlink/shopping')

function readBackend(rel) {
  return fs.readFileSync(path.resolve(backendSrc, rel), 'utf8')
}

// 样式文件用 fs 直读（vitest 下 ?raw 对 CSS 返回空串）
const techServiceCssSource = fs.readFileSync(path.resolve(here, '../../styles/techservice.css'), 'utf8')

describe('重庆本地化适配回归', () => {
  it('前端合规说明与政策/资源/占位文案已切换为重庆，不再残留原华东/华南示例', () => {
    expect(complianceNoteSource).toContain('重庆公共产权交易所')
    expect(complianceNoteSource).toContain('Chongqing Public Property Rights Exchange')
    expect(complianceNoteSource).not.toContain('上海技术交易所')
    expect(complianceNoteSource).not.toContain('Shanghai Technology Exchange')

    expect(techPoliciesSource).not.toContain('上海')
    expect(techPoliciesSource).not.toContain('杭州')
    expect(techPoliciesSource).toContain("'重庆'")
    expect(techPoliciesSource).toContain("'Chongqing'")
    expect(techPilotSource).not.toContain('长三角')
    expect(techPilotSource).toContain("'重庆'")
    expect(adminTechServiceSource).not.toContain('上海 / 杭州 / 苏州')
    expect(adminTechServiceSource).toContain('重庆 / 渝北 / 两江新区')
    expect(aboutUsSource).not.toContain('华东 / 上海')
    expect(aboutUsSource).toContain('例如：重庆 / 渝北区')

    expect(merchantApplySource).not.toContain('110101198503151234')
    expect(merchantApplySource).not.toContain('招商银行股份有限公司北京建国门支行')
    expect(merchantApplySource).not.toContain('北京市海淀区中关村')
    expect(merchantApplySource).toContain('500112198503151234')
    expect(merchantApplySource).toContain('中国工商银行股份有限公司重庆渝北支行')
    expect(merchantApplySource).toContain('重庆市渝北区金开大道西段106号')

    expect(shipModalSource).not.toContain('江苏省苏州市工业园区')
    expect(shipModalSource).toContain('重庆市渝北区龙溪街道')
    expect(addressPanelSource).not.toContain('广东省 深圳市 南山区')
    expect(addressPanelSource).toContain('重庆市 渝北区 龙溪街道')
    expect(centerFinanceSource).not.toContain('深圳科技园')
    expect(centerFinanceSource).toContain('重庆渝北支行')
    expect(centerStoreSource).not.toContain('深圳科技园')
    expect(centerStoreSource).toContain('重庆渝北支行')
    expect(reconciliationSource).not.toContain('华东线')
    expect(reconciliationSource).toContain('重庆线')
    expect(traceDrawerSource).not.toContain("'深圳'")
    expect(traceDrawerSource).toContain("'重庆'")
    expect(corporateBankCardSource).not.toContain('深圳市高新工业智联科技有限公司')
    expect(corporateBankCardSource).toContain('重庆市高新工业智联科技有限公司')

    expect(i18nExtraSource).toContain('重庆公共产权交易所')
    expect(i18nExtraSource).not.toContain('上海技术交易所')
    expect(i18nExtraSource).not.toContain('Shanghai Technology Exchange')
    // 屏蔽后仅剩 2 家机构：≤3 家时静态成行，避免滚动副本不足露出空白
    expect(techServiceSource).toContain('organizations.length > 3')
    expect(techServiceSource).toContain('tech-marquee-static')
    expect(techServiceCssSource).toContain('.tech-marquee-static')
  })

  it('后端种子代码已切换为重庆机构、专家、政策、中试资源与合规口径', () => {
    const demo = readBackend('module/techservice/config/TechServiceDemoDataInitializer.java')
    const p0 = readBackend('module/techservice/config/TechP0SeedInitializer.java')
    const p1 = readBackend('module/techservice/config/TechP1SeedInitializer.java')
    const guard = readBackend('module/techservice/service/TechComplianceGuard.java')
    const dataInit = readBackend('config/DataInitializer.java')
    const all = demo + p0 + p1 + guard + dataInit

    expect(all).toContain('重庆公共产权交易所')
    for (const word of ['上海技术交易所', '上海交通大学', '华东理工大学', '杭州科创', '长三角技术转移联盟',
      '同济大学', '复旦大学', '上海电气', '东华大学', '浙江大学', '申城', '沪联', '华东某', '上海某高校']) {
      expect(all, `后端仍残留 ${word}`).not.toContain(word)
    }
    expect(p1).not.toContain('"上海"')
    expect(p1).not.toContain('"杭州"')
    expect(p1).not.toContain('"苏州"')
    expect(p1).toContain('两江新区某新材料中试基地（示例）')
    expect(demo).toContain('重庆大学 机械与运载工程学院')
    expect(demo).toContain('重庆理工大学 材料科学与工程学院')
    expect(demo).toContain('重庆两江科创服务联盟（示例）')
    expect(demo).toContain('成渝地区技术转移与专利开放许可政策')
    expect(demo).toContain('重庆市促进科技成果转化条例')
    expect(demo).toContain('重庆市科技成果高效转化行动计划（2024—2027年）')
    expect(demo).toContain('重庆某高校（演示脱敏）')
    expect(demo).not.toContain('国家级技术交易场所')
    expect(p0).toContain('中国科学院重庆绿色智能技术研究院（示例）')
    expect(p0).toContain('成渝技术转移联盟（示例）')
    expect(guard).toContain('重庆公共产权交易所等交易场所')
    expect(dataInit).toContain('中国工商银行股份有限公司重庆渝北支行')
    expect(dataInit).toContain('重庆市渝北区金开大道西段106号')
    expect(dataInit).toContain('500112198503151234')
    expect(dataInit).not.toContain('招商银行股份有限公司北京建国门支行')
    expect(dataInit).not.toContain('北京市海淀区中关村')
  })
})
