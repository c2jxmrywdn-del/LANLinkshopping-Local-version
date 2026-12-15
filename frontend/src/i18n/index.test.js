import { describe, it, expect, beforeEach } from 'vitest'
import { t, setLocale } from './index'

describe('轻量 i18n', () => {
  beforeEach(() => setLocale('zh-CN'))

  it('中文取值', () => {
    expect(t('acct.nav.profile')).toBe('个人信息')
    expect(t('acct.profile.male')).toBe('男')
  })

  it('英文切换', async () => {
    await setLocale('en-US')
    expect(t('acct.nav.profile')).toBe('Profile')
    expect(t('acct.profile.male')).toBe('Male')
  })

  it('插值 {n}', () => {
    expect(t('acct.profile.bioHelp', { n: 12 })).toBe('剩余可输入 12 字')
  })

  it('未知 key 回退到 key 本身', () => {
    expect(t('no.such.key')).toBe('no.such.key')
  })

  it('核心商户资质词条可在英文界面正常显示', async () => {
    document.body.innerHTML = '<div>营业执照 · 税务登记号 · 查看原件 · 记录</div>'
    await setLocale('en-US')
    expect(document.body.textContent).toContain('Business License')
    expect(document.body.textContent).toContain('Tax Registration No.')
    expect(document.body.textContent).toContain('View Original')
    expect(document.body.textContent).toContain('Record')

    await setLocale('zh-CN')
    expect(document.body.textContent).toContain('营业执照')
    expect(document.body.textContent).toContain('税务登记号')
    expect(document.body.textContent).toContain('查看原件')
    expect(document.body.textContent).toContain('记录')
  })

  it('快照覆盖状态词条（已分析徽标 / 未分析指引 / 网络资讯降级标注）', async () => {
    document.body.innerHTML =
      '<div class="a">已分析 379/379</div>' +
      '<span class="b" title="未分析 · 整点 50 分后自动纳入">未分析 · 整点 50 分后自动纳入</span>' +
      '<span class="c">网络资讯暂缺（降级）</span>'
    await setLocale('en-US')
    // 已分析 N/M：动态数字部分保留，词条部分整译
    expect(document.querySelector('.a').textContent).toBe('Analyzed 379/379')
    expect(document.querySelector('.b').textContent).toBe('Not analyzed · joins the auto chain at :50')
    expect(document.querySelector('.b').getAttribute('title')).toBe('Not analyzed · joins the auto chain at :50')
    expect(document.querySelector('.c').textContent).toBe('Web info unavailable (degraded)')

    await setLocale('zh-CN')
    expect(document.querySelector('.a').textContent).toBe('已分析 379/379')
    expect(document.querySelector('.b').textContent).toBe('未分析 · 整点 50 分后自动纳入')
    expect(document.querySelector('.c').textContent).toBe('网络资讯暂缺（降级）')
  })

  it('页面文案去掉中文句号，输入内容保留', () => {
    document.body.innerHTML =
      '<p>请先登录。保存成功。</p>' +
      '<span title="订单已创建。">查看详情</span>' +
      '<input placeholder="请填写。" />' +
      '<textarea>请输入。</textarea>'
    setLocale('zh-CN')
    expect(document.querySelector('p').textContent).toBe('请先登录保存成功')
    expect(document.querySelector('span').getAttribute('title')).toBe('订单已创建')
    expect(document.querySelector('input').getAttribute('placeholder')).toBe('请填写')
    expect(document.querySelector('textarea').value).toBe('请输入。')
  })

  it('去掉中文句号后再按整句翻译', async () => {
    document.body.innerHTML = '<div>保存成功。</div>'
    await setLocale('en-US')
    expect(document.querySelector('div').textContent).toBe('Saved')
    await setLocale('zh-CN')
    expect(document.querySelector('div').textContent).toBe('保存成功')
  })

  it('后插入的页面文案也会去掉中文句号', async () => {
    document.body.innerHTML = '<div id="host"></div>'
    setLocale('zh-CN')
    document.getElementById('host').appendChild(document.createTextNode('请先登录。'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(document.getElementById('host').textContent).toBe('请先登录')
  })

  it('非法语言回退中文', () => {
    setLocale('fr-FR')
    expect(t('acct.nav.profile')).toBe('个人信息')
  })
})
