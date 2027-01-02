import type { Meal, MealSlot } from './types'

/** 每日三餐打卡的必需餐次（统一口径：解锁情话、爱心树浇水、引导打卡共用） */
export const REQUIRED_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner']

/** 某人的三餐打卡完成数（0~3） */
export const mealDone = (list: Meal[]): number =>
  REQUIRED_SLOTS.filter((slot) => list.some((m) => m.slot === slot)).length
