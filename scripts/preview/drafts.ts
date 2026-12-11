// 미리 보기 가짜 자료실 자료(J1-3): <dataDir>/drafts/<id>/meta.json + v<n>/<파일> — core DraftStore 가 읽는 꼴 그대로(apps/core/src/drafts.ts).
// 그림은 손으로 짠 SVG, 견본 페이지는 HTML 한 장. 사람·사업장 이름은 지어낸 것만.
import fs from "node:fs";
import path from "node:path";

const PAPER = "#F5F2EA";
const INK = "#1B1915";
const INK3 = "#6E685D";
const RULE = "#DDD7C9";
const SEAL = "#B4391E";

/** 폰 화면 한 장 꼴 SVG: 제호 + 줄들 */
function phoneSvg(title: string, rows: [string, string][], accent = 1): string {
  const lines = rows
    .map(([t, r], i) => {
      const y = 250 + i * 64;
      return `<text x="40" y="${y}" font-family="serif" font-size="20" fill="${i === accent ? SEAL : INK}">${t}</text><text x="350" y="${y}" text-anchor="end" font-family="sans-serif" font-size="15" fill="${INK3}">${r}</text><line x1="40" x2="350" y1="${y + 24}" y2="${y + 24}" stroke="${RULE}"/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="780" viewBox="0 0 390 780"><rect width="390" height="780" fill="${PAPER}"/><text x="40" y="90" font-family="sans-serif" font-size="12" letter-spacing="2" fill="${INK3}">2026 · 수요일</text><text x="40" y="160" font-family="serif" font-size="64" fill="${INK}">${title}</text><line x1="40" x2="350" y1="190" y2="190" stroke="${INK}" stroke-width="2"/>${lines}<circle cx="350" cy="84" r="6" fill="${SEAL}"/></svg>`;
}

function gridSvg(): string {
  const cells = Array.from({ length: 9 }, (_, i) => {
    const x = 24 + (i % 3) * 116;
    const y = 140 + Math.floor(i / 3) * 116;
    const shade = ["#D9CFBC", "#C9BBA2", "#E4DCCB", "#BFB096", "#D3C7B0", "#E8E1D3", "#CDBFA6", "#DED4C1", "#C4B59B"][i];
    return `<rect x="${x}" y="${y}" width="108" height="108" rx="4" fill="${shade}"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="520" viewBox="0 0 390 520"><rect width="390" height="520" fill="${PAPER}"/><text x="24" y="70" font-family="serif" font-size="30" fill="${INK}">모임 사진첩</text><text x="24" y="104" font-family="sans-serif" font-size="14" fill="${INK3}">11월 둘째 주 · 사진 36장</text>${cells}</svg>`;
}

const MOTION_HTML = `<!doctype html><meta charset="utf-8"><title>오늘 화면 움직임 견본</title>
<style>body{margin:0;background:${PAPER};color:${INK};font:16px/26px system-ui;padding:40px}h1{font:600 34px/42px serif;margin:0 0 24px}
li{list-style:none;padding:16px 0;border-bottom:1px solid ${RULE};opacity:0;transform:translateY(12px);animation:rise .44s cubic-bezier(.16,1,.3,1) forwards}
li:nth-child(2){animation-delay:.03s}li:nth-child(3){animation-delay:.06s}li:nth-child(4){animation-delay:.09s}@keyframes rise{to{opacity:1;transform:none}}</style>
<h1>줄이 들어오는 순간</h1><ul style="padding:0"><li>09:00 스탠드업</li><li>11:00 기록 화면 시안 고르기</li><li>14:30 치과</li><li>19:00 저녁 달리기 5km</li></ul>`;

interface Plan {
  id: string;
  title: string;
  desc: string | null;
  from: string;
  project: string;
  sessions: string[];
  /** 판마다 [메모, 파일들, 몇 시간 전] */
  versions: [string | null, [string, string][], number][];
}

export function writePreviewDrafts(dataDir: string, base: number, sess: { otto1: string; otto2: string; crew1: string }): number {
  const root = path.join(dataDir, "drafts");
  fs.rmSync(root, { recursive: true, force: true });
  const timeline = phoneSvg("12.9", [
    ["09:00 스탠드업", "30분"],
    ["점심 김치찌개", "12,000"],
    ["5km 달리기", "32분"],
    ["읽은 것 120–164쪽", "책"],
  ]);
  const cards = phoneSvg("기록", [
    ["돈", "41,500"],
    ["몸", "5km"],
    ["먹은 것", "3끼"],
    ["글", "2편"],
  ], 0);
  const plans: Plan[] = [
    {
      id: "pvtimeline01",
      title: "기록 화면 — 하루 타임라인 시안",
      desc: "날짜로 꿰인 장부 한 권. 줄마다 시각 · 결 점 · 내용.",
      from: "기록 화면 시안",
      project: "otto-ui",
      sessions: [sess.otto1],
      versions: [
        [null, [["timeline.svg", phoneSvg("12.9", [["09:00 스탠드업", "30분"], ["점심", "12,000"]])]], 5],
        ["줄 높이를 52로, 금액을 오른쪽 숫자 칸으로", [["timeline.svg", timeline], ["timeline-motion.html", MOTION_HTML]], 1],
      ],
    },
    {
      id: "pvcards00002",
      title: "기록 화면 — 앱별 묶음 시안",
      desc: "가계부·몸·먹은 것을 묶음으로, 묶음마다 대표 숫자 하나.",
      from: "기록 화면 시안",
      project: "otto-ui",
      sessions: [sess.otto1],
      versions: [[null, [["cards.svg", cards]], 2]],
    },
    {
      id: "pvmotion0003",
      title: "오늘 화면 움직임 견본",
      desc: "rise 440ms, 줄마다 30ms 차.",
      from: "오늘 화면 움직임",
      project: "otto-ui",
      sessions: [sess.otto2],
      versions: [[null, [["motion.html", MOTION_HTML]], 0.5]],
    },
    {
      id: "pvalbum00004",
      title: "모임 사진첩 격자",
      desc: "세 칸 격자, 누르면 크게.",
      from: "사진첩 칸",
      project: "run-crew",
      sessions: [sess.crew1],
      versions: [[null, [["album.svg", gridSvg()]], 3]],
    },
  ];
  for (const p of plans) {
    const dir = path.join(root, p.id);
    const versions = p.versions.map(([note, files, hours], i) => {
      const vdir = path.join(dir, `v${i + 1}`);
      fs.mkdirSync(vdir, { recursive: true });
      return {
        n: i + 1,
        at: new Date(base - hours * 3600_000).toISOString(),
        note,
        files: files.map(([name, body]) => {
          fs.writeFileSync(path.join(vdir, name), body);
          const ext = path.extname(name).slice(1);
          return { name, size: Buffer.byteLength(body), type: ext === "svg" ? "image/svg+xml" : "text/html; charset=utf-8" };
        }),
      };
    });
    const meta = { id: p.id, title: p.title, desc: p.desc, from: p.from, project: p.project, sessions: p.sessions, createdAt: versions[0]!.at, updatedAt: versions.at(-1)!.at, versions };
    fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta, null, 1));
  }
  return plans.length;
}
