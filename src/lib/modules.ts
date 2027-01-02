import { touchModule } from './recentModules'

/** 可被管理员开关控制的功能模块 */
export type ModuleKey =
  | 'love'
  | 'wish'
  | 'chat'
  | 'quiz'
  | 'truth'
  | 'board'
  | 'mines'
  | 'wufu'
  | 'gomoku'
  | 'watermelon'
  | 'dice'
  | 'countdown'
  | 'wedding'
  | 'topics'
  | 'capsule'
  | 'timeline'
  | 'review'
  | 'mealReport'
  | 'goals'
  | 'dishRank'
  | 'locationTrack'
  | 'scratch'
  | 'star2048'
  | 'animalmatch'
  | 'bigwatermelon'
  | 'lightsout'
  | 'echocavern'
  | 'tankbattle'
  | 'snake'
  | 'doodle'
  | 'puzzle'
  | 'points'
  | 'diningOrder'
  | 'diningMeals'
  | 'diningFeed'
  | 'diningOrders'
  | 'changelog'
  | 'about'

export interface ModuleDef {
  key: ModuleKey
  icon: string
  title: string
  /** 管理页里的说明文案 */
  desc: string
  /** 分组：情侣日常 / 互动游戏 / 干饭子模块 / 应用入口 */
  group: 'couple' | 'game' | 'dining' | 'app'
  /**
   * 新上线标记：模块是哪个版本新增的就填哪个版本号（如 '1.10.31'）。
   * 入口卡片右上角会显示 NEW 角标，用户打开过该模块后（本设备）不再显示。
   * 以后每新增一个功能模块，都要在这里补上 newIn —— 这是唯一的登记处
   */
  newIn?: string
}

/**
 * 模块清单（唯一真相来源）：
 * - CouplePage 的互动入口网格按此顺序渲染，并按管理员开关过滤
 * - AdminModuleFlags 管理页按 group 分组展示
 * - App.tsx 的「更新日志 / 关于我们」入口同样受此开关控制
 * - DiningPage 的「点菜 / 三餐 / 饭圈 / 订单」四个子标签同样受此开关控制
 */
export const MODULE_DEFS: ModuleDef[] = [
  { key: 'love', icon: '💌', title: '情话与爱心树', desc: '两人三餐打卡齐后同步解锁今日情话与爱心树', group: 'couple' },
  { key: 'wish', icon: '🎁', title: '秘密心愿', desc: '互写心愿、拆心愿', group: 'couple' },
  { key: 'chat', icon: '💬', title: '甜蜜留言', desc: '两人专属留言板', group: 'couple' },
  { key: 'quiz', icon: '💞', title: '同步抉择', desc: '同一道题各自作答、看默契', group: 'couple' },
  { key: 'truth', icon: '🎲', title: '真心话大冒险', desc: '随机抽题作答', group: 'game' },
  { key: 'board', icon: '🎯', title: '情侣飞行棋', desc: '联网轮流掷骰对战', group: 'game' },
  { key: 'mines', icon: '💣', title: '情侣扫雷', desc: '轮流拆雷、踩雷做任务', group: 'game' },
  { key: 'wufu', icon: '♟️', title: '摆方五福棋', desc: '摆子提子走子', group: 'game' },
  { key: 'gomoku', icon: '⚫', title: '情侣五子棋', desc: '联网轮流落子', group: 'game' },
  { key: 'watermelon', icon: '🍉', title: '情侣西瓜分', desc: '给 TA 加减分', group: 'game' },
  { key: 'dice', icon: '🎲', title: '骰子比大小', desc: '3 个骰子押大小', group: 'game' },
  { key: 'countdown', icon: '⏳', title: '重要日倒计时', desc: '自定义多个重要日期，倒数还有多少天', group: 'couple' },
  { key: 'wedding', icon: '💍', title: '备婚流程', desc: '从确定心意到结完婚的 16 个节点，记录你们走到哪一步', group: 'couple' },
  { key: 'topics', icon: '🗂️', title: '备婚沟通台账', desc: '彩礼、定居、酒席……把要谈的事和双方口径记下来', group: 'couple', newIn: '2.0.7' },
  { key: 'capsule', icon: '💌', title: '时光胶囊', desc: '写给未来的信，到约定那天自动开封', group: 'couple', newIn: '2.0.7' },
  { key: 'timeline', icon: '🖼️', title: '共同相册', desc: '把有照片的动态串起来', group: 'couple', newIn: '2.0.7' },
  { key: 'review', icon: '📊', title: '年度回顾', desc: '一年的打卡、留言、答题与备婚进度，生成年度账单', group: 'couple', newIn: '2.0.7' },
  { key: 'mealReport', icon: '🍚', title: '三餐总结报告', desc: '月报 / 半年报 / 年报，分析吃饭偏好与习惯并给建议，到期自动推送', group: 'couple', newIn: '2.0.8' },
  { key: 'goals', icon: '🌱', title: '共建目标', desc: '存钱、旅行、习惯，一起把日子过成想要的样子', group: 'couple', newIn: '2.2.0' },
  { key: 'dishRank', icon: '🔥', title: '我们的常点榜', desc: '近半年最常点的菜，按餐次推荐今晚吃什么', group: 'couple', newIn: '2.2.0' },
  { key: 'locationTrack', icon: '🗺️', title: '位置轨迹', desc: '按日期查看对方今天的或历史的登录位置轨迹', group: 'couple', newIn: '2.3.4' },
  { key: 'scratch', icon: '🎫', title: '情侣刮刮乐', desc: '手指刮开卡片赢奖励', group: 'game' },
  { key: 'star2048', icon: '✨', title: '星尘 2048', desc: '星空配色 2048，滑动合并方块，', group: 'game' },
  { key: 'animalmatch', icon: '🐾', title: '动物世界消消乐', desc: '羊了个羊式多层遮挡三消', group: 'game' },
  { key: 'bigwatermelon', icon: '🍈', title: '合成大西瓜', desc: '点击放水果，同款相融合体', group: 'game' },
  { key: 'lightsout', icon: '💡', title: '关灯挑战', desc: '5×5 点灯翻转解谜，全部熄灭即胜利', group: 'game' },
  { key: 'echocavern', icon: '🕳️', title: '回声洞窟', desc: '全黑洞穴声波探路，捡光点、躲游走的影', group: 'game' },
  { key: 'tankbattle', icon: '💥', title: '坦克大战', desc: '种子随机地图，情侣同图竞速对战，也可离线人机', group: 'game', newIn: '1.10.30' },
  { key: 'snake', icon: '🐍', title: '贪食蛇大作战', desc: '12 条 AI 蛇混战，冲刺反杀吞身，横屏全屏开玩', group: 'game', newIn: '1.10.31' },
  { key: 'doodle', icon: '🎨', title: '接力画画', desc: '两人轮流各画 3 笔，共同完成一幅画，不用同时在线', group: 'game', newIn: '2.5.0' },
  { key: 'puzzle', icon: '🧩', title: '拼图接力', desc: '轮流点亮一块碎片，12 块拼成一张完整照片', group: 'game', newIn: '2.5.0' },
  { key: 'points', icon: '🏪', title: '爱的积分小卖部', desc: '三餐、订单、留言自动攒分，兑换对方做一件事', group: 'couple', newIn: '2.5.0' },
  { key: 'diningOrder', icon: '🧾', title: '干饭 · 点菜', desc: '干饭页「点菜」子标签', group: 'dining' },
  { key: 'diningMeals', icon: '🍚', title: '干饭 · 三餐', desc: '干饭页「三餐」打卡子标签', group: 'dining' },
  { key: 'diningFeed', icon: '📸', title: '干饭 · 饭圈', desc: '干饭页「饭圈」动态子标签', group: 'dining' },
  { key: 'diningOrders', icon: '📦', title: '干饭 · 订单', desc: '干饭页「订单」子标签', group: 'dining' },
  { key: 'changelog', icon: '📋', title: '更新日志', desc: '右上角「更多」里的更新日志入口与自动弹窗', group: 'app' },
  { key: 'about', icon: '💕', title: '关于我们', desc: '右上角「更多」里的关于我们页面入口', group: 'app' },
]

