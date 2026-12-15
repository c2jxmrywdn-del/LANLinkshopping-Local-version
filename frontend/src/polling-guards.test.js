import { describe, it, expect } from 'vitest'
import membership from './views/MembershipCenter.vue?raw'
import chat from './views/Chat.vue?raw'
import centerLive from './views/merchant/CenterLive.vue?raw'
import supportChat from './components/SupportChat.vue?raw'
import liveRoom from './views/live/LiveRoomView.vue?raw'

/**
 * P2-04：轮询 in-flight 守卫。
 * 定时器间隔小于接口 RTT 时，裸 setInterval(async ...) 会产生并发请求与乱序覆盖；
 * 5 个高频轮询点必须有 busy 标志且 guard/finally 成对出现（不改变正常轮询频率）。
 */
const lf = (s) => s.replace(/\r\n/g, '\n')

describe('轮询 in-flight 守卫（P2-04）', () => {
  it('MembershipCenter：支付状态轮询有 payPollBusy 守卫', () => {
    const s = lf(membership)
    expect(s).toContain('let payPollBusy=false')
    expect(s).toMatch(/if\(payPollBusy\)return/)
    expect(s).toMatch(/finally\{payPollBusy=false\}/)
  })

  it('Chat：消息轮询有 pollBusy 守卫', () => {
    const s = lf(chat)
    expect(s).toContain('let pollBusy = false')
    expect(s).toMatch(/if \(pollBusy\) return/)
    expect(s).toMatch(/finally \{ pollBusy = false \}/)
  })

  it('CenterLive：统计与评论轮询各有独立守卫', () => {
    const s = lf(centerLive)
    expect(s).toContain('let statsBusy = false')
    expect(s).toContain('let chatBusy = false')
    expect(s).toMatch(/statsBusy\) return/)
    expect(s).toMatch(/chatBusy\) return/)
    expect(s).toMatch(/finally \{ statsBusy = false \}/)
    expect(s).toMatch(/finally \{ chatBusy = false \}/)
  })

  it('SupportChat：历史同步有 historyBusy 守卫', () => {
    const s = lf(supportChat)
    expect(s).toContain('let historyBusy = false')
    expect(s).toMatch(/if \(historyBusy\) return/)
    expect(s).toMatch(/finally \{ historyBusy = false \}/)
  })

  it('LiveRoomView：评论与房间状态轮询各有独立守卫', () => {
    const s = lf(liveRoom)
    expect(s).toContain('let commentBusy = false')
    expect(s).toContain('let roomBusy = false')
    expect(s).toMatch(/if \(commentBusy\) return/)
    expect(s).toMatch(/if \(roomBusy\) return/)
    expect(s).toMatch(/finally \{ commentBusy = false \}/)
    expect(s).toMatch(/finally \{ roomBusy = false \}/)
  })
})
