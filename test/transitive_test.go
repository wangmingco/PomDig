package backend_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"pomdig/backend"
)

func TestRecursiveAnalysisReadsLocalRepository(t *testing.T) {
	repo := t.TempDir()
	projectDir := t.TempDir()

	writeRepoPom(t, repo, "com.acme", "lib-parent", "1.0", `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.acme</groupId>
  <artifactId>lib-parent</artifactId>
  <version>1.0</version>
  <packaging>pom</packaging>
  <properties>
    <child.version>2.0</child.version>
  </properties>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>com.acme</groupId>
        <artifactId>managed-lib</artifactId>
        <version>3.0</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
</project>`)

	writeRepoPom(t, repo, "com.acme", "app-lib", "1.0", `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>com.acme</groupId>
    <artifactId>lib-parent</artifactId>
    <version>1.0</version>
  </parent>
  <artifactId>app-lib</artifactId>
  <dependencies>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>transitive-lib</artifactId>
      <version>${child.version}</version>
    </dependency>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>managed-lib</artifactId>
    </dependency>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>runtime-lib</artifactId>
      <version>1.0</version>
      <scope>runtime</scope>
    </dependency>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>test-only</artifactId>
      <version>1.0</version>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>optional-lib</artifactId>
      <version>1.0</version>
      <optional>true</optional>
    </dependency>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>excluded-lib</artifactId>
      <version>1.0</version>
    </dependency>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>conflict-lib</artifactId>
      <version>1.0</version>
    </dependency>
  </dependencies>
</project>`)

	writeRepoPom(t, repo, "com.acme", "transitive-lib", "2.0", `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.acme</groupId>
  <artifactId>transitive-lib</artifactId>
  <version>2.0</version>
  <dependencies>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>deeper-lib</artifactId>
      <version>1.0</version>
    </dependency>
  </dependencies>
</project>`)

	writeRepoPom(t, repo, "com.acme", "other-lib", "1.0", `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.acme</groupId>
  <artifactId>other-lib</artifactId>
  <version>1.0</version>
  <dependencies>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>conflict-lib</artifactId>
      <version>2.0</version>
    </dependency>
  </dependencies>
</project>`)

	versions := map[string]string{
		"managed-lib":  "3.0",
		"runtime-lib":  "1.0",
		"test-only":    "1.0",
		"optional-lib": "1.0",
		"excluded-lib": "1.0",
		"deeper-lib":   "1.0",
	}
	for artifact, version := range versions {
		writeRepoPom(t, repo, "com.acme", artifact, version, simplePom("com.acme", artifact, version))
	}
	writeRepoPom(t, repo, "com.acme", "conflict-lib", "1.0", simplePom("com.acme", "conflict-lib", "1.0"))
	writeRepoPom(t, repo, "com.acme", "conflict-lib", "2.0", simplePom("com.acme", "conflict-lib", "2.0"))

	rootPom := `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.acme</groupId>
  <artifactId>root-app</artifactId>
  <version>1.0.0</version>
  <dependencies>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>app-lib</artifactId>
      <version>1.0</version>
      <exclusions>
        <exclusion>
          <groupId>com.acme</groupId>
          <artifactId>excluded-lib</artifactId>
        </exclusion>
      </exclusions>
    </dependency>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>other-lib</artifactId>
      <version>1.0</version>
    </dependency>
  </dependencies>
</project>`
	rootPath := filepath.Join(projectDir, "pom.xml")
	if err := os.WriteFile(rootPath, []byte(rootPom), 0o644); err != nil {
		t.Fatal(err)
	}

	graph, err := backend.ParsePomFileWithOptionsForTest(rootPath, backend.AnalysisOptions{
		MavenRepository: repo,
		Recursive:       true,
		MaxDepth:        8,
	})
	if err != nil {
		t.Fatalf("递归解析失败: %v", err)
	}

	requireNode(t, graph, "app-lib", "1.0", "root", "compile")
	requireNode(t, graph, "transitive-lib", "2.0", "dep-1", "compile")
	requireNode(t, graph, "deeper-lib", "1.0", "", "compile")
	requireNode(t, graph, "managed-lib", "3.0", "", "compile")
	requireNode(t, graph, "runtime-lib", "1.0", "", "runtime")
	requireMissingArtifact(t, graph, "test-only")
	requireMissingArtifact(t, graph, "optional-lib")
	requireMissingArtifact(t, graph, "excluded-lib")

	conflicts := 0
	for _, node := range graph.Nodes {
		if node.ArtifactID == "conflict-lib" {
			conflicts++
			if !node.IsConflict {
				t.Errorf("conflict-lib:%s 应标记为冲突", node.Version)
			}
		}
	}
	if conflicts != 2 {
		t.Errorf("应包含 conflict-lib 的两个版本，实际 %d", conflicts)
	}

	for _, warning := range graph.Warnings {
		if strings.Contains(warning, "缺少 POM") {
			t.Errorf("不应出现缺少 POM 的警告: %s", warning)
		}
	}
}

