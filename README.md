# PomDig

> Maven 依赖透视工具。导入 `pom.xml`，用 React Flow + dagre 把依赖关系画成可交互的树状图。

PomDig 是一个基于 **Wails v2 + Go + React** 的 Windows 优先桌面应用。它既能解析真实的
`pom.xml`，也能按本地 Maven 仓库递归展开传递依赖；另内置一份 4 层 14 节点的示例依赖树，
第一次启动就能体验完整的缩放、拖拽、Hover 追踪与版本冲突高亮。

![PomDig 依赖图界面](doc/screenshot.jpg)

## 功能

- **真实 POM 解析**：读取 groupId / artifactId / version / scope / optional，支持
  `${...}` 属性插值、父 POM（relativePath / 本地 Maven 仓库）继承、dependencyManagement
  与 BOM import。
- **递归传递依赖**：可设置 Maven 本地仓库目录，从仓库中已缓存的依赖 POM 继续展开
  compile / runtime 依赖；支持 scope 传播、optional、exclusions、最大深度与节点上限。
- **本地仓库设置**：右侧顶栏齿轮打开设置，支持浏览目录、留空自动探测，配置持久化到
  用户配置目录；保存后自动重新分析当前 pom.xml。
- **依赖搜索**：顶栏搜索框（`Ctrl+F`）按 GAV / groupId / artifactId / version / scope
  实时过滤，自动保留命中节点到根节点的依赖路径；命中节点铜色描边，`Esc` 清空。
- **自动布局**：dagre 从左到右（LR）树状布局，节点自动居中、连线使用 smoothstep 圆角。
- **冲突检测与显示开关**：同一 `groupId:artifactId` 出现多个版本时，相关节点红色描边 +
  警告图标，左侧「CONFLICT RADAR」可点击定位。顶栏「冲突 · 全部 / 冲突 · 合并」开关可
  在「展开全部冲突版本」与「同坐标合并为一个节点」之间切换，选择会被记住。
- **交互**：React Flow Controls 缩放/平移、点阵背景、MiniMap、节点拖拽、重新布局。
- **Hover 追踪**：悬停节点时高亮该节点与直接相连的上下游边，其余节点/边淡化。
- **浏览器预览兜底**：直接 `npm run dev` 时没有 Wails 绑定，会自动加载本地示例数据，
  方便只调前端样式。

## 技术栈

| 层 | 技术 |
|----|------|
| 桌面 | Wails v2.15 |
| 后端 | Go（`backend` 单一业务包） |
| 前端 | React 19 + Vite 7（JavaScript / JSX） |
| 图 | `@xyflow/react` v12 + `dagre` 0.8 |
| 图标 | SVG 单源 + `sharp` 批量导出 PNG/ICO |

> 模板默认前端为原生 JS；本项目按需求显式声明使用 React，详见
> [`doc/IMPLEMENTATION.md`](doc/IMPLEMENTATION.md)。

## 快速开始

环境要求：Go 1.23+、Node.js 20+、Wails CLI v2、WebView2（Windows 10/11 自带）。

```powershell
# 1. 安装前端依赖
cd frontend
npm install
cd ..

# 2. 生成 Wails 绑定（改了 App 导出方法后要重跑）
wails generate module

# 3. 开发模式（热更新）
wails dev

# 4. 生产构建
build.bat
# 或手动：
# cd frontend; npm run icons; npm run build; cd ..; wails build
```

产物：`build/bin/PomDig.exe`。

## 使用

1. 启动后默认加载内置示例：`com.example:shop-app:1.0.0`。
2. 点右上角齿轮 **依赖分析设置**，确认 Maven 本地仓库目录；可留空自动探测，
   并决定是否开启「递归解析传递依赖」。
3. 点右上角 **打开 pom.xml**（或 `Ctrl+O`），选择本地 Maven 项目。
4. 在顶栏搜索框（`Ctrl+F`）输入 GAV、artifactId、groupId 或 scope，画布只保留命中
   节点及其到根节点的路径；点 × 或按 `Esc` 恢复完整依赖图。
5. 滚轮缩放、拖拽平移，节点可拖动；`重新布局` 恢复 dagre 树状排列。
6. 悬停节点查看上下游路径；左侧冲突雷达点击可平滑定位到冲突节点。
7. 顶栏「冲突 · 全部」按钮可切到「冲突 · 合并」，把同一 G:A 的多个版本合并为一个节点；
   再次点击即可展开全部版本。合并节点显示 `合并 ×N`，单击可查看被合并的全部版本。
8. 解析提示（父 POM 缺失、依赖 POM 缺失、版本未声明等）显示在左侧 `PARSER NOTES`。

## 目录

```
main.go                  Wails 入口 + 前端资源 embed
backend/                 全部 Go 业务代码
  app.go                 App 导出方法 / 原生文件、目录选择
  models.go              DependencyNode / DependencyGraph
  demo.go                内置 14 节点示例树
  pom.go                 POM 解析、属性插值、父 POM / BOM
  resolver.go            传递依赖 BFS、scope / optional / exclusions
  settings.go            本地仓库探测与设置持久化
  testing.go             供 test/ 使用的导出入口
test/                    外部测试包（解析 + 递归分析）
frontend/src/
  App.jsx                页面骨架 / 数据获取 / 侧栏 / 设置接线
  components/            React Flow 画布 + 自定义节点 + 设置对话框
  utils/layoutUtils.js   dagre 布局 + 统计
  data/demoFallback.js   浏览器预览兜底
doc/IMPLEMENTATION.md    技术实施文档与状态
```

## 测试与检查

```powershell
go build ./...
go test ./...
go vet ./...
cd frontend; npm run build
```

## 已知边界

- 递归分析只读取本地仓库中**已经存在**的 POM，不执行 Maven、不联网下载；缺失 POM
  会在左侧 `PARSER NOTES` 提示。
- 设置中的最大深度默认 8（1..12），单次分析最多 500 个依赖节点；BFS 近似 Maven
  最近优先去重。
- 不处理 Maven profiles、systemPath、版本范围选择；BOM import 为尽力解析。
- 父 POM 的 `<dependencies>` 不继承，只继承 properties 与 dependencyManagement。
- 本地仓库默认 `%USERPROFILE%\.m2\repository`；设置面板可覆盖，也支持
  `POMDIG_MAVEN_REPO` / `M2_REPO` 与 `~/.m2/settings.xml`。

## 常见问题

**前端调用后端报 `window.go is undefined`？**
先运行 `wails generate module`，再 `wails dev`。直接用浏览器打开 Vite 页面时本来就没有
Wails 绑定，PomDig 会自动回退到示例数据。

**画布空白？**
确认 `main.jsx` 引入了 `@xyflow/react/dist/style.css`，且 `#root` / `.graph-wrap` 有明确宽高。
本项目 `#root` 为 `100vw x 100vh`，画布父容器为 `100% x 100%`。

**重新生成绑定后前端报字段不存在？**
后端结构体 JSON tag 使用 `snake_case`；前端 `layoutUtils.js` 同时兼容 snake_case / camelCase。
改字段后同步更新 `doc/IMPLEMENTATION.md` 的数据契约。

## 许可证

MIT
