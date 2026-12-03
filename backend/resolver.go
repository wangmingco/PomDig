package backend

import (
	"fmt"
	"os"
	"strings"
)

// maxTransitiveNodes 防止异常 POM 或超大型工程把画布撑爆。
const maxTransitiveNodes = 500

type expandItem struct {
	parentID    string
	parentScope string
	groupID     string
	artifactID  string
	version     string
	exclusions  map[string]struct{}
	childDepth  int
}

// graphBuilder 负责从有效 POM 构造依赖节点。
// 关闭 Recursive 时只处理根 POM 的直接依赖；
// 开启后按 BFS 读取本地仓库中的依赖 POM，近似 Maven 的“最近优先”去重。
type graphBuilder struct {
	options AnalysisOptions

	nodes    []DependencyNode
	warnings []string

	warningSeen    map[string]struct{}
	versionSets    map[string]map[string]struct{}
	coordinateSeen map[string]struct{}
	queued         map[string]struct{}
	queue          []expandItem
}

func newGraphBuilder(options AnalysisOptions, project ProjectInfo) *graphBuilder {
	return &graphBuilder{
		options: options,
		nodes: []DependencyNode{{
			ID:         "root",
			GroupID:    project.GroupID,
			ArtifactID: project.ArtifactID,
			Version:    project.Version,
			Scope:      "project",
			Type:       project.Packaging,
		}},
		warningSeen:    map[string]struct{}{},
		versionSets:    map[string]map[string]struct{}{},
		coordinateSeen: map[string]struct{}{},
		queued:         map[string]struct{}{},
	}
}

func (b *graphBuilder) analyze(effective *effectivePom) {
	b.warnings = append(b.warnings, effective.Warnings...)
	b.addDependencies(effective.Dependencies, effective, "root", "project", 1, nil, false)

	if !b.options.Recursive || len(b.queue) == 0 {
		return
	}
	if !directoryExists(b.options.MavenRepository) {
		if strings.TrimSpace(b.options.MavenRepository) == "" {
			b.warnOnce("未配置 Maven 本地仓库目录，无法递归解析传递依赖")
		} else {
			b.warnOnce(fmt.Sprintf("Maven 本地仓库目录不存在：%s，无法递归解析传递依赖", b.options.MavenRepository))
		}
		return
	}

	// BFS 保证直接依赖与较浅层级先占用坐标，尽量贴近 Maven 的最近优先规则。
	for index := 0; index < len(b.queue); index++ {
		b.expand(b.queue[index])
	}
}

func (b *graphBuilder) addDependencies(
	deps []rawDependency,
	pom *effectivePom,
	parentID string,
	parentScope string,
	depth int,
	inheritedExclusions map[string]struct{},
	transitive bool,
) {
	for _, dep := range deps {
		group := resolveValue(dep.GroupID, pom.Properties)
		artifact := resolveValue(dep.ArtifactID, pom.Properties)
		if group == "" || artifact == "" {
			b.warnOnce("发现缺少 groupId 或 artifactId 的依赖，已跳过")
			continue
		}

		depType := resolveValue(dep.Type, pom.Properties)
		if depType == "" {
			depType = "jar"
		}
		classifier := resolveValue(dep.Classifier, pom.Properties)
		declaredScope := strings.ToLower(resolveValue(dep.Scope, pom.Properties))
		if declaredScope == "" {
			declaredScope = "compile"
		}
		// import 只用于 BOM，本身不是依赖节点。
		if declaredScope == "import" {
			continue
		}

		scope := declaredScope
		if transitive {
			var ok bool
			scope, ok = propagateScope(parentScope, declaredScope)
			if !ok {
				continue
			}
		}

		if isExcluded(inheritedExclusions, group, artifact) {
			continue
		}

		optional := strings.EqualFold(resolveValue(dep.Optional, pom.Properties), "true")
		// optional 依赖不会传递给下游；根项目的直接 optional 依赖仍然展示。
		if transitive && optional {
			continue
		}

		version := resolveValue(dep.Version, pom.Properties)
		if version == "" {
			version = pom.Management[depKey(group, artifact, depType, classifier)]
		}
		if version == "" {
			version = unresolvedPhrase
			b.warnOnce(fmt.Sprintf("%s:%s 未声明版本，且 dependencyManagement 中没有可用版本", group, artifact))
		}

		// 同一坐标只保留第一次出现的位置；不同版本会各自成为节点，供冲突检测使用。
		coordinate := strings.Join([]string{group, artifact, depType, classifier, version}, ":")
		if _, exists := b.coordinateSeen[coordinate]; exists {
			continue
		}
		if len(b.nodes) >= maxTransitiveNodes+1 {
			b.warnOnce(fmt.Sprintf("依赖节点超过 %d 个，已停止继续展开", maxTransitiveNodes))
			return
		}

		b.coordinateSeen[coordinate] = struct{}{}
		nodeID := fmt.Sprintf("dep-%d", len(b.nodes))
		b.nodes = append(b.nodes, DependencyNode{
			ID:         nodeID,
			ParentID:   parentID,
			GroupID:    group,
			ArtifactID: artifact,
			Version:    version,
			Scope:      scope,
			Type:       depType,
			Optional:   optional,
			IsConflict: false,
		})

		ga := group + ":" + artifact
		if b.versionSets[ga] == nil {
			b.versionSets[ga] = map[string]struct{}{}
		}
		b.versionSets[ga][version] = struct{}{}

		if !b.shouldExpand(scope, optional, version) {
			continue
		}
		if isVersionRange(version) {
			b.warnOnce(fmt.Sprintf("%s:%s:%s 使用版本范围，当前仅展示不展开", group, artifact, version))
			continue
		}
		if depth >= b.options.MaxDepth {
			b.warnOnce(fmt.Sprintf("传递依赖达到最大深度 %d，更深层级未展开", b.options.MaxDepth))
			continue
		}
		if _, exists := b.queued[coordinate]; exists {
			continue
		}

		b.queued[coordinate] = struct{}{}
		b.queue = append(b.queue, expandItem{
			parentID:    nodeID,
			parentScope: scope,
			groupID:     group,
			artifactID:  artifact,
			version:     version,
			exclusions:  mergeExclusions(inheritedExclusions, dep.Exclusions, pom.Properties),
			childDepth:  depth + 1,
		})
	}
}

