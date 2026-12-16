// The demo's data: the recording, moved to today, kept in this browser so a visitor's changes last the day.
import { addDays, daysBetween, evergreenSessions, formatDate, localDate, nextCallStart, parseClock, weekday, zoneOffset } from "@shared";
import recording from "./fixtures.json";

export type Any = any; // eslint-disable-line -- the recording has every answer of the API in it
export const TZ = "America/New_York";
const KEY = "freedom-demo";
export const today = () => localDate(new Date(), TZ);
export const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
export const uid = () => crypto.randomUUID();
export const copyOf = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
/** The Monday of a day's week. */
const monday = (d: string) => addDays(d, -((weekday(d) + 6) % 7));

/** The recording with every date moved by the days that passed since, at the same time of day in New York. */
function fresh(): Record<string, Any> {
  const now = new Date();
  const shift = daysBetween(localDate(new Date(recording.capturedAt), TZ), today());
  const offsets = new Map<string, number>();
  const off = (d: Date) => {
    const k = d.toISOString().slice(0, 13);
    if (!offsets.has(k)) offsets.set(k, zoneOffset(TZ, d));
    return offsets.get(k)!;
  };
  const moved = (s: string) => {
    const from = new Date(s), to = new Date(from.getTime() + shift * 86_400_000);
    return new Date(to.getTime() + (off(from) - off(to))).toISOString();
  };
  const nextMonth = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(`${addDays(`${today().slice(0, 7)}-28`, 5)}T12:00:00Z`));
  const text = JSON.stringify(recording)
    .replace(/"(\d{4}-\d\d-\d\dT[\d:.]+Z)"/g, (_, s: string) => `"${moved(s)}"`)
    .replace(/"(\d{4}-\d\d-\d\d)"/g, (_, s: string) => `"${addDays(s, shift)}"`)
    .replace(/Session: (\w{3} \d{1,2}, \d{4})/g, (_, s: string) => `Session: ${formatDate(addDays(new Date(`${s} 12:00 UTC`).toISOString().slice(0, 10), shift), "medium")}`)
    .replace(/\bJanuary\b/g, nextMonth) // the sample member's next group starts next month
    .replace(/© \d{4}/g, `© ${now.getFullYear()}`);
  const f = JSON.parse(text) as Record<string, Any>;

  // What follows the calendar rather than the days that passed.
  const t = today();
  for (const d of f["/api/dashboard"].leads.byDay) d.day = formatDate(d.date, "short");
  f["/api/credits"].resetsOn = `${addDays(`${t.slice(0, 7)}-28`, 5).slice(0, 7)}-01T00:00:00.000Z`;
  const c = f["/api/community"];
  c.thisWeek = monday(t);
  c.checkIns.forEach((x: Any, i: number) => { x.week = addDays(c.thisWeek, -7 * (i + 1)); });
  if (c.pod.summary) c.pod.summary.week = addDays(c.thisWeek, -7);
  // The launch weekend is the last whole one before the page went live.
  const live = addDays(localDate(new Date(f["/api/dashboard"].liveAt), TZ), -2);
  const friday = addDays(live, -((weekday(live) + 2) % 7));
  c.pod.launchWeek = friday;
  f["/api/me"].workspace.launchStartsOn = friday;
  f["/api/community/challenges"].leaderboard.month = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: TZ }).format(now);
  const call = f["/api/community/live"].podCall;
  Object.assign(call.next, callTimes(call));
  // The next focus session always starts soon, so there is a room to look at.
  const soon = new Date(Math.ceil((Date.now() + 10 * 60_000) / 300_000) * 300_000).toISOString();
  const mate = f["/api/community/goalmates"].upcoming[0];
  mate.startsAt = soon;
  f[`/api/community/goalmates/${mate.id}`].session.startsAt = soon;
  for (const w of f["/api/webinars"].webinars) if (w.kind === "evergreen") {
    w.sessions = evergreenSessions(w.weekday, w.time, TZ, now).map((d) => d.toISOString());
    f[`/api/webinars/${w.id}`].webinar.sessions = w.sessions;
  }
  return f;
}

export function callTimes(call: { weekday: number; time: string; minutes: number }) {
  const start = nextCallStart({ weekday: call.weekday, time: parseClock(call.time)!, minutes: call.minutes }, TZ, new Date());
  return { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + call.minutes * 60_000).toISOString(), joinOpensAt: new Date(start.getTime() - 15 * 60_000).toISOString(), minutes: call.minutes };
}

declare const __DEMO_BUILD__: string;
type Saved = { build: string; day: string; signedIn: boolean; f: Record<string, Any>; files: Record<string, string>; learn: Any };
const blank = (): Saved => ({ build: __DEMO_BUILD__, day: today(), signedIn: true, f: fresh(), files: {}, learn: { joined: [], done: {} } });

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    if (s && s.build === __DEMO_BUILD__ && s.day === today()) return s;
  } catch { /* a full or blocked storage: start over */ }
  return blank();
}

export const S: Saved = load();

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch { /* full (big pictures): the changes last until this tab closes */ }
}

export function reset() {
  localStorage.removeItem(KEY);
  location.hash = "#/";
  location.reload();
}
