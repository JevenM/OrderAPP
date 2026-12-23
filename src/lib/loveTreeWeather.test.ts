import { describe, expect, it } from 'vitest'
import { isDaytime, weatherForWarmth } from './loveTreeWeather'

const at = (hour: number) => {
  const d = new Date(2026, 11, 23, hour, 0, 0)
  return d
}

describe('isDaytime', () => {
  it('6:00~17:59 为白天，其余为夜晚', () => {
    expect(isDaytime(at(5))).toBe(false)
    expect(isDaytime(at(6))).toBe(true)
    expect(isDaytime(at(12))).toBe(true)
    expect(isDaytime(at(17))).toBe(true)
    expect(isDaytime(at(18))).toBe(false)
    expect(isDaytime(at(23))).toBe(false)
  })
})

describe('weatherForWarmth', () => {
  it('温度高时白天晴天、夜晚星空', () => {
    expect(weatherForWarmth(90, at(12))).toBe('sunny')
    expect(weatherForWarmth(60, at(9))).toBe('sunny')
    expect(weatherForWarmth(90, at(21))).toBe('night')
    expect(weatherForWarmth(60, at(2))).toBe('night')
  })

  it('温度越低越偏向阴雨雪 / 风暴，且不分昼夜', () => {
    expect(weatherForWarmth(55, at(12))).toBe('rain')
    expect(weatherForWarmth(40, at(22))).toBe('rain')
    expect(weatherForWarmth(30, at(12))).toBe('snow')
    expect(weatherForWarmth(20, at(22))).toBe('snow')
    expect(weatherForWarmth(10, at(12))).toBe('storm')
    expect(weatherForWarmth(0, at(22))).toBe('storm')
  })

  it('温度未知时给晴好默认，不误判冷淡', () => {
    expect(weatherForWarmth(null, at(12))).toBe('sunny')
    expect(weatherForWarmth(undefined, at(21))).toBe('night')
    expect(weatherForWarmth(Number.NaN, at(12))).toBe('sunny')
  })
})
