import { describe, it, expect } from 'vitest'
import workOrdersSource from './WorkOrders.vue?raw'
import apiSource from '../../api/index.js?raw'
import i18nSource from '../../i18n/zh-en-extra.js?raw'

describe('产线工单工作台：我的工单 / 我参与的', () => {
  it('两个视图分别调用 mine 与 assigned，并支持 tab 切换', () => {
    expect(workOrdersSource).toContain('techWorkOrderApi.mine()')
    expect(workOrdersSource).toContain('techWorkOrderApi.assigned()')
    expect(workOrdersSource).toContain('Promise.allSettled')
    expect(workOrdersSource).toContain('a-radio-button value="mine"')
    expect(workOrdersSource).toContain('a-radio-button value="assigned"')
    expect(workOrdersSource).toContain('viewMode')
    expect(workOrdersSource).toContain('changeView')
    expect(apiSource).toContain("assigned: () => request.get('/tech/work-orders/assigned')")
  })

  it('我参与的列表展示服务商/陪跑人，详情走 byNo 且保留沟通逻辑', () => {
    expect(workOrdersSource).toContain('item.providerName')
    expect(workOrdersSource).toContain('item.escortName')
    expect(workOrdersSource).toContain('techWorkOrderApi.byNo(orderNo)')
    expect(workOrdersSource).toContain('loadNotes(order.value.orderId)')
    expect(workOrdersSource).toContain('order.value.mine === false')
    expect(workOrdersSource).toContain('我参与的任务')
  })

  it('空态/错误态/加载态齐全，且文案明确平台派单/陪跑', () => {
    expect(workOrdersSource).toContain('currentOrders')
    expect(workOrdersSource).toContain('emptyText')
    expect(workOrdersSource).toContain('listError')
    expect(workOrdersSource).toContain('detailError')
    expect(workOrdersSource).toContain('a-spin')
    expect(workOrdersSource).toContain('平台派单 / 陪跑任务')
    expect(workOrdersSource).toContain('暂无平台派单或陪跑任务')
  })

  it('i18n 清理旧抢单/接单文案，保留新的工单视图词条', () => {
    expect(i18nSource).not.toContain('专人抢单')
    expect(i18nSource).not.toContain('平台发布 · 专人抢单')
    expect(i18nSource).not.toContain('创建服务工单，专人接单对接')
    expect(i18nSource).toContain("'我参与的'")
    expect(i18nSource).toContain("'平台派单 / 陪跑任务'")
    expect(i18nSource).toContain("'提交需求，平台匹配 + 专人陪跑'")
  })
})