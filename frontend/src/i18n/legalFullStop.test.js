import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setLocale } from './index'

/**
 * data-keep-fullstop 豁免与全站 UI 去中文句号策略并存的行为测试。
 * 注意：data-keep-fullstop 豁免的是 _stripIdeographicFullStops（文本与 title/placeholder 等属性），
 * 普通 UI 区域仍按原策略去掉 。，保证普通提示测试可证伪。
 */
describe('data-keep-fullstop 中文句号豁免', () => {
  beforeEach(async () => {
    document.body.innerHTML = ''
    await setLocale('zh-CN')
  })

  afterEach(async () => {
    document.body.innerHTML = ''
    await setLocale('zh-CN')
  })

  it('1. 普通 UI 去句号与 data-keep-fullstop 保留句号（含 title 属性与裸文本节点）同时成立', async () => {
    document.body.innerHTML =
      '<div class="ui-plain" title="普通标题。">页面提示。</div>' +
      '<div id="keep-box" data-keep-fullstop title="容器标题。"><p>1.1 双方约定。</p><p title="标题。">条款正文。</p></div>' +
      '<div id="text-only-keep" data-keep-fullstop></div>' +
      '<div id="text-only-plain"></div>'

    await setLocale('zh-CN')

    const plain = document.querySelector('.ui-plain')
    const keepBox = document.getElementById('keep-box')
    expect(plain.textContent).toBe('页面提示')
    expect(plain.getAttribute('title')).toBe('普通标题')

    expect(keepBox.textContent).toBe('1.1 双方约定。条款正文。')
    expect(keepBox.getAttribute('title')).toBe('容器标题。')
    expect(keepBox.querySelectorAll('p')[1].getAttribute('title')).toBe('标题。')

    // 根为文本节点时也通过 parentElement.closest 识别豁免
    const keepText = document.createTextNode('裸文本条款。')
    const plainText = document.createTextNode('裸文本提示。')
    document.getElementById('text-only-keep').appendChild(keepText)
    document.getElementById('text-only-plain').appendChild(plainText)
    await new Promise((r) => setTimeout(r, 50))

    expect(keepText.nodeValue).toBe('裸文本条款。')
    expect(plainText.nodeValue).toBe('裸文本提示')
  })

  it('2. 动态插入与全量补扫豁免：data-keep-fullstop 内新增文本保留 。，相邻普通容器仍去 。，撤属性后恢复去 。', async () => {
    document.body.innerHTML =
      '<div id="keep-host" data-keep-fullstop><p id="keep-existing">初始条款。</p></div>' +
      '<div id="plain-host"><p id="plain-existing">初始提示。</p></div>' +
      '<div id="burst-host"></div>'

    await setLocale('zh-CN')

    const keepHost = document.getElementById('keep-host')
    const plainHost = document.getElementById('plain-host')
    const burstHost = document.getElementById('burst-host')

    // childList 插入新段落
    const kp = document.createElement('p')
    kp.textContent = '动态新增条款。'
    keepHost.appendChild(kp)
    const pp = document.createElement('p')
    pp.textContent = '动态新增提示。'
    plainHost.appendChild(pp)

    // characterData 原地改写触发文本节点分支
    document.getElementById('keep-existing').firstChild.nodeValue = '原地改写条款。'
    document.getElementById('plain-existing').firstChild.nodeValue = '原地改写提示。'

    // 同一秒注入 >60 次 DOM 变更触发 _mutationCount 熔断分支的 _scheduleFullScan（150ms 全量补扫）
    for (let i = 0; i < 70; i++) {
      const s = document.createElement('span')
      s.textContent = `提示${i}。`
      burstHost.appendChild(s)
    }

    // 等待超过 _scheduleFullScan 的 150ms 合并窗口
    await new Promise((r) => setTimeout(r, 260))

    expect(kp.textContent).toBe('动态新增条款。')
    expect(document.getElementById('keep-existing').textContent).toBe('原地改写条款。')
    expect(pp.textContent).toBe('动态新增提示')
    expect(document.getElementById('plain-existing').textContent).toBe('原地改写提示')
    // 普通 burst 容器在全量补扫中同样被去句号
    expect(burstHost.textContent.includes('。')).toBe(false)

    // 可证伪对照：移除 data-keep-fullstop 属性后，新增内容回到去句号策略
    keepHost.removeAttribute('data-keep-fullstop')
    const kp2 = document.createElement('p')
    kp2.textContent = '撤豁免后条款。'
    keepHost.appendChild(kp2)
    await new Promise((r) => setTimeout(r, 50))
    expect(kp2.textContent).toBe('撤豁免后条款')
  })

  it('3. 模拟组件英文/中文切换重渲文本后，data-keep-fullstop 内中文 。 仍保留', async () => {
    document.body.innerHTML =
      '<article id="legal-like" data-keep-fullstop><p>3.1 初始中文约定。</p></article>' +
      '<div id="plain-like">普通初始提示。</div>'

    await setLocale('zh-CN')
    expect(document.getElementById('legal-like').textContent).toBe('3.1 初始中文约定。')

    await setLocale('en-US')
    const article = document.getElementById('legal-like')
    // 模拟组件按 langKey 切到英文渲染
    article.innerHTML = '<p>3.1 English agreement clause.</p>'
    expect(article.textContent).toBe('3.1 English agreement clause.')

    // 切回中文：模拟 Vue 重渲出带 。 的中文节点后再触发 setLocale('zh-CN')
    article.innerHTML = '<p>3.1 重渲后的中文约定。</p><p title="重渲标题。">第二段含句号。正文。</p>'
    document.getElementById('plain-like').innerHTML = '<p>重渲的普通提示。</p>'
    await setLocale('zh-CN')

    expect(article.textContent).toBe('3.1 重渲后的中文约定。第二段含句号。正文。')
    expect(article.querySelectorAll('p')[1].getAttribute('title')).toBe('重渲标题。')
    expect(document.getElementById('plain-like').textContent).toBe('重渲的普通提示')
  })
})
