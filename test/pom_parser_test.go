package backend_test

import (
	"os"
	"path/filepath"
	"testing"

	"pomdig/backend"
)

func TestParsePomResolvesPropertiesAndConflicts(t *testing.T) {
	dir := t.TempDir()
	pomPath := filepath.Join(dir, "pom.xml")
	content := `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.acme</groupId>
  <artifactId>demo</artifactId>
  <version>${revision}</version>
  <properties>
    <revision>1.2.3</revision>
    <spring.version>6.1.6</spring.version>
  </properties>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>org.springframework</groupId>
        <artifactId>spring-core</artifactId>
        <version>${spring.version}</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework</groupId>
      <artifactId>spring-core</artifactId>
    </dependency>
    <dependency>
      <groupId>com.h2database</groupId>
      <artifactId>h2</artifactId>
      <version>2.2.224</version>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>common-utils</artifactId>
      <version>1.0.0</version>
    </dependency>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>common-utils</artifactId>
      <version>2.0.0</version>
    </dependency>
  </dependencies>
</project>`
	if err := os.WriteFile(pomPath, []byte(content), 0o644); err != nil {
		t.Fatalf("写入测试 pom 失败: %v", err)
	}

	graph, err := backend.ParsePomFileForTest(pomPath)
	if err != nil {
		t.Fatalf("解析 pom 失败: %v", err)
	}

	if graph.Project.Version != "1.2.3" {
		t.Errorf("项目版本应为 1.2.3，实际 %q", graph.Project.Version)
	}
	if len(graph.Nodes) != 5 {
		t.Fatalf("节点数应为 5（根 + 4 个依赖），实际 %d", len(graph.Nodes))
	}

	springCore := findByArtifact(t, graph, "spring-core")
	if springCore.Version != "6.1.6" {
		t.Errorf("spring-core 版本应由 dependencyManagement 解析为 6.1.6，实际 %q", springCore.Version)
	}
	if springCore.ParentID != "root" {
		t.Errorf("直接依赖的 parent_id 应为 root，实际 %q", springCore.ParentID)
	}

	h2 := findByArtifact(t, graph, "h2")
	if h2.Scope != "test" {
		t.Errorf("h2 scope 应为 test，实际 %q", h2.Scope)
	}

	conflicts := 0
	for _, node := range graph.Nodes {
		if node.IsConflict {
			conflicts++
		}
	}
	if conflicts != 2 {
		t.Errorf("common-utils 两个版本都应标记冲突，实际冲突节点数 %d", conflicts)
	}
}

func TestParsePomInheritsRelativeParent(t *testing.T) {
	root := t.TempDir()
	parentDir := filepath.Join(root, "parent")
	childDir := filepath.Join(root, "child")
	if err := os.MkdirAll(parentDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(childDir, 0o755); err != nil {
		t.Fatal(err)
	}

	parentPom := `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.acme</groupId>
  <artifactId>parent</artifactId>
  <version>9.0.0</version>
  <packaging>pom</packaging>
  <properties>
    <lib.version>3.3.3</lib.version>
  </properties>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>com.acme</groupId>
        <artifactId>shared-lib</artifactId>
        <version>${lib.version}</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
</project>`
	if err := os.WriteFile(filepath.Join(parentDir, "pom.xml"), []byte(parentPom), 0o644); err != nil {
		t.Fatal(err)
	}

	childPom := `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>com.acme</groupId>
    <artifactId>parent</artifactId>
    <version>9.0.0</version>
    <relativePath>../parent/pom.xml</relativePath>
  </parent>
  <artifactId>child</artifactId>
  <dependencies>
    <dependency>
      <groupId>com.acme</groupId>
      <artifactId>shared-lib</artifactId>
    </dependency>
  </dependencies>
</project>`
	childPath := filepath.Join(childDir, "pom.xml")
	if err := os.WriteFile(childPath, []byte(childPom), 0o644); err != nil {
		t.Fatal(err)
	}

	graph, err := backend.ParsePomFileForTest(childPath)
	if err != nil {
		t.Fatalf("解析子 pom 失败: %v", err)
	}

	if graph.Project.GroupID != "com.acme" || graph.Project.Version != "9.0.0" {
		t.Errorf("应从父 POM 继承坐标，实际 %s:%s", graph.Project.GroupID, graph.Project.Version)
	}
	if graph.Project.ArtifactID != "child" {
		t.Errorf("artifactId 应为 child，实际 %q", graph.Project.ArtifactID)
	}

	shared := findByArtifact(t, graph, "shared-lib")
	if shared.Version != "3.3.3" {
		t.Errorf("shared-lib 应继承父 POM 管理的 3.3.3，实际 %q", shared.Version)
	}
}

func findByArtifact(t *testing.T, graph *backend.DependencyGraph, artifactID string) backend.DependencyNode {
	t.Helper()
	for _, node := range graph.Nodes {
		if node.ArtifactID == artifactID {
			return node
		}
	}
	t.Fatalf("未找到 artifactId=%s 的节点", artifactID)
	return backend.DependencyNode{}
}
