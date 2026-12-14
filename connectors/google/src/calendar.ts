// Google Calendar v3 — https://developers.google.com/workspace/calendar/api/v3/reference
// i18n-ignore-file — 일정 한 줄(describeEvent)은 읽기 도구 결과 — 모델이 읽는 글. 지시문 정책(decisions O-51 ②-2a)대로 한국어 그대로, 모델이 주인 언어로 옮겨 말한다(O-51 ②-2b).
import type { GoogleApi } from "./http.ts";
import { calendarTimeZone, formatEventRange, type EventTimeField } from "./text.ts";

const BASE = "https://www.googleapis.com/calendar/v3";
const enc = encodeURIComponent;

export interface CalendarEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  start?: EventTimeField;
  end?: EventTimeField;
  attendees?: { email: string; responseStatus?: string; self?: boolean }[];
  organizer?: { email?: string; self?: boolean };
}

export interface EventInput {
  summary?: string;
  description?: string;
  location?: string;
  start?: { date: string } | { dateTime: string; timeZone: string };
  end?: { date: string } | { dateTime: string; timeZone: string };
  attendees?: { email: string }[];
}

export function listCalendars(api: GoogleApi) {
  return api.get<{ items?: { id: string; summary: string; primary?: boolean; accessRole: string }[] }>(
    `${BASE}/users/me/calendarList`,
  );
}

export function listEvents(api: GoogleApi, p: { calendarId: string; timeMin: string; timeMax: string; q?: string | undefined; max: number }) {
  return api.get<{ items?: CalendarEvent[] }>(`${BASE}/calendars/${enc(p.calendarId)}/events`, {
    query: { timeMin: p.timeMin, timeMax: p.timeMax, q: p.q, maxResults: p.max, singleEvents: true, orderBy: "startTime", timeZone: calendarTimeZone() },
  });
}

export function getEvent(api: GoogleApi, calendarId: string, eventId: string) {
  return api.get<CalendarEvent>(`${BASE}/calendars/${enc(calendarId)}/events/${enc(eventId)}`);
}

/** 참석자가 있으면 초대 메일을 보낸다(승인 카드에 그렇게 적는다). */
export function insertEvent(api: GoogleApi, calendarId: string, body: EventInput) {
  return api.request<CalendarEvent>("POST", `${BASE}/calendars/${enc(calendarId)}/events`, {
    query: { sendUpdates: body.attendees?.length ? "all" : "none" },
    json: body,
  });
}

export function patchEvent(api: GoogleApi, calendarId: string, eventId: string, body: EventInput, notify: boolean) {
  return api.request<CalendarEvent>("PATCH", `${BASE}/calendars/${enc(calendarId)}/events/${enc(eventId)}`, {
    query: { sendUpdates: notify ? "all" : "none" },
    json: body,
  });
}

export function deleteEvent(api: GoogleApi, calendarId: string, eventId: string, notify: boolean) {
  return api.request<void>("DELETE", `${BASE}/calendars/${enc(calendarId)}/events/${enc(eventId)}`, {
    query: { sendUpdates: notify ? "all" : "none" },
  });
}

export function describeEvent(e: CalendarEvent): string {
  const lines = [`${formatEventRange(e.start, e.end)}  ${e.summary || "(제목 없음)"}`];
  if (e.location) lines.push(`  장소: ${e.location}`);
  const others = e.attendees?.filter((a) => !a.self) ?? [];
  if (others.length) lines.push(`  참석자: ${others.map((a) => a.email).join(", ")}`);
  if (e.description) lines.push(`  메모: ${e.description.replace(/\s+/g, " ").slice(0, 200)}`);
  lines.push(`  id: ${e.id}`);
  return lines.join("\n");
}

export const hasGuests = (e: CalendarEvent) => (e.attendees ?? []).some((a) => !a.self);
