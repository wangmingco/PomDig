package backend

import (
	"encoding/xml"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// ---------------------------------------------------------------------------
// 原始 XML 结构
// ---------------------------------------------------------------------------

type rawPom struct {
	XMLName              xml.Name                `xml:"project"`
	GroupID              string                  `xml:"groupId"`
	ArtifactID           string                  `xml:"artifactId"`
	Version              string                  `xml:"version"`
	Name                 string                  `xml:"name"`
	Packaging            string                  `xml:"packaging"`
	Parent               rawParent               `xml:"parent"`
	Properties           pomProperties           `xml:"properties"`
	DependencyManagement rawDependencyManagement `xml:"dependencyManagement"`
	Dependencies         []rawDependency         `xml:"dependencies>dependency"`
}

type rawParent struct {
	GroupID      string `xml:"groupId"`
	ArtifactID   string `xml:"artifactId"`
	Version      string `xml:"version"`
	RelativePath string `xml:"relativePath"`
}

type rawDependencyManagement struct {
	Dependencies []rawDependency `xml:"dependencies>dependency"`
}

type rawDependency struct {
	GroupID    string         `xml:"groupId"`
	ArtifactID string         `xml:"artifactId"`
	Version    string         `xml:"version"`
	Scope      string         `xml:"scope"`
	Type       string         `xml:"type"`
	Classifier string         `xml:"classifier"`
	Optional   string         `xml:"optional"`
	Exclusions []rawExclusion `xml:"exclusions>exclusion"`
}

type rawExclusion struct {
	GroupID    string `xml:"groupId"`
	ArtifactID string `xml:"artifactId"`
}

// pomProperties 读取 <properties> 下任意键值对。
// encoding/xml 无法直接解码 map，这里用自定义 UnmarshalXML 完成。
type pomProperties map[string]string

func (p *pomProperties) UnmarshalXML(decoder *xml.Decoder, start xml.StartElement) error {
	props := map[string]string{}
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return err
		}

		switch t := token.(type) {
		case xml.StartElement:
			var value string
			if err := decoder.DecodeElement(&value, &t); err != nil {
				return err
			}
			props[t.Name.Local] = strings.TrimSpace(value)
		case xml.EndElement:
			if t.Name == start.Name {
				*p = props
				return nil
			}
		}
	}

	*p = props
	return nil
}

// ---------------------------------------------------------------------------
// 有效 POM（合并父 POM 后）
// ---------------------------------------------------------------------------

type effectivePom struct {
	Path       string
	GroupID    string
	ArtifactID string
	Version    string
	Name       string
	Packaging  string

	Properties   map[string]string
	Management   map[string]string // G:A:type:classifier -> version
	Dependencies []rawDependency
	Warnings     []string
}

const (
	maxPomDepth      = 12
	maxWarningCount  = 60
	unresolvedPhrase = "未指定"
)

// AnalysisOptions 控制一次 POM 分析。
// 关闭 Recursive 时保持旧行为，只展示项目直接依赖。
type AnalysisOptions struct {
	MavenRepository string
	Recursive       bool
	MaxDepth        int
}

func normalizeAnalysisOptions(options AnalysisOptions) AnalysisOptions {
	if strings.TrimSpace(options.MavenRepository) == "" {
		options.MavenRepository = mavenLocalRepository()
	}
	if options.MaxDepth < minMaxDepth || options.MaxDepth > maxMaxDepth {
		options.MaxDepth = defaultMaxDepth
	}
	return options
}

// parsePomGraph 是真实 POM 解析入口：先构造有效 POM，再摊平成节点数组。
func parsePomGraph(path string, options AnalysisOptions) (*DependencyGraph, error) {
	options = normalizeAnalysisOptions(options)
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, fmt.Errorf("解析路径失败：%w", err)
	}
	info, err := os.Stat(absolute)
	if err != nil {
		return nil, fmt.Errorf("无法读取 pom.xml：%w", err)
	}
	if info.IsDir() {
		return nil, fmt.Errorf("请选择 pom.xml 文件，而不是目录：%s", absolute)
	}

	effective, err := loadEffectivePom(absolute, map[string]bool{}, options.MavenRepository)
	if err != nil {
		return nil, err
	}

	project := ProjectInfo{
		GroupID:    effective.GroupID,
		ArtifactID: effective.ArtifactID,
		Version:    effective.Version,
		Name:       firstNonEmpty(effective.Name, effective.ArtifactID),
		Packaging:  firstNonEmpty(effective.Packaging, "jar"),
	}

	builder := newGraphBuilder(options, project)
	builder.analyze(effective)
	nodes, warnings := builder.finish()

	return &DependencyGraph{
		Project:    project,
		Nodes:      nodes,
		Source:     absolute,
		SourceType: "pom",
		Warnings:   limitWarnings(dedupeStrings(warnings)),
	}, nil
}

