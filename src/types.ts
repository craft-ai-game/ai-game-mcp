// 公共类型：平台接口返回的 JSON 字段较多，这里只声明 CLI / MCP 真正读取到的字段，
// 其余用索引签名兜底，避免为了类型把后端 DTO 整份抄一遍。
export interface CliOptions {
  _: string[];
  [key: string]: any;
}

export interface ProjectFile {
  path: string;
  content: string;
}

export interface PlatformUser {
  id: number;
  username: string;
  role?: string;
  nickname?: string | null;
  [key: string]: any;
}

export interface Project {
  id: number;
  name: string;
  genre?: string | null;
  engine?: string | null;
  status?: string;
  updated?: string;
  [key: string]: any;
}

export interface Island {
  category?: string;
  enabled?: boolean;
  [key: string]: any;
}

export interface PublishedItem {
  id?: number;
  projectId?: number;
  artifactId?: number;
  status?: string;
  statusLabel?: string;
  category?: string;
  islandKey?: string;
  islandName?: string;
  sharePath?: string;
  reviewNote?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface Artifact {
  id?: number;
  project_id?: number;
  projectId?: number;
  version?: number | string | null;
  status?: string;
  file_count?: number | null;
  source_chars?: number | null;
  bundle_bytes?: number | null;
  build_ms?: number | null;
  error?: string | null;
  entry?: string | null;
  files?: ProjectFile[];
  [key: string]: any;
}

/** 平台响应里的通用信封字段：有些接口直接返回对象，有些包一层 { data } 或 { message }。 */
export interface ApiEnvelope {
  message?: string;
  detail?: string;
  error?: string;
  path?: string;
  [key: string]: any;
}
