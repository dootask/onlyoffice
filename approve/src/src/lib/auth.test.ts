import { afterEach, describe, expect, it, vi } from 'vitest'
import { getRequestToken, requireUser } from './auth'

// requireUser → verifyUserToken（打主程序）。测试里 mock 成有令牌即过鉴权：
// 支持 u:<id> 或 u:<id>:admin 格式模拟系统管理员身份。
vi.mock('#/lib/dootask-server', () => ({
  verifyUserToken: async (token: string | null) => {
    if (!token) return null
    const m = /^u:(\d+)(?::(admin))?$/.exec(token)
    const userid = m ? Number(m[1]) : 10
    const identity = m?.[2] === 'admin' ? ['admin'] : []
    return { userid, nickname: `用户${userid}`, email: undefined, identity }
  },
}))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})

const URL = 'http://x/apps/approve/api/me'

describe('getRequestToken', () => {
  it('取 Authorization: Bearer 里的应用令牌', () => {
    const r = new Request(URL, { headers: { authorization: 'Bearer dta_a' } })
    expect(getRequestToken(r)).toBe('dta_a')
  })

  it('不认旧的 Token / x-user-token 头和地址参数', () => {
    const r = new Request(`${URL}?user_token=c&token=d`, {
      headers: { Token: 'b', 'x-user-token': 'a' },
    })
    expect(getRequestToken(r)).toBeNull()
  })

  it('不是 Bearer 时为 null', () => {
    const r = new Request(URL, { headers: { authorization: 'Basic abc' } })
    expect(getRequestToken(r)).toBeNull()
  })
})

describe('requireUser', () => {
  it('带应用令牌可通过鉴权', async () => {
    const r = new Request(URL, { headers: { authorization: 'Bearer u:7' } })
    const auth = await requireUser(r)
    expect(auth).not.toBeInstanceOf(Response)
    if (!(auth instanceof Response)) expect(auth.userId).toBe(7)
  })

  it('无凭据返回 401', async () => {
    const auth = await requireUser(new Request(URL))
    expect(auth).toBeInstanceOf(Response)
    if (auth instanceof Response) expect(auth.status).toBe(401)
  })

  it('未配置 APPROVE_ADMIN_USER_IDS 时回退为 DooTask 系统管理员', async () => {
    vi.stubEnv('APPROVE_ADMIN_USER_IDS', '')
    const adminRes = await requireUser(
      new Request(URL, { headers: { authorization: 'Bearer u:101:admin' } }),
    )
    expect(adminRes).not.toBeInstanceOf(Response)
    if (!(adminRes instanceof Response)) expect(adminRes.isAdmin).toBe(true)

    const memberRes = await requireUser(
      new Request(URL, { headers: { authorization: 'Bearer u:102' } }),
    )
    expect(memberRes).not.toBeInstanceOf(Response)
    if (!(memberRes instanceof Response)) expect(memberRes.isAdmin).toBe(false)
  })

  it('配置了 APPROVE_ADMIN_USER_IDS 后仅名单内为管理员', async () => {
    vi.stubEnv('APPROVE_ADMIN_USER_IDS', '205')
    const listedRes = await requireUser(
      new Request(URL, { headers: { authorization: 'Bearer u:205' } }),
    )
    expect(listedRes).not.toBeInstanceOf(Response)
    if (!(listedRes instanceof Response)) expect(listedRes.isAdmin).toBe(true)

    const sysAdminNotListed = await requireUser(
      new Request(URL, { headers: { authorization: 'Bearer u:201:admin' } }),
    )
    expect(sysAdminNotListed).not.toBeInstanceOf(Response)
    if (!(sysAdminNotListed instanceof Response)) {
      expect(sysAdminNotListed.isAdmin).toBe(false)
    }
  })
})
