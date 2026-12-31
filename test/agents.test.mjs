// 智能体规则文件生成：AGENTS.md 恒写、约束数值来自 manifest、原生规则文件按 ide 落点、幂等覆盖。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { AGENTS_FILE, agentRuleFiles, writeAgentRules } from "../dist/devkit/agents.js";
import { CONSTRAINT_MANIFEST } from "../dist/devkit/constraints.js";
import { makeTempDir, removeDir } from "./helpers.mjs";

test("agentRuleFiles：AGENTS.md 恒写，约束数值来自 manifest，不手写第二份", () => {
  const [agents] = agentRuleFiles({ projectName: "demo" });
  assert.equal(agents.ide, "*");
  assert.equal(agents.file, "AGENTS.md");
  assert.match(agents.content, /^# Craft AI Game 开发规则/);
  assert.match(agents.content, new RegExp(`文件数 ≤ ${CONSTRAINT_MANIFEST.maxFiles}`));
  assert.match(agents.content, /src\/main\.ts/);
  assert.match(agents.content, /只允许 `three`/);
  assert.match(agents.content, /maker validate/);
  assert.match(agents.content, /maker publish/);
  assert.match(agents.content, /不要把任何凭证、令牌写进工程文件/);
  assert.match(agents.content, /# Craft AI Game 开发规则（demo）/);
});

test("agentRuleFiles：claude/gemini/copilot/cursor/trae/windsurf/codebuddy 有原生规则文件，其它 ide 只落 AGENTS.md", () => {
  const all = agentRuleFiles({ ides: ["claude", "gemini", "copilot", "cursor", "trae", "windsurf", "codebuddy"] });
  const byFile = Object.fromEntries(all.map((f) => [f.file.replace(/\\/g, "/"), f.ide]));
  assert.equal(byFile["AGENTS.md"], "*");
  assert.equal(byFile["CLAUDE.md"], "claude");
  assert.equal(byFile["GEMINI.md"], "gemini");
  assert.equal(byFile[".github/copilot-instructions.md"], "copilot");
  assert.equal(byFile[".cursor/rules/craft-ai-game.mdc"], "cursor");
  assert.equal(byFile[".trae/rules/project_rules.md"], "trae");
  assert.equal(byFile[".windsurf/rules/craft-ai-game.md"], "windsurf");
  assert.equal(byFile[".codebuddy/rules/craft-ai-game.md"], "codebuddy");
  // cursor 的 mdc 带 alwaysApply frontmatter
  const mdc = all.find((f) => f.file.endsWith(".mdc"));
  assert.match(mdc.content, /^---\ndescription: .+\nglobs:\nalwaysApply: true\n---\n/);
  // 未接入的智能体（codex / opencode / zcode / kimi 等只读 AGENTS.md）不生成额外文件
  assert.equal(agentRuleFiles({ ides: ["codex", "opencode", "zcode", "kimi", "workbuddy", "deepseek"] }).length, 1);
});

test("writeAgentRules：created → unchanged，更新后报 updated；文件确实落在工程根", () => {
  const dir = makeTempDir("maker-agents-");
  try {
    const r1 = writeAgentRules(dir, { ides: ["cursor", "claude"], projectName: "我的小游戏" });
    const files = r1.written.map((w) => w.file.replace(/\\/g, "/")).sort();
    assert.deepEqual(files, [".cursor/rules/craft-ai-game.mdc", "AGENTS.md", "CLAUDE.md"]);
    assert.ok(r1.written.every((w) => w.action === "created"));
    assert.ok(fs.existsSync(path.join(dir, "AGENTS.md")));
    assert.ok(fs.existsSync(path.join(dir, ".cursor", "rules", "craft-ai-game.mdc")));

    const r2 = writeAgentRules(dir, { ides: ["cursor", "claude"], projectName: "我的小游戏" });
    assert.ok(r2.written.every((w) => w.action === "unchanged"));

    // 改内容再写：updated（生成物始终覆盖）
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "手改过的内容", "utf8");
    const r3 = writeAgentRules(dir, { ides: ["cursor", "claude"], projectName: "我的小游戏" });
    const agents = r3.written.find((w) => w.file === "AGENTS.md");
    assert.equal(agents.action, "updated");
    assert.match(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8"), /^# Craft AI Game 开发规则/);
  } finally {
    removeDir(dir);
  }
});