func TestRecursiveAnalysisRespectsMaxDepth(t *testing.T) {
	repo := t.TempDir()
	projectDir := t.TempDir()

	writeRepoPom(t, repo, "com.acme", "app-lib", "1.0", `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <groupId>com.acme</groupId>
  <artifactId>app-lib</artifactId>
  <version>1.0</version>
  <dependencies>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>transitive-lib</artifactId>
      <version>1.0</version>
    </dependency>
  </dependencies>
</project>`)
	writeRepoPom(t, repo, "com.acme", "transitive-lib", "1.0", simplePom("com.acme", "transitive-lib", "1.0"))

	rootPath := filepath.Join(projectDir, "pom.xml")
	rootPom := `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <groupId>com.acme</groupId>
  <artifactId>root-app</artifactId>
  <version>1.0.0</version>
  <dependencies>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>app-lib</artifactId>
      <version>1.0</version>
    </dependency>
  </dependencies>
</project>`
	if err := os.WriteFile(rootPath, []byte(rootPom), 0o644); err != nil {
		t.Fatal(err)
	}

	graph, err := backend.ParsePomFileWithOptionsForTest(rootPath, backend.AnalysisOptions{
		MavenRepository: repo,
		Recursive:       true,
		MaxDepth:        1,
	})
	if err != nil {
		t.Fatalf("解析失败: %v", err)
	}

	if len(graph.Nodes) != 2 {
		t.Fatalf("最大深度 1 应只有根 + 直接依赖，实际 %d 个节点", len(graph.Nodes))
	}
	requireMissingArtifact(t, graph, "transitive-lib")
	if !containsWarning(graph, "最大深度") {
		t.Errorf("应提示达到最大深度，实际 warnings=%v", graph.Warnings)
	}
}

func TestRecursiveAnalysisWarnsMissingPom(t *testing.T) {
	repo := t.TempDir()
	projectDir := t.TempDir()

	rootPath := filepath.Join(projectDir, "pom.xml")
	rootPom := `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <groupId>com.acme</groupId>
  <artifactId>root-app</artifactId>
  <version>1.0.0</version>
  <dependencies>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>missing-lib</artifactId>
      <version>9.9</version>
    </dependency>
  </dependencies>
</project>`
	if err := os.WriteFile(rootPath, []byte(rootPom), 0o644); err != nil {
		t.Fatal(err)
	}

	graph, err := backend.ParsePomFileWithOptionsForTest(rootPath, backend.AnalysisOptions{
		MavenRepository: repo,
		Recursive:       true,
		MaxDepth:        8,
	})
	if err != nil {
		t.Fatalf("解析失败: %v", err)
	}
	requireNode(t, graph, "missing-lib", "9.9", "root", "compile")
	if !containsWarning(graph, "缺少 POM") {
		t.Errorf("应提示本地仓库缺少 POM，实际 warnings=%v", graph.Warnings)
	}
}

func writeRepoPom(t *testing.T, repo, group, artifact, version, content string) {
	t.Helper()
	dir := filepath.Join(
		repo,
		filepath.FromSlash(strings.ReplaceAll(group, ".", "/")),
		artifact,
		version,
	)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, artifact+"-"+version+".pom")
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func simplePom(group, artifact, version string) string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <modelVersion>4.0.0</modelVersion>
  <groupId>` + group + `</groupId>
  <artifactId>` + artifact + `</artifactId>
  <version>` + version + `</version>
</project>`
}

func requireNode(t *testing.T, graph *backend.DependencyGraph, artifact, version, parentID, scope string) {
	t.Helper()
	for _, node := range graph.Nodes {
		if node.ArtifactID != artifact || node.Version != version {
			continue
		}
		if parentID != "" && node.ParentID != parentID {
			t.Errorf("%s:%s parent_id 应为 %s，实际 %s", artifact, version, parentID, node.ParentID)
		}
		if scope != "" && node.Scope != scope {
			t.Errorf("%s:%s scope 应为 %s，实际 %s", artifact, version, scope, node.Scope)
		}
		return
	}
	t.Fatalf("未找到节点 %s:%s，实际节点=%v", artifact, version, nodeArtifacts(graph))
}

func requireMissingArtifact(t *testing.T, graph *backend.DependencyGraph, artifact string) {
	t.Helper()
	for _, node := range graph.Nodes {
		if node.ArtifactID == artifact {
			t.Errorf("不应出现 %s 节点", artifact)
		}
	}
}

func containsWarning(graph *backend.DependencyGraph, fragment string) bool {
	for _, warning := range graph.Warnings {
		if strings.Contains(warning, fragment) {
			return true
		}
	}
	return false
}

func nodeArtifacts(graph *backend.DependencyGraph) []string {
	result := make([]string, 0, len(graph.Nodes))
	for _, node := range graph.Nodes {
		result = append(result, node.ArtifactID+":"+node.Version)
	}
	return result
}
