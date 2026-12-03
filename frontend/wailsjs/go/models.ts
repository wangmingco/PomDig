export namespace backend {
	
	export class DependencyNode {
	    id: string;
	    parent_id: string;
	    group_id: string;
	    artifact_id: string;
	    version: string;
	    scope: string;
	    type?: string;
	    optional: boolean;
	    is_conflict: boolean;
	
	    static createFrom(source: any = {}) {
	        return new DependencyNode(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.parent_id = source["parent_id"];
	        this.group_id = source["group_id"];
	        this.artifact_id = source["artifact_id"];
	        this.version = source["version"];
	        this.scope = source["scope"];
	        this.type = source["type"];
	        this.optional = source["optional"];
	        this.is_conflict = source["is_conflict"];
	    }
	}
	export class ProjectInfo {
	    group_id: string;
	    artifact_id: string;
	    version: string;
	    name: string;
	    packaging: string;
	
	    static createFrom(source: any = {}) {
	        return new ProjectInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.group_id = source["group_id"];
	        this.artifact_id = source["artifact_id"];
	        this.version = source["version"];
	        this.name = source["name"];
	        this.packaging = source["packaging"];
	    }
	}
	export class DependencyGraph {
	    project: ProjectInfo;
	    nodes: DependencyNode[];
	    source: string;
	    source_type: string;
	    warnings: string[];
	
	    static createFrom(source: any = {}) {
	        return new DependencyGraph(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.project = this.convertValues(source["project"], ProjectInfo);
	        this.nodes = this.convertValues(source["nodes"], DependencyNode);
	        this.source = source["source"];
	        this.source_type = source["source_type"];
	        this.warnings = source["warnings"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class Settings {
	    maven_repository: string;
	    recursive: boolean;
	    max_depth: number;
	
	    static createFrom(source: any = {}) {
	        return new Settings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.maven_repository = source["maven_repository"];
	        this.recursive = source["recursive"];
	        this.max_depth = source["max_depth"];
	    }
	}
	export class SettingsState {
	    maven_repository: string;
	    recursive: boolean;
	    max_depth: number;
	    resolved_repository: string;
	    repository_exists: boolean;
	    settings_file: string;
	
	    static createFrom(source: any = {}) {
	        return new SettingsState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.maven_repository = source["maven_repository"];
	        this.recursive = source["recursive"];
	        this.max_depth = source["max_depth"];
	        this.resolved_repository = source["resolved_repository"];
	        this.repository_exists = source["repository_exists"];
	        this.settings_file = source["settings_file"];
	    }
	}

}

