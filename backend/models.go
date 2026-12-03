package backend

// DependencyNode 是前后端共享的依赖节点契约。
// JSON tag 使用 snake_case，前端与 Wails 生成的 models.ts 直接对齐。
type DependencyNode struct {
	ID         string `json:"id"`             // 唯一标识
	ParentID   string `json:"parent_id"`      // 父节点 ID；根节点为空
	GroupID    string `json:"group_id"`       // Maven groupId
	ArtifactID string `json:"artifact_id"`    // Maven artifactId
	Version    string `json:"version"`        // Maven version
	Scope      string `json:"scope"`          // compile / runtime / provided / test / system / project
	Type       string `json:"type,omitempty"` // 默认 jar；pom / jar 等
	Optional   bool   `json:"optional"`       // <optional>true</optional>
	IsConflict bool   `json:"is_conflict"`    // 同一 G:A 存在多个版本
}

// ProjectInfo 描述被解析或示例项目的 Maven 坐标。
type ProjectInfo struct {
	GroupID    string `json:"group_id"`
	ArtifactID string `json:"artifact_id"`
	Version    string `json:"version"`
	Name       string `json:"name"`
	Packaging  string `json:"packaging"`
}

// DependencyGraph 是导入 pom.xml 后返回给前端的完整图数据。
type DependencyGraph struct {
	Project    ProjectInfo      `json:"project"`
	Nodes      []DependencyNode `json:"nodes"`
	Source     string           `json:"source"`      // 示例名称或 pom.xml 绝对路径
	SourceType string           `json:"source_type"` // demo / pom
	Warnings   []string         `json:"warnings"`
}
