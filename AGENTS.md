# AGENTS.md

本文件面向接手 PomDig 的 AI / 开发者。开始改代码前先读
[`doc/IMPLEMENTATION.md`](doc/IMPLEMENTATION.md)，它是本项目的技术事实源。

## 项目速览

- Wails v2 桌面应用，Windows 优先，保持跨平台可编译。
- Go 业务代码全部在 `backend` 包；`main.go` 只做 Wails 装配与 `//go:embed`。
- 前端是 **React 19 + Vite 7**（模板的默认「无框架」已被项目需求显式覆盖）。
- 图可视化固定使用 `@xyflow/react` **v12** + `dagre`。
- 注释、错误信息、UI 文案用中文；代码标识符用英文。

## 硬性约定

1. **目录边界**
   - `main.go` 必须在仓库根，`//go:embed all:frontend/dist` 不能移动。
   - 业务逻辑只放 `backend/`；不要在根目录新增 Go 业务文件。
   - 测试只放 `test/`（`package backend_test`）。**禁止在 `backend/` 下创建 `_test.go`**；
     需要暴露内部能力时写到 `backend/testing.go`。
   - `frontend/wailsjs/` 是生成物，**禁止手改**。

2. **Wails 绑定**
   - 只有 `App` 上的导出方法会生成前端绑定。
   - 修改导出方法或结构体后运行 `wails generate module`。
   - 结构体 JSON tag 使用 `snake_case`（如 `parent_id` / `is_conflict`），前端
     `layoutUtils.js` 同时兼容 snake_case 与 camelCase。
   - 前后端数据契约变更必须同步 `doc/IMPLEMENTATION.md` 第 3 节。

3. **前端**
   - React Flow CSS 必须在 `main.jsx` 中先于 `style.css` 引入：
     `import '@xyflow/react/dist/style.css';`
   - 画布父容器必须有明确宽高；当前 `#root` 为 `100vw x 100vh`，`.graph-wrap` 为
     `absolute inset: 0`。
   - 布局逻辑集中在 `src/utils/layoutUtils.js`；节点尺寸常量 `NODE_WIDTH` /
     `NODE_HEIGHT` 必须与 `MavenNode` 的 CSS 宽高一致（280 x 124）。
   - Hover / 搜索只派生展示层 className 或 `visibleNodes`，不能重建基础节点坐标，
     否则拖拽位置会丢失；搜索过滤必须保留命中节点的祖先路径。
   - 顶栏搜索框使用 `Ctrl+F` 聚焦、`Esc` 清空，样式沿用顶栏输入框变量。
   - 新增依赖前先判断是否真的需要；保持运行时无网络字体、无额外 UI 框架。

4. **样式**
   - 设计方向：工业蓝图 / 依赖挖掘现场（深青黑 + 铜色 + 信号色）。
   - 使用 `src/style.css` 顶部的 CSS 变量；新增颜色不要硬编码散落。
   - 中文字体回退、Windows 优先；不引入 Google Fonts。

5. **图标**
   - 唯一设计源是 `frontend/public/favicon.svg`。
   - 修改后运行 `npm run icons`（在 `frontend/`），会同步更新：
     `public/favicon.ico`、各尺寸 favicon、`build/appicon.png`、`build/windows/icon.ico`。
   - 不要手工维护多份图标。

6. **命令**
   ```powershell
   cd frontend; npm install; cd ..
   wails generate module
   wails dev
   build.bat
   go build ./...
   go test ./...
   go vet ./...
   cd frontend; npm run build
   ```

## 当前业务边界

- `GetDependencyTree()` 返回内置示例（14 节点 / 4 层）。
- `OpenPomFile()` / `GetDependencyTreeFromPom(path)` 先解析真实 pom.xml 的直接依赖；
  设置开启“递归解析传递依赖”时，再读取**本地 Maven 仓库中已有的 POM** 展开 compile /
  runtime 传递依赖。不运行 Maven、不联网下载。
- 递归分析已支持 scope 传播、optional、exclusions（含 `*` 通配）、最大深度与节点上限；
  profiles / systemPath / 版本范围选择未实现，父 POM 的 `<dependencies>` 不继承。
- 本地仓库设置持久化在 `os.UserConfigDir()/PomDig/settings.json`；探测优先级：
  设置面板 → `POMDIG_MAVEN_REPO` → `M2_REPO` → `~/.m2/settings.xml` → `~/.m2/repository`。
- 冲突定义：同一 `groupId:artifactId` 在图中出现多个不同 version。

## 修改后的最低验证

1. `gofmt` / `go vet ./...`
2. `go build ./...`
3. `go test ./...`
4. `cd frontend; npm run build`
5. 涉及导出方法：`wails generate module`
6. 涉及 UI：`wails dev` 或生产构建中人工检查画布、Hover、冲突高亮与文件选择。
