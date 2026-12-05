import { describe, expect, it } from 'vitest'
import { resolveCommunityGroups } from './techCommunityGroups'

describe('技术解决方案交流群入口', () => {
  it('默认给出企业微信、飞书、钉钉，且每项都有二维码内容', () => {
    const groups = resolveCommunityGroups()
    expect(groups.map(g => g.name)).toEqual(['企业微信交流群', '飞书交流群', '钉钉交流群'])
    for (const group of groups) {
      expect(group.qrText).toBeTruthy()
      expect(group.label).toBeTruthy()
    }
    expect(groups[0].copyable).toBe(true)
    expect(groups[0].qrText).toContain('O19111295446')
    expect(groups[1].link.startsWith('mailto:3514485358@qq.com')).toBe(true)
    expect(groups[2].link.startsWith('mailto:3514485358@qq.com')).toBe(true)
  })

  it('传入群链接后，链接与二维码内容都改用该地址', () => {
    const groups = resolveCommunityGroups({
      wecom: ' https://work.weixin.qq.com/ca/demo ',
      feishu: 'https://applink.feishu.cn/client/chat/chatter/add_by_link?link_token=abc',
      dingtalk: 'https://qr.dingtalk.com/action/joingroup?code=demo',
    })
    expect(groups[0].link).toBe('https://work.weixin.qq.com/ca/demo')
    expect(groups[0].qrText).toBe(groups[0].link)
    expect(groups[0].copyable).toBe(false)
    expect(groups[1].qrText).toBe(groups[1].link)
    expect(groups[2].label).toBe(groups[2].link)
  })
})