export const MODULE_GROUPS: { key: ModuleDef['group']; title: string; hint: string }[] = [
  { key: 'couple', title: '情侣日常', hint: '情话、心愿、留言、备婚与共同回忆' },
  { key: 'game', title: '互动游戏', hint: '飞行棋、扫雷、五子棋等对战小游戏' },
  { key: 'dining', title: '干饭子模块', hint: '点菜、三餐、饭圈、订单四个子标签' },
  { key: 'app', title: '应用入口', hint: '更新日志、关于我们' },
]

/** 情侣互动空间里的模块（CouplePage 用，应用入口与干饭子标签不在其中） */
export const COUPLE_MODULE_KEYS = MODULE_DEFS.filter((m) => m.group !== 'app' && m.group !== 'dining').map((m) => m.key)

/** 全部可开关模块的 key */
export const ALL_MODULE_KEYS = MODULE_DEFS.map((m) => m.key)

/** 某个分组下的模块清单 */
export const modulesOfGroup = (group: ModuleDef['group']): ModuleDef[] => MODULE_DEFS.filter((m) => m.group === group)

/** 干饭页四个子标签对应的开关 key */
export const DINING_MODULE_KEYS = modulesOfGroup('dining').map((m) => m.key)

export const moduleDef = (key: ModuleKey): ModuleDef =>
  MODULE_DEFS.find((m) => m.key === key) ?? MODULE_DEFS[0]

/* ------------------------------ 新模块 NEW 角标 ------------------------------ */

/** 本设备已打开过的模块 key（localStorage）：打开即视为「已知晓新模块」 */
const SEEN_KEY = 'modules-seen-keys'

/** 读取已读标记；脏数据（非数组 / 非字符串 / 损坏 JSON）一律按空列表处理，避免角标卡死 */
function readSeen(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

/** 模块是否该显示 NEW 角标：登记了 newIn 且本设备还没打开过 */
export function isModuleNew(key: string): boolean {
  const def = MODULE_DEFS.find((m) => m.key === key)
  if (!def?.newIn) return false
  return !readSeen().includes(key)
}

/** 打开模块时登记：之后这个设备上不再显示它的 NEW 角标 */
export function markModuleSeen(key: string): void {
  // 最近使用与 NEW 已读是两套独立记录，这里同步登记，覆盖所有进入路径（含通知深链）
  if (COUPLE_MODULE_KEYS.includes(key as ModuleKey)) touchModule(key)
  try {
    const seen = readSeen()
    if (seen.includes(key)) return
    seen.push(key)
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen))
  } catch {
    // localStorage 不可用时角标会一直显示，无伤大雅
  }
}

/** 管理端按成员隔离存储时的回落标记 */
export const GLOBAL_SCOPE = 'global'
