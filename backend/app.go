package backend

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// App 是 Wails 绑定到前端的应用对象。
// 生命周期回调与业务导出方法都挂在这个类型上。
type App struct {
	ctx context.Context

	mu       sync.RWMutex
	settings Settings
}

// NewApp 构造应用实例；main.go 中注入 Wails 的 Bind 列表。
func NewApp() *App {
	return &App{settings: loadSettings()}
}

func (a *App) currentSettings() Settings {
	a.mu.RLock()
	defer a.mu.RUnlock()
	return a.settings
}

// GetSettings 返回当前设置与解析后的 Maven 本地仓库状态。
func (a *App) GetSettings() SettingsState {
	return settingsState(a.currentSettings())
}

// SaveSettings 持久化设置并返回最新状态。
// 修改本地仓库或递归开关后，前端会重新解析当前 pom.xml。
func (a *App) SaveSettings(settings Settings) (SettingsState, error) {
	normalized := normalizeSettings(settings)
	if err := saveSettings(normalized); err != nil {
		return settingsState(a.currentSettings()), err
	}

	a.mu.Lock()
	a.settings = normalized
	a.mu.Unlock()
	return settingsState(normalized), nil
}

// SelectMavenRepository 打开目录选择框，返回用户选中的本地仓库目录。
// 取消选择时返回空字符串。
func (a *App) SelectMavenRepository() (string, error) {
	if a.ctx == nil {
		return "", fmt.Errorf("应用尚未完成初始化，请通过 Wails 启动")
	}

	defaultDir := resolvedRepository(a.currentSettings())
	if info, err := os.Stat(defaultDir); err != nil || !info.IsDir() {
		defaultDir = ""
	}
	path, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title:            "选择 Maven 本地仓库目录",
		DefaultDirectory: defaultDir,
	})
	if err != nil {
		return "", fmt.Errorf("打开目录选择框失败：%w", err)
	}
	return strings.TrimSpace(path), nil
}

// Startup 由 Wails 在窗口创建后调用，保存 context 供原生对话框等能力使用。
func (a *App) Startup(ctx context.Context) {
	a.ctx = ctx
}

// Shutdown 由 Wails 在退出前调用。当前没有需要释放的后台资源。
func (a *App) Shutdown(_ context.Context) {
}

// GetDependencyTree 返回内置示例依赖树（14 节点 / 4 层）。
// 这是前端首次挂载时调用的 mock 数据入口，保证不选文件也能看到完整交互。
func (a *App) GetDependencyTree() ([]DependencyNode, error) {
	return demoDependencyTree(), nil
}

// OpenPomFile 打开原生文件选择框并解析 pom.xml。
// 用户取消选择时返回 (nil, nil)，前端据此保持当前画布不变。
func (a *App) OpenPomFile() (*DependencyGraph, error) {
	if a.ctx == nil {
		return nil, fmt.Errorf("应用尚未完成初始化，请通过 Wails 启动")
	}

	path, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title:            "选择 Maven pom.xml",
		DefaultDirectory: defaultPomDirectory(),
		Filters: []runtime.FileFilter{
			{DisplayName: "Maven POM (*.xml)", Pattern: "*.xml;pom.xml"},
		},
	})
	if err != nil {
		return nil, fmt.Errorf("打开文件选择框失败：%w", err)
	}
	if strings.TrimSpace(path) == "" {
		return nil, nil
	}

	return a.GetDependencyTreeFromPom(path)
}

// GetDependencyTreeFromPom 解析指定路径的 pom.xml。
// 单独暴露该方法是便于未来接入拖拽、最近文件与自动化测试。
func (a *App) GetDependencyTreeFromPom(path string) (*DependencyGraph, error) {
	path = strings.TrimSpace(path)
	if path == "" {
		return nil, fmt.Errorf("pom.xml 路径不能为空")
	}

	settings := a.currentSettings()
	return parsePomGraph(path, AnalysisOptions{
		MavenRepository: resolvedRepository(settings),
		Recursive:       settings.Recursive,
		MaxDepth:        settings.MaxDepth,
	})
}

// defaultPomDirectory 优先定位当前工作目录中的 pom.xml，否则回到用户主目录。
func defaultPomDirectory() string {
	if cwd, err := os.Getwd(); err == nil && fileExists(filepath.Join(cwd, "pom.xml")) {
		return cwd
	}
	if home, err := os.UserHomeDir(); err == nil {
		return home
	}
	return ""
}
