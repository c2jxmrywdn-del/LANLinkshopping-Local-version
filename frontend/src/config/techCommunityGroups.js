/**
 * 技术解决方案工单提交成功页的交流群入口
 *
 * 真实群邀请链接用 VITE_TECH_GROUP_WECOM / FEISHU / DINGTALK 覆盖
 * （必须在调用处静态读取 import.meta.env.VITE_*，Vite 才会注入）
 * 未配置时仍给出可扫的二维码和可点的入口：企业微信用项目公开微信号，
 * 飞书、钉钉用邮件申请入群，避免页面上出现点了没反应的空链接
 */

const WECHAT_ID = 'O19111295446'
const JOIN_EMAIL = '3514485358@qq.com'

function clean(value) {
  return String(value || '').trim()
}

function mailto(subject) {
  return `mailto:${JOIN_EMAIL}?subject=${encodeURIComponent(subject)}`
}

export function resolveCommunityGroups({ wecom = '', feishu = '', dingtalk = '' } = {}) {
  const wecomLink = clean(wecom)
  const feishuLink = clean(feishu)
  const dingtalkLink = clean(dingtalk)
  const feishuFallback = mailto('加入飞书交流群')
  const dingtalkFallback = mailto('加入钉钉交流群')

  return [
    {
      key: 'wecom',
      name: '企业微信交流群',
      hint: '扫码或复制微信号加入',
      link: wecomLink,
      label: wecomLink || WECHAT_ID,
      qrText: wecomLink || `微信：${WECHAT_ID}，备注：技术解决方案交流群`,
      copyable: !wecomLink,
    },
    {
      key: 'feishu',
      name: '飞书交流群',
      hint: '扫码或打开链接加入',
      link: feishuLink || feishuFallback,
      label: feishuLink || '发邮件加入飞书交流群',
      qrText: feishuLink || feishuFallback,
      copyable: false,
    },
    {
      key: 'dingtalk',
      name: '钉钉交流群',
      hint: '扫码或打开链接加入',
      link: dingtalkLink || dingtalkFallback,
      label: dingtalkLink || '发邮件加入钉钉交流群',
      qrText: dingtalkLink || dingtalkFallback,
      copyable: false,
    },
  ]
}
