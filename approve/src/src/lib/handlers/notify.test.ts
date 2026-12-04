import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'
import { closeDb, setDbForTesting } from '#/lib/db'
import { createDef } from '#/lib/repo/defs'
import { getActiveTask } from '#/lib/repo/tasks'
import { createInstHandler } from './insts'
import { actTaskHandler } from './tasks'

const sentCards: Array<{ userid: number; text: string }> = []

vi.mock('#/lib/dootask-server', () => ({
  verifyUserToken: async (token: string | null) =>
    token ? { userid: Number(token), nickname: `User ${token}` } : null,
  getUserPrimaryDept: async () => null,
  fetchRoleUsers: async () => [],
  fetchUserLeaders: async () => [],
  resolveUsers: async (ids: Array<number>) =>
    Object.fromEntries(
      ids.map((id) => [id, { userid: id, nickname: `User ${id}` }]),
    ),
  buildDetailCard: (id: number, label: string, from: string) =>
    `[card:${id}:${from}:${label}]`,
  sendApprovalCard: async (userid: number, text: string) => {
    sentCards.push({ userid, text })
    return null
  },
}))

beforeEach(() => {
  sentCards.length = 0
  setDbForTesting(new Database(':memory:'))
})
afterEach(() => {
  closeDb()
})

function post(path: string, user: number, body: unknown) {
  return new Request(`http://x/apps/approve/api${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${user}`,
      'content-type': 'application/json',
      'x-lang': 'zh',
    },
    body: JSON.stringify(body),
  })
}

describe('抄送人消息通知', () => {
  it('末尾抄送节点：发起时不通知抄送人；全部审批通过后向抄送人发 1 条已通过提醒', async () => {
    const def = createDef(
      {
        name: '设计评审',
        form_schema: '[]',
        flow_nodes: JSON.stringify({
          nodeId: 'start',
          type: 'start',
          childNode: {
            nodeId: 'a1',
            type: 'approver',
            settype: 'specific',
            approveMode: 'or',
            userIds: [20],
            childNode: {
              nodeId: 'cc_end',
              type: 'notifier',
              settype: 'specific',
              userIds: [30, 31],
            },
          },
        }),
      },
      1,
    )

    const startRes = await (
      await createInstHandler(post('/insts', 10, { defId: def.id, formData: {} }))
    ).json()
    const instId = startRes.data.id as number

    // 发起时仅通知审批人 20，不提前通知末尾抄送人。
    expect(sentCards.map((c) => c.userid)).toEqual([20])

    sentCards.length = 0
    const task = getActiveTask(instId)!
    const actRes = await actTaskHandler(
      post(`/tasks/${task.id}/act`, 20, { action: 'approve' }),
    )
    expect(actRes.status).toBe(200)

    // 全部通过后：通知发起人 10 + 末尾抄送人 30、31，每人恰好 1 条。
    expect(sentCards.map((c) => c.userid).sort()).toEqual([10, 30, 31])
    const ccCards = sentCards.filter((c) => c.userid === 30 || c.userid === 31)
    expect(ccCards).toHaveLength(2)
    expect(ccCards.every((c) => c.text.includes('已通过'))).toBe(true)
    expect(ccCards.every((c) => c.text.includes(':/cc:'))).toBe(true)
  })

  it('中间抄送节点：流经时通知抄送，全部通过后再补发已通过提醒', async () => {
    const def = createDef(
      {
        name: '变更评审',
        form_schema: '[]',
        flow_nodes: JSON.stringify({
          nodeId: 'start',
          type: 'start',
          childNode: {
            nodeId: 'a1',
            type: 'approver',
            settype: 'specific',
            approveMode: 'or',
            userIds: [20],
            childNode: {
              nodeId: 'cc_mid',
              type: 'notifier',
              settype: 'specific',
              userIds: [30],
              childNode: {
                nodeId: 'a2',
                type: 'approver',
                settype: 'specific',
                approveMode: 'or',
                userIds: [21],
              },
            },
          },
        }),
      },
      1,
    )

    const startRes = await (
      await createInstHandler(post('/insts', 10, { defId: def.id, formData: {} }))
    ).json()
    const instId = startRes.data.id as number
    expect(sentCards.map((c) => c.userid)).toEqual([20])

    // 第一级通过 → 推进经过中间抄送人 30 + 第二级审批人 21
    sentCards.length = 0
    await actTaskHandler(
      post(`/tasks/${getActiveTask(instId)!.id}/act`, 20, { action: 'approve' }),
    )
    expect(sentCards.map((c) => c.userid).sort()).toEqual([21, 30])

    // 第二级通过 → 整单通过，通知发起人 10 + 抄送人 30（已通过）
    sentCards.length = 0
    await actTaskHandler(
      post(`/tasks/${getActiveTask(instId)!.id}/act`, 21, { action: 'approve' }),
    )
    expect(sentCards.map((c) => c.userid).sort()).toEqual([10, 30])
    expect(
      sentCards.find((c) => c.userid === 30)!.text.includes('已通过'),
    ).toBe(true)
  })

  it('审批驳回时不给抄送人发通过提醒', async () => {
    const def = createDef(
      {
        name: '技术文件审批',
        form_schema: '[]',
        flow_nodes: JSON.stringify({
          nodeId: 'start',
          type: 'start',
          childNode: {
            nodeId: 'cc0',
            type: 'notifier',
            settype: 'specific',
            userIds: [30],
            childNode: {
              nodeId: 'a1',
              type: 'approver',
              settype: 'specific',
              approveMode: 'or',
              userIds: [20],
            },
          },
        }),
      },
      1,
    )

    const startRes = await (
      await createInstHandler(post('/insts', 10, { defId: def.id, formData: {} }))
    ).json()
    const instId = startRes.data.id as number
    expect(sentCards.map((c) => c.userid).sort()).toEqual([20, 30])

    sentCards.length = 0
    await actTaskHandler(
      post(`/tasks/${getActiveTask(instId)!.id}/act`, 20, { action: 'reject' }),
    )
    expect(sentCards.map((c) => c.userid)).toEqual([10])
    expect(sentCards[0].text.includes('被拒绝')).toBe(true)
  })
})
