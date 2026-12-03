package backend

// demoDependencyTree 构造内置示例：14 个节点、4 层，覆盖 compile / runtime / test。
// 冲突节点成对出现（common-utils、hibernate-core），另有 spring-beans 作为传递版本冲突的示例。
func demoDependencyTree() []DependencyNode {
	return []DependencyNode{
		{
			ID:         "root",
			GroupID:    "com.example",
			ArtifactID: "shop-app",
			Version:    "1.0.0",
			Scope:      "project",
		},

		// ---- 第一层：Spring Boot starters ----
		{
			ID:         "starter-web",
			ParentID:   "root",
			GroupID:    "org.springframework.boot",
			ArtifactID: "spring-boot-starter-web",
			Version:    "3.2.5",
			Scope:      "compile",
		},
		{
			ID:         "starter-data-jpa",
			ParentID:   "root",
			GroupID:    "org.springframework.boot",
			ArtifactID: "spring-boot-starter-data-jpa",
			Version:    "3.2.5",
			Scope:      "compile",
		},

		// ---- 第二层：starter-web 的传递依赖 ----
		{
			ID:         "spring-webmvc",
			ParentID:   "starter-web",
			GroupID:    "org.springframework",
			ArtifactID: "spring-webmvc",
			Version:    "6.1.6",
			Scope:      "compile",
		},
		{
			ID:         "tomcat-core",
			ParentID:   "starter-web",
			GroupID:    "org.apache.tomcat.embed",
			ArtifactID: "tomcat-embed-core",
			Version:    "10.1.20",
			Scope:      "runtime",
		},

		// ---- 第三层：spring-webmvc 的传递依赖 ----
		{
			ID:         "spring-beans",
			ParentID:   "spring-webmvc",
			GroupID:    "org.springframework",
			ArtifactID: "spring-beans",
			Version:    "6.0.19",
			Scope:      "compile",
			IsConflict: true, // 期望 6.1.6，实际被旧版本覆盖
		},

		// ---- 第二层：starter-data-jpa 的传递依赖 ----
		{
			ID:         "spring-data-jpa",
			ParentID:   "starter-data-jpa",
			GroupID:    "org.springframework.data",
			ArtifactID: "spring-data-jpa",
			Version:    "3.2.5",
			Scope:      "compile",
		},
		{
			ID:         "hibernate-core-644",
			ParentID:   "starter-data-jpa",
			GroupID:    "org.hibernate.orm",
			ArtifactID: "hibernate-core",
			Version:    "6.4.4.Final",
			Scope:      "compile",
			IsConflict: true,
		},
		{
			ID:         "legacy-orm",
			ParentID:   "starter-data-jpa",
			GroupID:    "com.example",
			ArtifactID: "legacy-orm",
			Version:    "2.1.0",
			Scope:      "runtime",
		},

		// ---- 第三层：spring-data-jpa / legacy-orm 的传递依赖 ----
		{
			ID:         "spring-orm",
			ParentID:   "spring-data-jpa",
			GroupID:    "org.springframework",
			ArtifactID: "spring-orm",
			Version:    "6.1.6",
			Scope:      "compile",
		},
		{
			ID:         "common-utils-100",
			ParentID:   "spring-data-jpa",
			GroupID:    "com.example",
			ArtifactID: "common-utils",
			Version:    "1.0.0",
			Scope:      "compile",
			IsConflict: true,
		},
		{
			ID:         "hibernate-core-631",
			ParentID:   "legacy-orm",
			GroupID:    "org.hibernate.orm",
			ArtifactID: "hibernate-core",
			Version:    "6.3.1",
			Scope:      "runtime",
			IsConflict: true,
		},

		// ---- 第一层：其他直接依赖 ----
		{
			ID:         "h2",
			ParentID:   "root",
			GroupID:    "com.h2database",
			ArtifactID: "h2",
			Version:    "2.2.224",
			Scope:      "test",
		},
		{
			ID:         "common-utils-120",
			ParentID:   "root",
			GroupID:    "com.example",
			ArtifactID: "common-utils",
			Version:    "1.2.0",
			Scope:      "compile",
			IsConflict: true,
		},
	}
}