// loadEffectivePom 递归加载 POM 及其父 POM / BOM，返回合并后的有效模型。
// visiting 用于检测父 POM 循环引用。
func loadEffectivePom(path string, visiting map[string]bool, repository string) (*effectivePom, error) {
	path = filepath.Clean(path)
	if visiting[path] {
		return nil, fmt.Errorf("检测到 POM 循环引用：%s", path)
	}
	if len(visiting) > maxPomDepth {
		return nil, fmt.Errorf("POM 继承层级过深（超过 %d 层）：%s", maxPomDepth, path)
	}
	visiting[path] = true
	defer delete(visiting, path)

	raw, err := readRawPom(path)
	if err != nil {
		return nil, err
	}

	effective := &effectivePom{
		Path:       path,
		Properties: map[string]string{},
		Management: map[string]string{},
		Warnings:   []string{},
	}

	// 1. 先加载父 POM，继承 properties 与 dependencyManagement。
	if strings.TrimSpace(raw.Parent.ArtifactID) != "" {
		parentPath := findParentPom(path, raw.Parent, repository)
		if parentPath == "" {
			addWarning(&effective.Warnings, fmt.Sprintf(
				"未找到父 POM %s:%s:%s，父级 properties / dependencyManagement 未继承",
				raw.Parent.GroupID, raw.Parent.ArtifactID, raw.Parent.Version,
			))
		} else {
			parent, parentErr := loadEffectivePom(parentPath, visiting, repository)
			if parentErr != nil {
				addWarning(&effective.Warnings, fmt.Sprintf("父 POM 解析失败（%s）：%v", parentPath, parentErr))
			} else {
				for key, value := range parent.Properties {
					effective.Properties[key] = value
				}
				for key, value := range parent.Management {
					effective.Management[key] = value
				}
				effective.Warnings = append(effective.Warnings, parent.Warnings...)
			}
		}
	}

	// 2. 合并当前 POM 的 properties，并注入 project.* 内置属性。
	for key, value := range raw.Properties {
		effective.Properties[key] = value
	}

	rawGroup := firstNonEmpty(raw.GroupID, raw.Parent.GroupID)
	rawArtifact := raw.ArtifactID
	rawVersion := firstNonEmpty(raw.Version, raw.Parent.Version)
	setProjectProperties(effective.Properties, rawGroup, rawArtifact, rawVersion, raw.Name, raw.Parent, path)

	// 属性本身也可能引用其他属性，这里解析项目坐标。
	effective.GroupID = resolveValue(rawGroup, effective.Properties)
	effective.ArtifactID = resolveValue(rawArtifact, effective.Properties)
	effective.Version = resolveValue(rawVersion, effective.Properties)
	effective.Name = resolveValue(raw.Name, effective.Properties)
	effective.Packaging = resolveValue(firstNonEmpty(raw.Packaging, "jar"), effective.Properties)

	// 用解析后的坐标刷新内置属性，供 dependencyManagement / dependencies 使用。
	setProjectProperties(effective.Properties, effective.GroupID, effective.ArtifactID, effective.Version, effective.Name, raw.Parent, path)

	// 3. 处理 dependencyManagement；import 类型按 BOM 展开。
	for _, dep := range raw.DependencyManagement.Dependencies {
		scope := strings.ToLower(resolveValue(dep.Scope, effective.Properties))
		depType := resolveValue(dep.Type, effective.Properties)
		if depType == "" {
			depType = "jar"
		}
		group := resolveValue(dep.GroupID, effective.Properties)
		artifact := resolveValue(dep.ArtifactID, effective.Properties)

		if scope == "import" && strings.EqualFold(depType, "pom") {
			version := resolveValue(dep.Version, effective.Properties)
			bomPath := localRepoPomPath(repository, group, artifact, version)
			if bomPath == "" {
				addWarning(&effective.Warnings, fmt.Sprintf("BOM 未在本地仓库找到：%s:%s:%s", group, artifact, version))
				continue
			}
			bom, bomErr := loadEffectivePom(bomPath, visiting, repository)
			if bomErr != nil {
				addWarning(&effective.Warnings, fmt.Sprintf("BOM 解析失败（%s）：%v", bomPath, bomErr))
				continue
			}
			for key, value := range bom.Management {
				if _, exists := effective.Management[key]; !exists {
					effective.Management[key] = value
				}
			}
			continue
		}

		if group == "" || artifact == "" {
			continue
		}
		key := depKey(group, artifact, depType, resolveValue(dep.Classifier, effective.Properties))
		version := resolveValue(dep.Version, effective.Properties)
		if version != "" {
			effective.Management[key] = version
		}
	}

	// 4. 当前 POM 的直接依赖。
	// 注意：父 POM 的 <dependencies> 有意不继承，避免把父工程的环境依赖错误放大。
	effective.Dependencies = append(effective.Dependencies, raw.Dependencies...)

	return effective, nil
}

