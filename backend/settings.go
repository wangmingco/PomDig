package backend

import (
	"encoding/json"
	"encoding/xml"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const (
	defaultMaxDepth = 8
	minMaxDepth     = 1
	maxMaxDepth     = maxPomDepth
)

// Settings 是前端设置面板可编辑的应用配置。
// MavenRepository 留空时自动回退到环境变量 / ~/.m2/settings.xml / ~/.m2/repository。
type Settings struct {
	MavenRepository string `json:"maven_repository"`
	Recursive       bool   `json:"recursive"`
	MaxDepth        int    `json:"max_depth"`
}

// SettingsState 在 Settings 之外补充解析后的实际路径与状态，供设置面板展示。
type SettingsState struct {
	MavenRepository    string `json:"maven_repository"`
	Recursive          bool   `json:"recursive"`
	MaxDepth           int    `json:"max_depth"`
	ResolvedRepository string `json:"resolved_repository"`
	RepositoryExists   bool   `json:"repository_exists"`
	SettingsFile       string `json:"settings_file"`
}

func defaultSettings() Settings {
	return Settings{
		MavenRepository: "",
		Recursive:       true,
		MaxDepth:        defaultMaxDepth,
	}
}

func normalizeSettings(settings Settings) Settings {
	settings.MavenRepository = normalizeRepositoryPath(settings.MavenRepository)
	if settings.MaxDepth < minMaxDepth || settings.MaxDepth > maxMaxDepth {
		settings.MaxDepth = defaultMaxDepth
	}
	return settings
}

func normalizeRepositoryPath(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	value = os.ExpandEnv(value)
	if value == "~" || strings.HasPrefix(value, "~/") || strings.HasPrefix(value, `~\`) {
		if home, err := os.UserHomeDir(); err == nil {
			if value == "~" {
				value = home
			} else {
				value = filepath.Join(home, value[2:])
			}
		}
	}
	value = filepath.Clean(value)
	if !filepath.IsAbs(value) {
		if absolute, err := filepath.Abs(value); err == nil {
			value = absolute
		}
	}
	return value
}

// settingsFilePath 返回跨平台用户配置路径，Windows 为 %AppData%\PomDig\settings.json。
func settingsFilePath() string {
	dir, err := os.UserConfigDir()
	if err != nil || strings.TrimSpace(dir) == "" {
		return ""
	}
	return filepath.Join(dir, "PomDig", "settings.json")
}

func loadSettings() Settings {
	settings := defaultSettings()
	path := settingsFilePath()
	if path == "" {
		return normalizeSettings(settings)
	}

	data, err := os.ReadFile(path)
	if err == nil {
		// 只覆盖文件中存在的字段，缺失字段保留默认值。
		_ = json.Unmarshal(data, &settings)
	}
	return normalizeSettings(settings)
}

func saveSettings(settings Settings) error {
	path := settingsFilePath()
	if path == "" {
		return fmt.Errorf("无法定位用户配置目录")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("创建配置目录失败：%w", err)
	}

	data, err := json.MarshalIndent(settings, "", "  ")
	if err != nil {
		return fmt.Errorf("序列化设置失败：%w", err)
	}
	data = append(data, '\n')
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return fmt.Errorf("写入设置失败：%w", err)
	}
	return nil
}

func settingsState(settings Settings) SettingsState {
	resolved := resolvedRepository(settings)
	exists := false
	if resolved != "" {
		if info, err := os.Stat(resolved); err == nil && info.IsDir() {
			exists = true
		}
	}
	return SettingsState{
		MavenRepository:    settings.MavenRepository,
		Recursive:          settings.Recursive,
		MaxDepth:           settings.MaxDepth,
		ResolvedRepository: resolved,
		RepositoryExists:   exists,
		SettingsFile:       settingsFilePath(),
	}
}

// resolvedRepository 返回实际使用的仓库目录：设置优先，其次环境变量 / Maven settings.xml / 默认目录。
func resolvedRepository(settings Settings) string {
	if value := normalizeRepositoryPath(settings.MavenRepository); value != "" {
		return value
	}
	return mavenLocalRepository()
}

// mavenLocalRepository 按 Maven 的常见优先级探测本地仓库：
// POMDIG_MAVEN_REPO / M2_REPO -> ~/.m2/settings.xml -> ~/.m2/repository。
func mavenLocalRepository() string {
	for _, env := range []string{"POMDIG_MAVEN_REPO", "M2_REPO"} {
		if value := normalizeRepositoryPath(os.Getenv(env)); value != "" {
			return value
		}
	}

	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}

	if value := settingsXMLRepository(filepath.Join(home, ".m2", "settings.xml"), home); value != "" {
		return value
	}
	return filepath.Join(home, ".m2", "repository")
}

func settingsXMLRepository(path, home string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}

	var settings struct {
		LocalRepository string `xml:"localRepository"`
	}
	if err := xml.Unmarshal(data, &settings); err != nil {
		return ""
	}

	value := strings.TrimSpace(settings.LocalRepository)
	if value == "" {
		return ""
	}
	value = resolveValue(value, map[string]string{"user.home": home})
	return normalizeRepositoryPath(value)
}