func (b *graphBuilder) shouldExpand(scope string, optional bool, version string) bool {
	if !b.options.Recursive || optional {
		return false
	}
	if scope != "compile" && scope != "runtime" {
		return false
	}
	if version == "" || version == unresolvedPhrase || strings.Contains(version, "${") {
		return false
	}
	return true
}

func (b *graphBuilder) expand(item expandItem) {
	path := localRepoPomPath(b.options.MavenRepository, item.groupID, item.artifactID, item.version)
	if path == "" {
		b.warnOnce(fmt.Sprintf(
			"本地仓库缺少 POM：%s:%s:%s（该分支不再展开）",
			item.groupID, item.artifactID, item.version,
		))
		return
	}

	effective, err := loadEffectivePom(path, map[string]bool{}, b.options.MavenRepository)
	if err != nil {
		b.warnOnce(fmt.Sprintf("依赖 POM 解析失败（%s）：%v", path, err))
		return
	}
	b.warnings = append(b.warnings, effective.Warnings...)
	b.addDependencies(
		effective.Dependencies,
		effective,
		item.parentID,
		item.parentScope,
		item.childDepth,
		item.exclusions,
		true,
	)
}

func (b *graphBuilder) finish() ([]DependencyNode, []string) {
	for index := 1; index < len(b.nodes); index++ {
		ga := b.nodes[index].GroupID + ":" + b.nodes[index].ArtifactID
		if versions := b.versionSets[ga]; len(versions) > 1 {
			b.nodes[index].IsConflict = true
		}
	}
	if len(b.nodes) == 1 {
		b.warnOnce("pom.xml 中没有可展示的 <dependencies>，当前仅显示项目根节点")
	}
	return b.nodes, b.warnings
}

func (b *graphBuilder) warnOnce(message string) {
	message = strings.TrimSpace(message)
	if message == "" {
		return
	}
	if _, exists := b.warningSeen[message]; exists {
		return
	}
	b.warningSeen[message] = struct{}{}
	b.warnings = append(b.warnings, message)
}

// propagateScope 实现 Maven 的核心 scope 传播规则。
// provided / test / system 不传递给下游，因此返回 false。
func propagateScope(parentScope, childScope string) (string, bool) {
	parentScope = strings.ToLower(strings.TrimSpace(parentScope))
	childScope = strings.ToLower(strings.TrimSpace(childScope))
	if childScope == "" {
		childScope = "compile"
	}

	switch parentScope {
	case "compile":
		switch childScope {
		case "compile":
			return "compile", true
		case "runtime":
			return "runtime", true
		}
	case "runtime":
		switch childScope {
		case "compile", "runtime":
			return "runtime", true
		}
	}
	return "", false
}

func mergeExclusions(
	inherited map[string]struct{},
	exclusions []rawExclusion,
	props map[string]string,
) map[string]struct{} {
	if len(inherited) == 0 && len(exclusions) == 0 {
		return nil
	}

	merged := make(map[string]struct{}, len(inherited)+len(exclusions))
	for key := range inherited {
		merged[key] = struct{}{}
	}
	for _, exclusion := range exclusions {
		group := resolveValue(exclusion.GroupID, props)
		artifact := resolveValue(exclusion.ArtifactID, props)
		if group == "" || artifact == "" {
			continue
		}
		merged[group+":"+artifact] = struct{}{}
	}
	if len(merged) == 0 {
		return nil
	}
	return merged
}

func isExcluded(exclusions map[string]struct{}, group, artifact string) bool {
	if len(exclusions) == 0 {
		return false
	}
	for _, key := range []string{
		group + ":" + artifact,
		group + ":*",
		"*:" + artifact,
		"*:*",
	} {
		if _, exists := exclusions[key]; exists {
			return true
		}
	}
	return false
}

func isVersionRange(version string) bool {
	version = strings.TrimSpace(version)
	return strings.HasPrefix(version, "[") || strings.HasPrefix(version, "(")
}

func directoryExists(path string) bool {
	if strings.TrimSpace(path) == "" {
		return false
	}
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}
