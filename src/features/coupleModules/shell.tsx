import type { CoupleModuleContext, CoupleModuleShell } from './context'

/**
 * A 组游戏块的同构外壳：section + 锚点 id + module-focus 高亮 + 标题卡。
 * B 组面板块历史上没有锚点（深链高亮对它们无效），用 bare/anchoredBare 表达差异，
 * 本批不顺手统一，避免改变现有行为。
 */
export function ModuleShell({
  ctx,
  shell,
  children,
  bare = false,
  anchoredBare = false,
}: {
  ctx: CoupleModuleContext
  shell?: CoupleModuleShell
  children: React.ReactNode
  bare?: boolean
  anchoredBare?: boolean
}) {
  const focus = ctx.moduleFocus ? ' module-focus' : ''
  if (bare) return <>{children}</>
  if (anchoredBare) {
    return (
      <div id="couple-active-module" className={`space-y-4${focus}`}>
        {children}
      </div>
    )
  }
  return (
    <section id="couple-active-module" className={`card space-y-4${focus}`}>
      {shell && (
        <div>
          <h3 className="font-semibold">
            {shell.emoji} {shell.title}
          </h3>
          <p className="mt-1 text-xs text-slate-400">{shell.desc}</p>
        </div>
      )}
      {children}
    </section>
  )
}
