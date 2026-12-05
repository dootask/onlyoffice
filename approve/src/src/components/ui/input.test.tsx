import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Input } from './input'

function classListOf(html: string): Array<string> {
  const match = /class="([^"]*)"/.exec(html)
  return match ? match[1].split(/\s+/).filter(Boolean) : []
}

describe('Input 内边距合并', () => {
  it('默认保留桌面与触屏水平内边距', () => {
    const classes = classListOf(renderToStaticMarkup(<Input />))
    expect(classes).toContain('px-2.5')
    expect(classes).toContain('pointer-coarse:pl-3')
    expect(classes).toContain('pointer-coarse:pr-3')
  })

  it('调用方传入 pl-8 时不追加 pointer-coarse:pl-3，避免触屏覆盖左侧留白', () => {
    const classes = classListOf(
      renderToStaticMarkup(<Input className="pl-8" />),
    )
    expect(classes).toContain('pl-8')
    expect(classes).not.toContain('pointer-coarse:pl-3')
    expect(classes).not.toContain('pointer-coarse:px-3')
    expect(classes).toContain('pointer-coarse:pr-3')
  })

  it('调用方传入 pr-8 时不追加 pointer-coarse:pr-3，保留左侧触屏内边距', () => {
    const classes = classListOf(
      renderToStaticMarkup(<Input className="pr-8" />),
    )
    expect(classes).toContain('pr-8')
    expect(classes).toContain('pointer-coarse:pl-3')
    expect(classes).not.toContain('pointer-coarse:pr-3')
  })

  it('调用方传入 px-4 时两边均不追加 pointer-coarse 内边距', () => {
    const classes = classListOf(
      renderToStaticMarkup(<Input className="px-4" />),
    )
    expect(classes).toContain('px-4')
    expect(classes).not.toContain('pointer-coarse:pl-3')
    expect(classes).not.toContain('pointer-coarse:pr-3')
  })
})