func readRawPom(path string) (*rawPom, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("无法打开 POM 文件：%w", err)
	}
	defer file.Close()

	decoder := xml.NewDecoder(file)
	decoder.Strict = false

	var pom rawPom
	if err := decoder.Decode(&pom); err != nil {
		return nil, fmt.Errorf("POM XML 解析失败（%s）：%w", path, err)
	}
	return &pom, nil
}

// findParentPom 先按 relativePath（默认 ../pom.xml）查找，再回退到本地 Maven 仓库。
func findParentPom(projectPath string, parent rawParent, repository string) string {
	relative := strings.TrimSpace(parent.RelativePath)
	if relative == "" {
		relative = "../pom.xml"
	}

	if relative != "" {
		candidate := relative
		if !filepath.IsAbs(candidate) {
			candidate = filepath.Join(filepath.Dir(projectPath), candidate)
		}
		if info, err := os.Stat(candidate); err == nil {
			if info.IsDir() {
				candidate = filepath.Join(candidate, "pom.xml")
			}
			if fileExists(candidate) {
				return filepath.Clean(candidate)
			}
		}
	}

	return localRepoPomPath(repository, parent.GroupID, parent.ArtifactID, parent.Version)
}

// localRepoPomPath 定位本地 Maven 仓库中的 POM。
// repository 由设置面板 / 环境变量 / ~/.m2/settings.xml 解析得到。
func localRepoPomPath(repository, groupID, artifactID, version string) string {
	if repository == "" || groupID == "" || artifactID == "" || version == "" {
		return ""
	}
	if strings.Contains(groupID+artifactID+version, "${") {
		return ""
	}
	path := filepath.Join(
		repository,
		filepath.FromSlash(strings.ReplaceAll(groupID, ".", "/")),
		artifactID,
		version,
		artifactID+"-"+version+".pom",
	)
	if fileExists(path) {
		return path
	}
	return ""
}

func setProjectProperties(props map[string]string, groupID, artifactID, version, name string, parent rawParent, path string) {
	props["project.groupId"] = groupID
	props["pom.groupId"] = groupID
	props["project.artifactId"] = artifactID
	props["pom.artifactId"] = artifactID
	props["project.version"] = version
	props["pom.version"] = version
	props["project.name"] = name
	props["project.packaging"] = firstNonEmpty(props["project.packaging"], "jar")
	props["project.basedir"] = filepath.Dir(path)

	props["project.parent.groupId"] = parent.GroupID
	props["project.parent.artifactId"] = parent.ArtifactID
	props["project.parent.version"] = parent.Version
	props["parent.groupId"] = parent.GroupID
	props["parent.artifactId"] = parent.ArtifactID
	props["parent.version"] = parent.Version
}

var propertyPattern = regexp.MustCompile(`\$\{([^}]+)\}`)

// resolveValue 对 ${...} 做有上限的递归插值，未定义变量保留原样。
func resolveValue(value string, props map[string]string) string {
	if value == "" || !strings.Contains(value, "${") {
		return value
	}

	for round := 0; round < 12; round++ {
		changed := false
		next := propertyPattern.ReplaceAllStringFunc(value, func(match string) string {
			key := strings.TrimSpace(match[2 : len(match)-1])
			if replacement, ok := props[key]; ok && replacement != "" {
				changed = true
				return replacement
			}
			if strings.HasPrefix(key, "env.") {
				if replacement := os.Getenv(strings.TrimPrefix(key, "env.")); replacement != "" {
					changed = true
					return replacement
				}
			}
			return match
		})

		if !changed || next == value {
			return next
		}
		value = next
	}
	return value
}

func depKey(groupID, artifactID, depType, classifier string) string {
	if depType == "" {
		depType = "jar"
	}
	return strings.Join([]string{groupID, artifactID, depType, classifier}, ":")
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func addWarning(warnings *[]string, message string) {
	if len(*warnings) >= maxWarningCount {
		return
	}
	*warnings = append(*warnings, message)
}

func dedupeStrings(items []string) []string {
	if len(items) == 0 {
		return nil
	}
	seen := map[string]struct{}{}
	result := make([]string, 0, len(items))
	for _, item := range items {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		if _, exists := seen[item]; exists {
			continue
		}
		seen[item] = struct{}{}
		result = append(result, item)
	}
	return result
}

func limitWarnings(items []string) []string {
	if len(items) <= maxWarningCount {
		return items
	}
	return items[:maxWarningCount]
}
