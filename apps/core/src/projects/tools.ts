// 프로젝트 도구(U20): 레지스트리 묶음 "projects"(project_list·project_create)와 cc 묶음에 붙는 cc_projects(모모 cc/tools 의 프로젝트 도구).
// i18n-ignore-file — MCP 도구 설명·결과 글(모델이 읽음, 웹은 도구 결과를 그리지 않음 — 답 언어는 withAnswerLanguage). 오류 글은 ProjectError(t())
// - project_list·cc_projects 는 읽기(read) — 바로.
// - project_create 는 OTTO 자신의 자료(프로젝트 표)라 direct — 승인 카드 없이 만들고 감사 로그(actor agent)를 남긴다.
//   바깥(세션·저장소)을 건드리지 않고, 사용자가 방에서 고치거나 보관할 수 있어서(docs/open-items.md U20).
//   다만 이미 다른 프로젝트에 붙은 저장소는 옮기지 않고 알려 주기만 한다(옮기기는 다른 프로젝트를 바꾸고 보관까지 하므로 사용자 몫 — 방·API).
import { z } from "zod";
import { fail, ottoTool, text, type OttoTool } from "../agent/registry.ts";
import { formatProjects, ProjectError, type ProjectsService, type ProjectView } from "./service.ts";

export const PROJECTS_GROUP = "projects";

export const PROJECTS_GUIDE = [
  "사용자의 일은 프로젝트 단위예요(회사·개인 구분 없음). 프로젝트는 코드 세션의 저장소·herdr 워크스페이스에서 저절로 생기고, 사용자나 OTTO 가 직접 만들 수도 있어요.",
  "project_list 로 프로젝트·승인 기다리는 세션·요약을 보고, 새 일 묶음이 필요하면 project_create 로 만들어요(같은 이름이 있으면 만들지 말고 그것을 써요). 세션별 진행은 cc_projects 가 더 자세해요.",
].join(" ");

const STATE_KO: Record<string, string> = { working: "작업 중", waiting_input: "입력 대기", needs_attention: "승인 기다림", done: "완료", error: "오류", ended: "끝남" };

function line(p: ProjectView): string {
  const bits = [p.approvals ? `승인 기다림 ${p.approvals}` : "", p.folded ? "24시간 조용" : "", `종류 ${p.kind}`, p.repos.length ? `저장소 ${p.repos.map((r) => `${r.host}:${r.path}`).join(", ")}` : "저장소 없음"].filter(Boolean);
  const head = `- ${p.name} (id: ${p.id}) — ${bits.join(" · ")}`;
  const sum = p.summary ? p.summary.lines.map((l) => `  요약: ${l}`) : [];
  const turns = p.sessions.filter((s) => s.state === "needs_attention").map((s) => `  승인 기다림: ${s.name} [${STATE_KO[s.state] ?? s.state}] — host: ${s.host}, session_id: ${s.sessionId}`);
  return [head, ...sum, ...turns].join("\n");
}

/** 묶음 "projects" 의 도구들 */
export function projectTools(projects: ProjectsService): OttoTool[] {
  return [
    ottoTool({
      kind: "read",
      name: "project_list",
      description: "사용자의 프로젝트 목록(보관 안 한 것): 이름·id·종류·저장소·요약(CURRENT.md 「## 요약」)·승인 기다리는 세션. 최근 활동 순. 30일 넘게 조용한 프로젝트는 끝에 이름만, include_archived 면 보관한 것도 이름만.",
      input: { include_archived: z.boolean().optional().describe("보관한 프로젝트 이름도 볼지(기본 false)") },
      run: async ({ include_archived }) => {
        const b = await projects.list({ archived: !!include_archived });
        const out: string[] = b.projects.length ? b.projects.map(line) : ["(프로젝트 없음)"];
        if (b.quietOver30d.length) out.push(`30일 넘게 조용: ${b.quietOver30d.map((p) => `${p.name}(id: ${p.id})`).join(", ")}`);
        if (b.archived?.length) out.push(`보관함: ${b.archived.map((p) => `${p.name}(id: ${p.id})`).join(", ")}`);
        return text(out.join("\n"));
      },
    }),
    ottoTool({
      kind: "direct",
      name: "project_create",
      description: "프로젝트를 직접 만든다(kind=manual, 승인 카드 없음 — 사용자가 방에서 고치거나 보관할 수 있다). 같은 이름의 프로젝트가 이미 있으면 만들지 않고 그것을 알려 준다. repos 는 붙일 저장소(host·절대 경로) — 이미 다른 프로젝트에 붙은 저장소는 옮기지 않고 건너뛰며 어느 프로젝트에 있는지 알려 준다(옮기기는 사용자가 방에서).",
      input: {
        name: z.string().min(1).max(80).describe("프로젝트 이름"),
        repos: z
          .array(z.object({ host: z.string().min(1).describe("호스트 이름(cc_list_folders)"), path: z.string().min(1).describe("저장소 맨 위 폴더 절대 경로") }))
          .max(10)
          .optional()
          .describe("붙일 저장소들"),
      },
      run: async ({ name, repos }) => {
        const same = projects.find(name);
        if (same && !same.archived_at) return text(`이미 있는 프로젝트예요: ${same.name}(id: ${same.id}) — 새로 만들지 않았어요.`);
        try {
          const taken = (repos ?? []).flatMap((r) => {
            const owner = projects.repoOwner(r.host, r.path);
            return owner ? [`${r.host}:${r.path} → ${owner.name}(id: ${owner.id})`] : [];
          });
          const p = projects.create({ name, repos: repos ?? [], by: "otto", keepOwned: true });
          const added = projects.repos(p.id).length;
          const tail = taken.length ? ` 이미 다른 프로젝트에 붙은 저장소는 옮기지 않았어요(사용자가 방에서 옮길 수 있어요): ${taken.join(", ")}.` : "";
          return text(`프로젝트를 만들었어요: ${p.name}(id: ${p.id})${added ? `, 저장소 ${added}개 붙임` : ""}.${tail}`);
        } catch (e) {
          if (e instanceof ProjectError) return fail(e.message);
          throw e;
        }
      },
    }),
  ];
}

/** cc 묶음(claude_code)에 붙는 cc_projects — 모모 cc/tools 의 프로젝트별 진행 도구를 새 프로젝트 서비스로 */
export function ccProjectsTool(projects: ProjectsService): OttoTool {
  return ottoTool({
    kind: "read",
    name: "cc_projects",
    description:
      "프로젝트별 진행을 본다(읽기만, 승인 카드 없음): 프로젝트 이름·상태별 세션 수(승인 기다림·작업 중·입력 대기·끝남)·폴더·진행 한 줄(CURRENT.md 「## 진행 중」 첫 항목, 없으면 마지막 요청)·세션(host·session_id). 최근 24시간 안에 움직인 것만. 프로젝트 진행을 물으면 먼저 이것을 쓴다.",
    input: {},
    run: async () => text(formatProjects((await projects.list()).projects)),
  });
}
