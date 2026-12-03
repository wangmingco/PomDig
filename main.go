package main

import (
	"embed"

	"pomdig/backend"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

// Wails 要求 //go:embed 所在文件位于构建根目录。
// 前端构建产物由 `npm run build` / `wails build` 生成到 frontend/dist。
//
//go:embed all:frontend/dist
var assets embed.FS

func main() {
	app := backend.NewApp()

	err := wails.Run(&options.App{
		Title:       "PomDig · Maven 依赖透视",
		Width:       1280,
		Height:      820,
		MinWidth:    1024,
		MinHeight:   640,
		AssetServer: &assetserver.Options{Assets: assets},
		BackgroundColour: &options.RGBA{
			R: 7,
			G: 13,
			B: 16,
			A: 1,
		},
		// 启动即最大化（不是无边框全屏），保留 Windows 任务栏。
		WindowStartState: options.Maximised,
		OnStartup:        app.Startup,
		OnShutdown:       app.Shutdown,
		// 只有 App 上导出的方法会生成到前端绑定。
		Bind: []interface{}{app},
	})
	if err != nil {
		println("Error:", err.Error())
	}
}
