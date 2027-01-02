// @ts-check
// Deep-module enforcement for src/features（adapted from setup-ts-deep-modules skill）。
//
// 每个 src/features/<domain>/ 是一个 DEEP MODULE：对外的公共入口是该目录的**根文件**
// （约定 index.ts 为公共 barrel；LoveModule.tsx 等根文件同样是入口）。
// 子目录内部实现私有（当前 features 尚无子目录，规则按深度自动生效，新增子目录无需改配置）。
//
// 本文件只约束 src/features/**：页面与旧代码的既有依赖关系不在本门禁范围内。

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "features-entrypoint-boundary-from-app",
      comment:
        "features 之外的代码（页面 / 组件 / lib）可以 import 特性切片的根文件入口（含 index.ts），但不得直达其子目录内部。",
      severity: "error",
      from: { pathNot: "^src/features/" },
      to: { path: "^src/features/[^/]+/[^/]+/" },
    },
    {
      name: "features-entrypoint-boundary-across-features",
      comment:
        "切片内部自由互引，但跨切片只能走对方根文件入口，不得直达其它切片的子目录内部。",
      severity: "error",
      from: { path: "^src/features/([^/]+)/" },
      to: {
        path: "^src/features/([^/]+)/[^/]+/",
        pathNot: "^src/features/$1/[^/]+/", // 同一切片 → 内部自由
      },
    },
    {
      name: "features-no-circular",
      comment: "特性切片之间不允许出现依赖环。",
      severity: "error",
      from: { path: "^src/features/" },
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      extensions: [".ts", ".tsx", ".js", ".jsx", ".json"],
    },
  },
};
