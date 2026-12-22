// MCP 六个标准工具的纯函数实现（不依赖 MCP 传输层，方便单测直接调用）。
import { getStatus, listProjects, pullProject, validateProject, publishProject, getDevkitInfo, installDevkitTo } from "../core/service.js";
import { loadBinding, saveBinding } from "../core/binding.js";
import path from "node:path";

const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }], structuredContent: data });

const fail = (message: string, extra: Record<string, unknown> = {}) => {
  const data = { ok: false, error: message, ...extra };
  return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }], structuredContent: data };
};

export async function toolListProjects(args: any = {}) {
  try {
    const projects = await listProjects({ apiBase: args.api_base });
    return ok({ ok: true, count: projects.length, projects });
  } catch (err: any) {
    return fail(err.message, { code: err.code || err.name });
  }
}

export async function toolPullProject(args: any = {}) {
  try {
    const targetDir = path.resolve(args.target_dir || process.cwd());
    let projectId = args.project_id;
    if (projectId === undefined || projectId === null) {
      const binding = loadBinding(targetDir);
      projectId = binding?.projectId;
    }
    if (!projectId) return fail("缺少 project_id：请传 project_id，或先在该目录执行 maker pull / maker init 完成绑定");
    const res = await pullProject({ projectId, targetDir, apiBase: args.api_base });
    return ok(res);
  } catch (err: any) {
    return fail(err.message, { code: err.code || err.name });
  }
}

export async function toolGetDevkit(args: any = {}) {
  try {
    const targetDir = args.target_dir ? path.resolve(args.target_dir) : null;
    const info = getDevkitInfo({ targetDir });
    let install = null;
    // 只有显式要求落盘时才写文件：MCP 默认只读，查询不会动用户工程
    if (args.install === true && targetDir) {
      install = installDevkitTo(targetDir, { force: args.force === true });
    }
    return ok({ ok: true, ...info, install });
  } catch (err: any) {
    return fail(err.message, { code: err.code || err.name });
  }
}

export async function toolValidateArtifact(args: any = {}) {
  try {
    const targetDir = path.resolve(args.target_dir || process.cwd());
    const res = await validateProject({ targetDir, entry: args.entry, compile: args.compile !== false });
    return res.ok ? ok(res) : { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ ...res, ok: false }, null, 2) }], structuredContent: res };
  } catch (err: any) {
    return fail(err.message, { code: err.code || err.name });
  }
}

export async function toolPublishProject(args: any = {}) {
  try {
    const targetDir = path.resolve(args.target_dir || process.cwd());
    const res = await publishProject({
      projectId: args.project_id,
      targetDir,
      apiBase: args.api_base,
      category: args.category,
      title: args.title,
      entry: args.entry,
    });
    return res.ok
      ? ok(res)
      : { isError: true, content: [{ type: "text" as const, text: JSON.stringify(res, null, 2) }], structuredContent: res };
  } catch (err: any) {
    return fail(err.message, { code: err.code || err.name });
  }
}

export async function toolGetStatus(args: any = {}) {
  try {
    const targetDir = path.resolve(args.target_dir || process.cwd());
    const res = await getStatus({ targetDir, apiBase: args.api_base, projectId: args.project_id });
    return ok(res);
  } catch (err: any) {
    return fail(err.message, { code: err.code || err.name });
  }
}

/** 绑定记录（工具级辅助，非独立工具）：让 MCP 知道当前目录绑的是哪个项目。 */
export { loadBinding, saveBinding };
