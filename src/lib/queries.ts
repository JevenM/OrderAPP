import { useQuery } from '@tanstack/react-query'
import { shiftDay, todayStr } from './date'
import { listLoginLocations, loadWarmthInput } from './db'
import { computeWarmth } from './warmth'

/** 统一 queryKey：失效时按前缀精确刷新，避免手写一堆本地 cache */
export const queryKeys = {
  loginLocations: (pair: readonly [string, string] | null, ownerId: string | null, date: string | null) =>
    ['login-locations', pair?.[0], pair?.[1], ownerId, date] as const,
  warmth: (memberId: string | null, friendId: string | null, day: string) =>
    ['warmth', memberId, friendId, day] as const,
}

/** 轨迹点查询：情侣对 / owner / 本地日期任一缺失就不发请求 */
export function useLoginLocations(
  pair: readonly [string, string] | null,
  ownerId: string | null,
  localDate: string | null
) {
  return useQuery({
    queryKey: queryKeys.loginLocations(pair, ownerId, localDate),
    queryFn: () => listLoginLocations(pair!, ownerId!, localDate),
    enabled: Boolean(pair && ownerId),
    staleTime: 30_000,
  })
}

/** 关系温度计：取 14 天输入后在客户端算分，按当天缓存 */
export function useWarmth(memberId: string | null, friendId: string | null) {
  const today = todayStr()
  return useQuery({
    queryKey: queryKeys.warmth(memberId, friendId, today),
    queryFn: async () => {
      const input = await loadWarmthInput(memberId!, friendId!, shiftDay(today, -13))
      return computeWarmth(input, today, [memberId!, friendId!] as const)
    },
    enabled: Boolean(memberId && friendId),
    staleTime: 5 * 60_000,
  })
}
