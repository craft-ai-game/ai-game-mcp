// 平台 API 客户端：CLI 与 MCP 共用同一套调用，全部走网关 /api/user/** 与 /api/agent/**。
// 令牌走 Authorization: Bearer，由网关注入 X-User-Id，CLI 侧不接触用户 ID 以外的身份信息。
import type { ApiEnvelope, Artifact, Island, PlatformUser, Project, ProjectFile, PublishedItem } from "../types.js";

export interface PlatformErrorOptions {
  status?: number;
  code?: string;
  path?: string;
  body?: unknown;
}

export class PlatformError extends Error {
  status: number;
  code: string;
  path: string;
  body: unknown;

  constructor(message: string, { status = 0, code = "", path = "", body = null }: PlatformErrorOptions = {}) {
    super(message);
    this.name = "PlatformError";
    this.status = status;
    this.code = code;
    this.path = path;
    this.body = body;
  }
}

export interface PlatformClientOptions {
  baseUrl: string;
  token?: string;
  timeoutMs?: number;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  auth?: boolean;
  timeoutMs?: number;
}

export class PlatformClient {
  baseUrl: string;
  token: string;
  timeoutMs: number;

  constructor({ baseUrl, token, timeoutMs = 60_000 }: PlatformClientOptions) {
    this.baseUrl = String(baseUrl).replace(/\/+$/, "");
    this.token = token || "";
    this.timeoutMs = timeoutMs;
  }

  withToken(token: string): PlatformClient {
    return new PlatformClient({ baseUrl: this.baseUrl, token, timeoutMs: this.timeoutMs });
  }

  async request<T = any>(method: string, apiPath: string, { query, body, auth = true, timeoutMs }: RequestOptions = {}): Promise<T> {
    const url = new URL(this.baseUrl + apiPath);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
      }
    }
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth && this.token) headers.Authorization = `Bearer ${this.token}`;

    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs ?? this.timeoutMs),
      });
    } catch (err: any) {
      const reason = err?.name === "TimeoutError" ? `请求超时（${timeoutMs ?? this.timeoutMs}ms）` : String(err?.cause?.code || err?.message || err);
      throw new PlatformError(`无法连接平台网关 ${this.baseUrl}：${reason}`, { code: "NETWORK_ERROR", path: apiPath });
    }

    const text = await res.text();
    let data: any = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!res.ok) {
      const env: ApiEnvelope = data && typeof data === "object" ? data : {};
      const message = env.message || env.detail || env.error || `HTTP ${res.status}`;
      throw new PlatformError(String(message), {
        status: res.status,
        code: env.error || `HTTP_${res.status}`,
        path: env.path || apiPath,
        body: data,
      });
    }
    return data as T;
  }

  // ---- 认证 ----

  /** 用户名密码换取 30 天设备令牌（POST /api/user/auth/cli/token）。 */
  async login(username: string, password: string): Promise<{ accessToken: string; tokenType?: string; expiresIn: number; user: PlatformUser }> {
    const data = await this.request("POST", "/api/user/auth/cli/token", {
      body: { username, password },
      auth: false,
    });
    return data;
  }

  /** 当前令牌对应的用户（GET /api/user/me → { user, servedBy }）。 */
  async me(): Promise<PlatformUser> {
    const data = await this.request<{ user?: PlatformUser } & PlatformUser>("GET", "/api/user/me");
    return data?.user ?? data;
  }

  /** 公开注册（开发者渠道），注册后可直接换设备令牌。 */
  async register({ username, password, nickname, email }: { username: string; password: string; nickname?: string; email?: string }): Promise<any> {
    const body: Record<string, string> = { username, password };
    if (nickname) body.nickname = nickname;
    if (email) body.email = email;
    return this.request("POST", "/api/user/auth/register", {
      body,
      auth: false,
      query: { channel: "developer" },
    });
  }

  // ---- 项目 ----

  async listProjects(): Promise<Project[]> {
    return (await this.request<Project[]>("GET", "/api/user/projects")) || [];
  }

  async createProject({ name, engine = "three.js", genre, prompt }: { name: string; engine?: string; genre?: string; prompt?: string }): Promise<Project> {
    const body: Record<string, string> = { name, engine };
    if (genre) body.genre = genre;
    if (prompt) body.prompt = prompt;
    return this.request("POST", "/api/user/projects", { body });
  }

  async updateProject(projectId: number, patch: Record<string, unknown>): Promise<Project> {
    return this.request("PATCH", `/api/user/projects/${projectId}`, { body: patch });
  }

  async deleteProject(projectId: number): Promise<any> {
    return this.request("DELETE", `/api/user/projects/${projectId}`);
  }

  // ---- 目录 / 发布 ----

  async listIslands(): Promise<Island[]> {
    return (await this.request<Island[]>("GET", "/api/user/catalog/islands", { auth: false })) || [];
  }

  async publish(projectId: number, { artifactId, category }: { artifactId: number | undefined; category: string }): Promise<PublishedItem> {
    return this.request("POST", `/api/user/projects/${projectId}/publish`, {
      body: { artifactId, category },
    });
  }

  async unpublish(projectId: number): Promise<any> {
    return this.request("DELETE", `/api/user/projects/${projectId}/publish`);
  }

  async listMyPublished(): Promise<PublishedItem[]> {
    return (await this.request<PublishedItem[]>("GET", "/api/user/me/published")) || [];
  }

  // ---- 产物 ----

  /**
   * 上传源码并触发构建：POST /api/agent/artifacts。
   * 注意：构建失败也返回 201，需要检查返回的 status === "SUCCESS"。
   */
  async createArtifact({ projectId, files, title, entry }: { projectId?: number | null; files: ProjectFile[]; title?: string; entry?: string }): Promise<Artifact> {
    const body: Record<string, unknown> = { files, title: title || "maker-cli" };
    if (projectId !== undefined && projectId !== null) body.project_id = projectId;
    if (entry) body.entry = entry;
    return this.request("POST", "/api/agent/artifacts", { body, timeoutMs: 180_000 });
  }

  async latestArtifact(projectId: number): Promise<Artifact> {
    return this.request("GET", "/api/agent/artifacts/latest", { query: { project_id: projectId } });
  }

  async getArtifact(artifactId: number): Promise<Artifact> {
    return this.request("GET", `/api/agent/artifacts/${artifactId}`);
  }

  async listArtifacts(projectId: number, limit = 20): Promise<Artifact[]> {
    return (await this.request<Artifact[]>("GET", "/api/agent/artifacts", { query: { project_id: projectId, limit } })) || [];
  }

  async listVersions(projectId: number): Promise<any[]> {
    return (await this.request<any[]>("GET", `/api/agent/artifacts/${projectId}/versions`)) || [];
  }
}
