package backend_test

import (
	"os"
	"path/filepath"
	"testing"

	"pomdig/backend"
)

func TestMavenRepositoryDetectionPrefersExplicitEnv(t *testing.T) {
	repo := t.TempDir()
	t.Setenv("POMDIG_MAVEN_REPO", repo)

	got := backend.MavenLocalRepositoryForTest()
	want := filepath.Clean(repo)
	if got != want {
		t.Fatalf("本地仓库探测结果应为 %q，实际 %q", want, got)
	}
}

func TestSettingsXMLRepositoryResolvesUserHome(t *testing.T) {
	home := t.TempDir()
	settingsPath := filepath.Join(home, ".m2", "settings.xml")
	if err := os.MkdirAll(filepath.Dir(settingsPath), 0o755); err != nil {
		t.Fatal(err)
	}
	content := `<?xml version="1.0" encoding="UTF-8"?>
<settings xmlns="http://maven.apache.org/SETTINGS/1.0.0">
  <localRepository>${user.home}/custom-repository</localRepository>
</settings>`
	if err := os.WriteFile(settingsPath, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}

	got := backend.SettingsXMLRepositoryForTest(settingsPath, home)
	want := filepath.Clean(filepath.Join(home, "custom-repository"))
	if got != want {
		t.Fatalf("settings.xml 仓库路径应为 %q，实际 %q", want, got)
	}
}

func TestNormalizeSettingsClampsDepthAndRepository(t *testing.T) {
	repo := t.TempDir()
	tests := []struct {
		name     string
		depth    int
		expected int
	}{
		{name: "too small", depth: 0, expected: 8},
		{name: "too large", depth: 99, expected: 8},
		{name: "valid", depth: 12, expected: 12},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := backend.NormalizeSettingsForTest(backend.Settings{
				MavenRepository: repo,
				Recursive:       true,
				MaxDepth:        test.depth,
			})
			if got.MaxDepth != test.expected {
				t.Errorf("max_depth 应为 %d，实际 %d", test.expected, got.MaxDepth)
			}
			if got.MavenRepository != filepath.Clean(repo) {
				t.Errorf("仓库路径应规范化为 %q，实际 %q", repo, got.MavenRepository)
			}
		})
	}
}

func TestNormalizeRepositoryPathExpandsHome(t *testing.T) {
	home, err := os.UserHomeDir()
	if err != nil {
		t.Skip(err)
	}
	got := backend.NormalizeRepositoryPathForTest("~/.m2/repository")
	want := filepath.Join(home, ".m2", "repository")
	if got != want {
		t.Fatalf("~ 展开结果应为 %q，实际 %q", want, got)
	}
}
