import { describe, expect, it } from 'vitest'
import { MAX_UPLOAD_BYTES, validateImageFile } from './image'

const file = (type: string, size: number) => {
  const f = new File([new Uint8Array(4)], 'a.png', { type })
  Object.defineProperty(f, 'size', { value: size })
  return f
}

describe('图片上传校验', () => {
  it('接受常见的三种格式', () => {
    expect(validateImageFile(file('image/jpeg', 100))).toBeNull()
    expect(validateImageFile(file('image/png', 100))).toBeNull()
    expect(validateImageFile(file('image/webp', 100))).toBeNull()
  })

  it('拒绝空文件、超大文件与不支持的格式', () => {
    expect(validateImageFile(file('image/png', 0))).toMatch(/空的/)
    expect(validateImageFile(file('image/png', MAX_UPLOAD_BYTES + 1))).toMatch(/15MB/)
    expect(validateImageFile(file('image/heic', 100))).toMatch(/JPG/)
    expect(validateImageFile(file('application/pdf', 100))).toMatch(/JPG/)
  })
})
