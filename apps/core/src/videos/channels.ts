// 「영상 글」 구독 채널 설정(2026-11-10 아카디브에서 옮김 — 아카디브 settings.json channels).
// data/videos/channels.json 에 둔다. 처음 켤 때 파일이 없으면 아카디브 settings.json 을 읽어 가져온다(아카디브 쪽은 읽기만).
// 일정 규칙은 아카디브 settings._slots 그대로: every(분)가 있으면 하루 0시부터 every 분마다, 없으면 times(HH:MM). days 는 0=월 … 6=일.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { t as tr } from "../i18n.ts";

export const VIDEO_MODES = ["subtitle", "video", "auto"] as const;
export type VideoMode = (typeof VIDEO_MODES)[number];

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const Channel = z.object({
  /** "youtube:<핸들>" — 아카디브 id 그대로(글 폴더는 name) */
  id: z.string().min(1).max(120),
  name: z.string().trim().min(1).max(40),
  /** @ 뒤 핸들 또는 UC… 채널 ID */
  handle: z.string().trim().min(1).max(100),
  enabled: z.boolean(),
  mode: z.enum(VIDEO_MODES),
  /** 분 단위 간격(있으면 times 대신) */
  every: z.number().int().min(15).max(1440).nullable(),
  times: z.array(z.string().regex(HHMM)).max(24),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
});
export type Channel = z.infer<typeof Channel>;

export const ChannelFile = z.object({ version: z.literal(1), paused: z.boolean(), channels: z.array(Channel).max(50) });
export type ChannelFile = z.infer<typeof ChannelFile>;

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** 아카디브 settings.json 의 채널 한 줄 → 모모 채널(모르는 값은 기본값으로) */
export function fromAkadiv(raw: unknown): Channel | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if ((r.source ?? "youtube") !== "youtube" || typeof r.handle !== "string" || typeof r.name !== "string") return null;
  const every = typeof r.every === "number" && r.every >= 15 ? Math.min(1440, Math.round(r.every)) : null;
  const times = Array.isArray(r.times) ? r.times.filter((t): t is string => typeof t === "string" && HHMM.test(t)) : [];
  const days = Array.isArray(r.days) ? [...new Set(r.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : ALL_DAYS;
  const ch = Channel.safeParse({
    id: typeof r.id === "string" ? r.id : `youtube:${r.handle}`,
    name: r.name,
    handle: r.handle,
    enabled: r.enabled !== false,
    mode: VIDEO_MODES.includes(r.mode as VideoMode) ? r.mode : "subtitle",
    every,
    times: every || times.length ? times : ["06:00"],
    days: days.length ? days : ALL_DAYS,
  });
  return ch.success ? ch.data : null;
}

export class ChannelStore {
  private readonly file: string;
  /** 아카디브 settings.json(처음 한 번 가져오기) — 없으면 빈 목록 */
  private readonly akadivSettings: string | undefined;
  constructor(dir: string, akadivSettings?: string) {
    this.file = path.join(dir, "channels.json");
    this.akadivSettings = akadivSettings;
  }

  /** 파일이 없으면 아카디브에서 가져와 쓴다. 돌려주는 값: 가져온 채널 수(이미 있으면 null) */
  init(): number | null {
    if (fs.existsSync(this.file)) return null;
    let channels: Channel[] = [];
    let paused = false;
    if (this.akadivSettings && fs.existsSync(this.akadivSettings)) {
      const raw = JSON.parse(fs.readFileSync(this.akadivSettings, "utf8")) as { channels?: unknown[]; paused?: unknown };
      channels = (raw.channels ?? []).map(fromAkadiv).filter((c): c is Channel => !!c);
      paused = raw.paused === true;
    }
    this.save({ version: 1, paused, channels });
    return channels.length;
  }

  read(): ChannelFile {
    try {
      const p = ChannelFile.safeParse(JSON.parse(fs.readFileSync(this.file, "utf8")));
      if (p.success) return p.data;
    } catch {
      /* 없으면 빈 설정 */
    }
    return { version: 1, paused: false, channels: [] };
  }

  save(f: ChannelFile): void {
    const ok = ChannelFile.parse(f);
    const ids = ok.channels.map((c) => c.id);
    if (new Set(ids).size !== ids.length) throw new Error(tr("coreWork.workVideoDupChannel"));
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(ok, null, 2) + "\n");
    fs.renameSync(tmp, this.file);
  }
}

// ── 일정 계산(KST 벽시계 — 이 맥 시간대) ─────────────────────────

const dayOf = (d: Date) => (d.getDay() + 6) % 7; // 0=월

function slotsOn(ch: Pick<Channel, "every" | "times" | "days">, day: Date): Date[] {
  if (!ch.days.includes(dayOf(day))) return [];
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  if (ch.every) {
    const out: Date[] = [];
    for (let m = 0; m < 1440; m += ch.every) out.push(new Date(start.getTime() + m * 60_000));
    return out;
  }
  return ch.times.map((t) => {
    const [h, m] = t.split(":").map(Number);
    return new Date(start.getFullYear(), start.getMonth(), start.getDate(), h, m);
  });
}

/** now 이전(포함) 가장 최근 예약 시각(아카디브 latest_slot) */
export function latestSlot(ch: Pick<Channel, "every" | "times" | "days">, now: Date): Date | null {
  for (let back = 0; back < 8; back++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const c = slotsOn(ch, day).filter((s) => s <= now);
    if (c.length) return new Date(Math.max(...c.map((s) => s.getTime())));
  }
  return null;
}

/** now 뒤 첫 예약 시각 */
export function nextSlot(ch: Pick<Channel, "every" | "times" | "days">, now: Date): Date | null {
  for (let fwd = 0; fwd < 8; fwd++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + fwd);
    const c = slotsOn(ch, day).filter((s) => s > now);
    if (c.length) return new Date(Math.min(...c.map((s) => s.getTime())));
  }
  return null;
}
