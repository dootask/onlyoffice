import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'
import { closeDb, setDbForTesting } from '#/lib/db'
import { createDef, getDef, listDefs } from '#/lib/repo/defs'
import { listCategoriesHandler, saveCategoriesHandler } from './categories'
import { updateDefHandler } from './defs'

vi.mock('#/lib/dootask-server', () => ({
  verifyUserToken: async (token: string | null) =>
    token ? { userid: Number(token), nickname: `User ${token}` } : null,
}))

beforeEach(() => {
  vi.stubEnv('APPROVE_ADMIN_USER_IDS', '1')
  setDbForTesting(new Database(':memory:'))
})
afterEach(() => {
  closeDb()
  vi.unstubAllEnvs()
})

function req(
  path: string,
  user?: number,
  method = 'GET',
  body?: unknown,
) {
  return new Request(`http://x/apps/approve/api${path}`, {
    method,
    headers: {
      ...(user ? { authorization: `Bearer ${user}` } : {}),
      'content-type': 'application/json',
      'x-lang': 'zh',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

describe('模板分类自定义与模板排序', () => {
  it('默认初始化 5 个内置分类，普通用户可读，仅管理员可改', async () => {
    expect((await listCategoriesHandler(req('/categories'))).status).toBe(401)
    const res = await listCategoriesHandler(req('/categories', 10))
    expect(res.status).toBe(200)
    const { data } = await res.json()
    expect(data.items.map((c: { code: string }) => c.code)).toEqual([
      'attendance',
      'admin',
      'finance',
      'hr',
      'other',
    ])
    expect(
      data.items.every((c: { name: string | null }) => c.name === null),
    ).toBe(true)

    const denied = await saveCategoriesHandler(
      req('/admin/categories', 10, 'PUT', {
        items: [{ code: 'other', name: '其他' }],
      }),
    )
    expect(denied.status).toBe(403)
  })

  it('管理员可重命名、新增、重排、删除分类，删除时自动将模板归入 other', async () => {
    const d1 = createDef({ name: '请假申请', category: 'vacate' }, 1)
    const d2 = createDef({ name: '硬件设计变更', category: 'admin' }, 1)

    const res = await saveCategoriesHandler(
      req('/admin/categories', 1, 'PUT', {
        items: [
          { code: 'admin', name: '设计变更评审' },
          { name: '质量体系文件' },
          { code: 'hr', name: '人事' }, // 未改名，保留 null 维持多语言
          { code: 'other', name: '其他' },
        ],
      }),
    )
    expect(res.status).toBe(200)
    const { data } = await res.json()
    expect(data.items).toHaveLength(4)
    expect(data.items[0]).toMatchObject({
      code: 'admin',
      name: '设计变更评审',
      sort_order: 10,
    })
    expect(data.items[1].code).toMatch(/^cat_/)
    expect(data.items[1].name).toBe('质量体系文件')
    expect(data.items[2]).toMatchObject({ code: 'hr', name: null })
    expect(data.items[3]).toMatchObject({ code: 'other', name: null })

    // attendance 已删除，原 category='vacate'（映射到 attendance）的模板应自动归入 other。
    expect(getDef(d1.id)!.category).toBe('other')
    // admin 保留（仅改名），原模板分类不变。
    expect(getDef(d2.id)!.category).toBe('admin')
  })

  it('校验非法提交：空列表、空名、重复名、删掉 other 均返回 400', async () => {
    const cases = [
      { items: [] },
      { items: [{ code: 'other', name: '' }, { name: '  ' }] },
      {
        items: [
          { code: 'admin', name: '研发评审' },
          { name: '研发评审' },
          { code: 'other', name: '其他' },
        ],
      },
      { items: [{ code: 'admin', name: '研发评审' }] }, // 缺少 other
      {
        items: [
          { code: 'other', name: 'x'.repeat(31) },
        ],
      },
    ]
    for (const payload of cases) {
      const res = await saveCategoriesHandler(
        req('/admin/categories', 1, 'PUT', payload),
      )
      expect(res.status).toBe(400)
    }
  })

  it('模板排序优先级 sort_order 更新后按升序返回', async () => {
    const a = createDef({ name: '模板A', sort_order: 0 }, 1)
    createDef({ name: '模板B', sort_order: 0 }, 1)
    const c = createDef({ name: '模板C', sort_order: 0 }, 1)

    expect(
      (
        await updateDefHandler(
          req(`/defs/${c.id}`, 1, 'PUT', { sort_order: -10 }),
        )
      ).status,
    ).toBe(200)
    expect(
      (
        await updateDefHandler(
          req(`/defs/${a.id}`, 1, 'PUT', { sort_order: 20 }),
        )
      ).status,
    ).toBe(200)

    expect(listDefs().map((d) => d.name)).toEqual(['模板C', '模板B', '模板A'])
  })
})
