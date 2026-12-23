// LIVE 「흐름」 하루(O-92): 들어온 것 + 한 시간 한 문장 + 손이 필요한 것. 세션의 질문·승인 카드는 웹이 이미 실시간으로 들고 있어 거기서 더한다.
import { dayBounds, localDay } from "@otto/shared/tz";
import type { CandidateStore } from "../candidates/store.ts";
import type { InsightsService } from "../insights.ts";
import type { NotifyReadService } from "../phone-notify/reads.ts";
import { QUESTION_DAYS } from "../phone-notify/reads.ts";
import type { Repo } from "../db/repo.ts";
import type { LiveHours } from "./hours.ts";
import { liveItems, type LiveItem } from "./items.ts";

export const LIVE_DAYS = 30;

/** 손이 필요한 것: question = 알림이 나에게 물음(「확인」으로 닫음), candidate = 알림에서 나온 할 일·약속 후보(넣기·버리기) */
export interface LiveNeed {
  type: "question" | "candidate";
  id: number;
  at: string;
  who: string;
  text: string;
}
export interface LiveDay {
  date: string;
  prev: string | null;
  next: string | null;
  items: LiveItem[];
  hours: { h: number; text: string }[];
  writing: boolean;
  needs: LiveNeed[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export class LiveService {
  private readonly d: {
    repo: Repo;
    insights: () => InsightsService | undefined;
    reads: () => NotifyReadService | undefined;
    candidates: () => CandidateStore | undefined;
    hours: LiveHours;
    now: () => number;
  };
  constructor(d: LiveService["d"]) {
    this.d = d;
  }

  /** 그날(없으면 오늘). 날짜 꼴이 아니거나 앞날·보관 밖이면 null */
  day(date?: string): LiveDay | null {
    const now = this.d.now();
    const today = localDay(now);
    const min = localDay(now - LIVE_DAYS * DAY_MS);
    const day = date ?? today;
    if (!DAY.test(day) || Number.isNaN(Date.parse(day)) || day > today || day < min) return null;
    const items = liveItems(this.d.repo.db, day, this.d.insights()?.day(day)?.talks ?? []);
    const start = dayBounds(day)[0];
    const prev = localDay(start - DAY_MS / 2);
    return {
      date: day,
      prev: prev >= min ? prev : null,
      next: day < today ? localDay(dayBounds(day)[1] + DAY_MS / 2) : null,
      items,
      ...this.d.hours.view(day, items),
      needs: day === today ? this.needs(now) : [],
    };
  }

  private needs(now: number): LiveNeed[] {
    const out: LiveNeed[] = (this.d.reads()?.openQuestions() ?? []).map((q) => ({ type: "question", id: q.id, at: q.at, who: [q.room, q.sender].filter(Boolean).join(" · "), text: q.text }));
    const from = new Date(now - QUESTION_DAYS * DAY_MS).toISOString();
    const src = this.d.repo.db.prepare("SELECT p.app, p.received_at, m.name FROM phone_notifications p LEFT JOIN notify_reads r ON r.notification_id = p.id LEFT JOIN notify_rooms m ON m.id = r.room_id WHERE p.id = ? AND p.received_at >= ?");
    for (const c of this.d.candidates()?.list({ status: "pending" }) ?? []) {
      const m = /^notify:(\d+)$/.exec(c.talkRef ?? "");
      const n = m ? (src.get(Number(m[1]), from) as { app: string; received_at: string; name: string | null } | undefined) : undefined;
      if (n) out.push({ type: "candidate", id: c.id, at: n.received_at, who: n.name || n.app, text: c.text });
    }
    return out.sort((a, b) => (a.at < b.at ? 1 : -1));
  }
}
