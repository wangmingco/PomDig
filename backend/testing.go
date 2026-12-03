package backend

// 模板约定：backend 包内不能放 _test.go。
// 需要给 test/ 外部测试包使用的内部能力，统一从这里导出。

// ParsePomFileForTest 暴露真实 POM 解析入口，供 test/pom_parser_test.go 使用。
// 默认关闭传递依赖，保证旧测试只验证直接依赖。
func ParsePomFileForTest(path string) (*DependencyGraph, error) {
	return parsePomGraph(path, AnalysisOptions{})
}

// ParsePomFileWithOptionsForTest 供 test/ 验证自定义本地仓库与递归解析。
func ParsePomFileWithOptionsForTest(path string, options AnalysisOptions) (*DependencyGraph, error) {
	return parsePomGraph(path, options)
}

// MavenLocalRepositoryForTest 暴露本地仓库自动探测，便于测试环境变量优先级。
func MavenLocalRepositoryForTest() string {
	return mavenLocalRepository()
}

// NormalizeRepositoryPathForTest 暴露路径规范化，便于测试 ~ / 环境变量展开。
func NormalizeRepositoryPathForTest(value string) string {
	return normalizeRepositoryPath(value)
}

// NormalizeSettingsForTest 暴露设置默认值修正。
func NormalizeSettingsForTest(settings Settings) Settings {
	return normalizeSettings(settings)
}

// SettingsXMLRepositoryForTest 暴露 Maven settings.xml 的 localRepository 读取。
func SettingsXMLRepositoryForTest(path, home string) string {
	return settingsXMLRepository(path, home)
}
