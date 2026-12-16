// Answers the portal's API in the browser. Reads come from the recorded data; changes are made to that data, with the
// same answers the real API gives. Anything not here says it's for the real app.
import {
  AFFILIATE_DISCLOSURE, AI_SLOTS, EVERGREEN_LABEL, HYBRID_LABEL, PLATFORMS, WEEKDAYS, WEBINAR_KINDS, addDays, brandOf, emailPlainText,
  evergreenSessions, fitDayOffsets, funnelTemplates, goalTimes, parseClock, platformMeta, plainText, richFromPlain,
  sectionLibrary, sequenceDays, socialPostProblems, templatePages, zonedTime,
} from "@shared";
import { spend, write } from "./ai";
import { S, TZ, callTimes, copyOf, iso, today, uid, type Any } from "./data";

export class Refused extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
const bad = (m: string) => new Refused(400, "BAD_REQUEST", m);
const conflict = (m: string) => new Refused(409, "CONFLICT", m);
const gone = (what = "That") => new Refused(404, "NOT_FOUND", `${what} isn't here any more.`);
export const ONLY_REAL = "This is a demo, so that part only works in the real app.";
const demoOnly = () => new Refused(403, "DEMO", ONLY_REAL);

/** An AI answer, streamed as the real one is. */
export class Stream { constructor(readonly text: Any, readonly output: Any, readonly credits: number) {} }
/** A file to download. */
export class Download { constructor(readonly name: string, readonly type: string, readonly body: BlobPart) {} }

const f = S.f;
const DAY = 86_400_000;
const must = <T,>(x: T | undefined | null, what?: string): T => { if (x === undefined || x === null) throw gone(what); return x; };
const removeFrom = (list: Any[], test: (x: Any) => boolean) => { const i = list.findIndex(test); if (i >= 0) list.splice(i, 1); return i >= 0; };
const atLocal = (date: string, time: string) => zonedTime(date, parseClock(time) ?? 540, TZ).toISOString();
const siteUrl = () => f["/api/funnel"].siteUrl as string;
const ok = { ok: true };
const me = () => f["/api/me"];
const you = () => ({ name: me().user.name, initials: initials(me().user.name), you: true });
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const keep = (o: Any, keys: string[]) => Object.fromEntries(Object.entries(o ?? {}).filter(([k, v]) => keys.includes(k) && v !== undefined));
const ai = (template: string, inputs?: Record<string, string>, done?: (out: Any) => Any) => {
  const out = write(template, inputs), credits = spend(template);
  return new Stream(out, done ? done(out) : out, credits);
};

/* ---------- People ---------- */

const people = (): Any[] => f["/api/leads"].leads;
const person = (id: string) => must(people().find((l) => l.id === id), "This person");
const groupsOwn = (): Any[] => f["/api/leads"].groups.filter((g: Any) => !g.automatic);
const isNew = (l: Any) => Date.parse(l.createdAt) > Date.now() - 7 * DAY;
const inGroup = (l: Any, id: string) => (id === "new" ? isNew(l) : l.groups.some((g: Any) => g.id === id));
const groups = () => f["/api/leads"].groups.map((g: Any) => ({ ...g, count: people().filter((l) => inGroup(l, g.id)).length }));
const stages = (): Any[] => f["/api/pipeline/stages"].stages;
const movedAt = () => (f["x:moved"] ??= Object.fromEntries(f["/api/pipeline"].stages.flatMap((s: Any) => s.people.map((p: Any) => [p.id, p.movedAt]))));
const tasks = (): Any[] => (f["x:tasks"] ??= [...f["/api/follow-ups?view=open"].items, ...f["/api/follow-ups?view=done"].items]);

function match(l: Any, q: Any) {
  const text = String(q.q ?? "").trim().toLowerCase();
  if (text && ![l.name, l.email, l.company].some((v) => String(v ?? "").toLowerCase().includes(text))) return false;
  if (q.group && !inGroup(l, q.group)) return false;
  if (q.status && l.status !== q.status) return false;
  if (q.stage && (q.stage === "none" ? l.stage : l.stage?.id !== q.stage)) return false;
  return true;
}
const picked = (sel: Any): Any[] => (sel?.all ? people().filter((l) => match(l, sel.filter ?? {})) : people().filter((l) => (sel?.ids ?? []).includes(l.id)));

function contact(id: string): Any {
  const l = person(id);
  const c = (f[`/api/leads/${id}`] ??= { fields: [], timeline: [{ id: "joined", type: "joined", at: l.createdAt, title: l.source === "manual" ? "Added by you" : `Signed up on your ${l.sourceLabel} page` }], more: false, summary: null, timeZone: TZ });
  const fields = f["/api/leads/fields"].fields.map((x: Any) => ({ id: x.id, name: x.name, type: x.type, value: c.fields.find((y: Any) => y.id === x.id)?.value ?? null }));
  c.fields = fields;
  return { ...c, lead: l, groups: groupsOwn().map((g) => ({ id: g.id, name: g.name })), currency: f["/api/pipeline"].currency, today: today(), followUps: tasks().filter((t) => t.lead.id === id && !t.doneAt).sort(byDue) };
}
const note = (id: string, e: Any) => { contact(id); f[`/api/leads/${id}`].timeline.unshift({ id: `${e.type}:${uid()}`, at: iso(), ...e }); };
const byDue = (a: Any, b: Any) => a.dueOn.localeCompare(b.dueOn);

function newPerson(p: Any) {
  const row = {
    id: uid(), email: p.email.trim().toLowerCase(), name: p.name?.trim() || null, phone: p.phone || null, company: p.company || null, website: p.website || null,
    source: p.source ?? "manual", sourceLabel: p.sourceLabel ?? "Added by you", createdAt: iso(), status: "subscribed", complained: false,
    groups: groupsOwn().filter((g) => (p.groupIds ?? []).includes(g.id)).map((g) => ({ id: g.id, name: g.name })),
    stage: f["/api/pipeline"].autoAdd ? { id: stages()[0].id, name: stages()[0].name } : null, value: null,
  };
  people().unshift(row);
  if (row.stage) movedAt()[row.id] = iso();
  const d = f["/api/dashboard"], day = d.leads.byDay.at(-1);
  d.leads.total++; d.leads.last7Days++; if (day) day.leads++;
  return row;
}
/** A sign-up on the public page (the demo's copy of the member's site). */
export function signUp(email: string, name: string, sourceLabel: string) {
  const known = people().find((l) => l.email === email.trim().toLowerCase());
  if (known) return known;
  const l = newPerson({ email, name, source: "home", sourceLabel });
  started("signed_up", [l]);
  return l;
}

function board() {
  const p = f["/api/pipeline"], t = today();
  const card = (l: Any) => {
    const due = tasks().filter((x) => x.lead.id === l.id && !x.doneAt).sort(byDue)[0];
    return { id: l.id, name: l.name, email: l.email, company: l.company, value: l.value, movedAt: movedAt()[l.id] ?? l.createdAt, due: due ? { on: due.dueOn, late: due.dueOn < t } : null };
  };
  return {
    currency: p.currency, autoAdd: p.autoAdd, today: t,
    stages: stages().map((s) => {
      const in_ = people().filter((l) => l.stage?.id === s.id).map(card).sort((a, b) => b.movedAt.localeCompare(a.movedAt));
      return { ...s, count: in_.length, total: in_.reduce((n, l) => n + (l.value ?? 0), 0), people: in_ };
    }),
  };
}

function followUps(view: string, skip = 0) {
  const t = today(), open = tasks().filter((x) => !x.doneAt).sort(byDue), late = open.filter((x) => x.dueOn < t).length, dueToday = open.filter((x) => x.dueOn === t).length;
  const items = view === "done" ? tasks().filter((x) => x.doneAt).sort((a, b) => b.doneAt.localeCompare(a.doneAt)) : view === "due" ? open.filter((x) => x.dueOn <= t) : open;
  return { today: t, items: items.slice(skip, skip + 50), total: items.length, late, dueToday };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function readCsv(form: FormData) {
  const text = await (form.get("file") as File).text();
  const rows = text.trim().split(/\r?\n/).map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^,;\t]*)(?:[,;\t]|$)/g)].map((m) => m[1]!.replace(/^"|"$/g, "").replace(/""/g, '"').trim()).slice(0, 30));
  const headers = (rows.shift() ?? []).filter((h, i, a) => h || i < a.length - 1);
  const find = (re: RegExp) => { const i = headers.findIndex((h) => re.test(h)); return i < 0 ? undefined : i; };
  const given = form.get("mapping");
  const mapping = given ? JSON.parse(String(given)) : JSON.parse(JSON.stringify({ email: find(/mail/i) ?? 0, name: find(/name/i), group: find(/group|tag/i), phone: find(/phone/i), company: find(/company/i), website: find(/web|site/i) }));
  const at = (r: string[], k: string) => (mapping[k] === undefined ? "" : r[mapping[k]] ?? "");
  const seen = new Set<string>();
  const all = rows.map((r) => ({ email: at(r, "email").toLowerCase(), name: at(r, "name"), group: at(r, "group"), phone: at(r, "phone"), company: at(r, "company"), website: at(r, "website") }));
  const good = all.filter((r) => EMAIL.test(r.email) && !seen.has(r.email) && seen.add(r.email));
  const add = good.filter((r) => !people().some((l) => l.email === r.email));
  const newGroups = [...new Set(good.map((r) => r.group).filter((g) => g && !groupsOwn().some((x) => x.name.toLowerCase() === g.toLowerCase())))];
  const plan = { total: rows.length, added: add.length, existing: good.length - add.length, invalid: rows.length - good.length, suppressed: 0, newGroups, sample: good.slice(0, 5).map((r) => ({ email: r.email, name: r.name, group: r.group })), error: good.length ? null : "We couldn't find any email addresses in that column." };
  return { plan, add, headers, mapping, groupId: form.get("groupId") };
}

/* ---------- Library and emails ---------- */

const assets = (): Any[] => f["/api/assets"].assets;
const asset = (id: string) => must(assets().find((a) => a.id === id) ?? f["x:drafts"]?.[id], "This item");
const context = () => {
  const d = f["/api/profile"].data;
  return { brand: brandOf(d), brandFont: d.brandFont, baseUrl: "", logoUrl: d.brandLogo || null, businessName: me().workspace.name, senderName: me().workspace.senderName, photoUrl: me().user.image, postalAddress: me().workspace.postalAddress, unsubscribeUrl: "{unsubscribe}" };
};
const designText = (a: Any) => (a.email ? emailPlainText(a.email, context()) : a.emails.map((e: Any, i: number) => `## Email ${i + 1}: ${e.subject}\n\n${emailPlainText(e, context())}`).join("\n\n"));

function newAsset(a: Any) {
  const now = iso(), row: Any = { id: uid(), kind: a.kind, title: a.title, body: a.body ?? "", createdAt: now, updatedAt: now, profileVersion: f["/api/profile"].version, versions: [{ id: uid(), label: "Generated", at: now }], ...keep(a, ["email", "emails", "goal"]) };
  if (a.emails) row.dayOffsets = sequenceDays(a.emails.length);
  if (a.email || a.emails) row.body = designText(row);
  S.files[`version:${row.versions[0].id}`] = JSON.stringify(keep(row, ["body", "email", "emails"]));
  assets().unshift(row);
  return row;
}
function editAsset(id: string, p: Any) {
  const a = asset(id);
  Object.assign(a, keep(p, ["title", "body", "email", "emails"]), { updatedAt: iso() });
  if (a.emails) a.dayOffsets = p.dayOffsets ?? fitDayOffsets(a.dayOffsets ?? sequenceDays(a.emails.length), a.emails.length);
  if (a.email || a.emails) a.body = designText(a);
  if (p.regenerated) a.profileVersion = f["/api/profile"].version;
  if (p.versionLabel) {
    const v = { id: uid(), label: p.versionLabel, at: iso() };
    a.versions.push(v);
    S.files[`version:${v.id}`] = JSON.stringify(keep(a, ["body", "email", "emails"]));
  }
  return a;
}

const campaigns = (): Any[] => f["/api/campaigns"].campaigns;
const audienceOf = (a: Any): Any[] => (a.type === "all" ? people() : a.type === "new_leads" ? people().filter(isNew) : a.type === "group" ? people().filter((l) => inGroup(l, a.groupId)) : people().filter((l) => a.leadIds.includes(l.id)));
const audienceLabel = (a: Any) => (a.type === "all" ? "All leads" : a.type === "new_leads" ? "New Leads" : a.type === "group" ? `Group: ${groups().find((g: Any) => g.id === a.groupId)?.name ?? "Group"}` : `${a.leadIds.length} picked ${a.leadIds.length === 1 ? "lead" : "leads"}`);
function triggerLabel(t: Any) {
  const what = t.event === "signed_up" ? `Someone signs up on ${t.funnelId ? f["/api/funnel"].funnel.name : "any funnel"}`
    : t.event === "added_to_group" ? `Someone is added to ${groups().find((g: Any) => g.id === t.groupId)?.name ?? "a group"}`
    : t.event === "moved_to_stage" ? `Someone moves to ${stages().find((s) => s.id === t.stageId)?.name ?? "a stage"}` : "Someone unsubscribes";
  return what + (t.delayDays ? ` · ${t.delayDays} ${t.delayDays === 1 ? "day" : "days"} later` : "");
}
const senderOf = (id: string | null | undefined) => {
  const s = f["/api/email-senders"], x = s.senders.find((y: Any) => y.id === (id === undefined ? s.defaultId : id)) ?? s.senders[0];
  return { id: x.id, address: x.address, name: x.name };
};
function sendStatus(id: string) {
  const a = asset(id), limit = 3000, sent = 35 + (f["x:sent"] ?? 0);
  return {
    subject: a.email?.subject || a.title, emails: a.emails?.length ?? 1, postalAddress: me().workspace.postalAddress, monthlyLimit: limit, dailyLimit: null,
    sentThisMonth: sent, canSendNow: limit - sent, planActive: true, paused: false, timezone: TZ, earlierSignUps: people().filter((l) => l.source !== "manual").length,
    groups: groups(), funnels: f["/api/funnel"].funnel ? [{ id: f["/api/funnel"].funnel.id, name: f["/api/funnel"].funnel.name }] : [], stages: stages(),
    liveTriggers: campaigns().filter((c) => c.status === "live").map((c) => ({ campaignId: c.id, assetId: c.assetId, subject: c.subject, event: c.trigger.event, label: c.triggerLabel })),
    campaigns: campaigns().filter((c) => c.assetId === id), senders: f["/api/email-senders"],
  };
}
const recipients = (a: Any) => audienceOf(a).filter((l) => l.status === "subscribed");
function newCampaign(assetId: string, b: Any) {
  const a = asset(assetId), now = iso(), who = b.audience ? recipients(b.audience) : [];
  if (b.postalAddress) me().workspace.postalAddress = b.postalAddress;
  if (b.audience && !who.length) throw conflict("Nobody in that audience can get this email.");
  const n = b.mode === "now" ? who.length : 0;
  const c = {
    id: uid(), kind: a.emails ? "sequence" : "email", mode: b.mode, status: b.mode === "now" ? "sent" : b.mode === "schedule" ? "scheduled" : "live", stopReason: null, stopDetail: null,
    subject: a.email?.subject || a.title, audience: b.audience ?? null, audienceLabel: b.audience ? audienceLabel(b.audience) : null, trigger: b.trigger ?? null, triggerLabel: b.trigger ? triggerLabel(b.trigger) : null,
    skipAlreadySent: b.skipAlreadySent ?? true, startsAt: b.startsAt ?? now, createdAt: now, startedAt: b.mode === "schedule" ? null : now, finishedAt: b.mode === "now" ? now : null,
    total: n, sent: n, pending: 0, skipped: b.audience ? audienceOf(b.audience).length - who.length : 0, failed: 0, bad: 0, earlierLeads: 0, sender: senderOf(b.senderId), assetId, assetTitle: a.title, assetKind: a.kind,
  };
  if (b.mode === "trigger") for (const x of [...campaigns()]) if (x.assetId === assetId && x.status === "live") removeFrom(campaigns(), (y) => y.id === x.id);
  campaigns().unshift(c);
  if (n) {
    f["x:sent"] = (f["x:sent"] ?? 0) + n;
    for (const l of who) note(l.id, { type: "email", title: `Sent “${c.subject}”` });
  }
  if (b.trigger?.event === "signed_up") { f["/api/funnel"].welcomeEmailsOn = true; f["/api/dashboard"].sequence = { id: assetId, title: a.title, on: true }; }
  return { ...sendStatus(assetId), campaign: c };
}
function changeCampaign(id: string, b: Any) {
  const c = must(campaigns().find((x) => x.id === id), "This email");
  if (b.action === "stop") Object.assign(c, { status: "stopped", stopReason: "member", finishedAt: iso() });
  else if (b.action === "off") c.status = "off";
  else if (b.action === "on") c.status = "live";
  if (b.trigger) Object.assign(c, { trigger: b.trigger, triggerLabel: triggerLabel(b.trigger) });
  if (b.audience) Object.assign(c, { audience: b.audience, audienceLabel: audienceLabel(b.audience) });
  if (b.senderId !== undefined) c.sender = senderOf(b.senderId);
  Object.assign(c, keep(b, ["startsAt", "skipAlreadySent"]));
  const on = campaigns().find((x) => x.status === "live" && x.trigger?.event === "signed_up");
  f["/api/funnel"].welcomeEmailsOn = !!on;
  return { campaign: c };
}
/** Live emails that moving or adding these people would start. */
const triggersFor = (event: string, key: string, id: string, sel: Any) =>
  campaigns().filter((c) => c.status === "live" && c.trigger?.event === event && c.trigger[key] === id)
    .map((c) => ({ campaignId: c.id, subject: c.subject, people: picked(sel).filter((l) => l.status === "subscribed" && (event === "moved_to_stage" ? l.stage?.id !== id : !inGroup(l, id))).length }));

/** Counts the live emails that something just started for these people; a sequence sends its first email now. */
function started(event: string, who: Any[], id?: string) {
  const n = who.filter((l) => l.status === "subscribed").length;
  for (const c of campaigns()) if (n && c.status === "live" && c.trigger?.event === event && (!id || Object.values(c.trigger).includes(id))) { c.total += n; c.sent += n; if (c.kind === "sequence") c.pending += n * 4; }
}

/* ---------- Pages ---------- */

const funnel = () => must(f["/api/funnel"].funnel, "Your page");
function newFunnel(template: string) {
  const t = template as keyof typeof templatePages, d = f["/api/profile"].data;
  const brief = templatePages[t].flatMap((page, pi) => page.sections.map((type, si) => ({ type, id: `${pi}-${si}` })).filter((x) => AI_SLOTS[x.type]).map((x) => ({
    id: x.id, slots: AI_SLOTS[x.type]!, hints: Object.fromEntries(sectionLibrary[x.type].slots.map((s) => [s.key, s.list ? `${s.label}; one item per line` : s.label])),
  })));
  const out = write("web-copy", { sections: JSON.stringify(brief) }), filled = new Map<string, Any>(out.sections.map((s: Any) => [s.id, Object.fromEntries(s.slots.map((x: Any) => [x.name, x.value]))]));
  const name = me().workspace.name;
  const pages = templatePages[t].map((page, pi) => ({
    id: uid(), name: page.name, slug: page.slug,
    sections: page.sections.map((type, si) => {
      const props: Any = Object.fromEntries(sectionLibrary[type].slots.map((s) => [s.key, ""]));
      for (const k of AI_SLOTS[type] ?? []) if (filled.get(`${pi}-${si}`)?.[k]) props[k] = richFromPlain(filled.get(`${pi}-${si}`)[k]);
      if (type === "offer") props.price = d.offerPrice;
      if (type === "footer") props.text = `© ${new Date().getFullYear()} ${name}`;
      if (type === "story" && !props.name) props.name = me().user.name;
      if (type === "header") Object.assign(props, { name, menu: "1" });
      return { id: uid(), type, props };
    }),
  }));
  f["/api/funnel"].funnel = { id: uid(), template, name: funnelTemplates.find((x) => x.key === template)!.name, pages, published: false, editedAt: iso(), siteUrl: siteUrl() };
  delete f["x:published"];
  f["/api/dashboard"].funnel = null;
  return new Stream(out, f["/api/funnel"].funnel, spend("web-copy"));
}
/** What visitors see: the pages as they were when last published. */
export const published = () => (funnel().published ? (f["x:published"] ??= { pages: copyOf(funnel().pages), brand: copyOf(f["/api/profile"].data) }) : null);

/* ---------- Social ---------- */

const posts = (): Any[] => f["/api/social"].posts;
const connected = (platform: string) => f["/api/social/accounts"].accounts.some((a: Any) => a.platform === platform);
const asPost = (p: Any) => ({ ...p, scheduledAt: atLocal(p.date, p.time), autoPost: p.status === "scheduled" && connected(p.platform) && p.format !== "Short video" });
const clean = (tags: string[]) => [...new Set((tags ?? []).map((t) => t.replace(/^#+/, "").toLowerCase().replace(/[^a-z0-9_]/g, "")).filter(Boolean))].map((t) => `#${t}`);
const problems = (p: Any) => socialPostProblems({ platform: p.platform, caption: p.caption, hashtags: p.hashtags });
const social = () => {
  const now = iso(), list = posts().map(asPost).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  return { timezone: TZ, today: today(), posts: list, dueNow: list.filter((p) => p.status === "scheduled" && !p.autoPost && p.scheduledAt <= now).map((p) => p.id) };
};
const newPost = (b: Any) => {
  const p = { id: uid(), pillar: "", imagePrompt: "", link: "", images: [], publishedAt: null, publishError: "", status: "draft", ...b, hashtags: clean(b.hashtags) };
  posts().push(p);
  return asPost(p);
};
function drafts(slots: Any[], written: Any[], pillars: string[], source: string) {
  const left = [...written];
  slots.forEach((s, i) => {
    const at = left.findIndex((p) => p.platform === s.platform), p = left.splice(Math.max(0, at), 1)[0] ?? written[i % written.length];
    const formats = platformMeta[s.platform as keyof typeof platformMeta].formats;
    newPost({ ...s, caption: p.caption, hashtags: p.hashtags, imagePrompt: p.imageIdea, pillar: pillars.length ? pillars[i % pillars.length] : "", format: source === "repurpose" ? (formats.includes("Text") ? "Text" : formats[0]) : formats[i % formats.length], source });
  });
  return { created: slots.length };
}
function bulk(ids: string[], action: string) {
  const r = { done: 0, skipped: [] as Any[], scheduledNextWeek: 0 }, now = iso(), week = iso(7 * DAY);
  for (const id of ids) {
    const p = posts().find((x) => x.id === id), skip = (reason: string) => r.skipped.push({ id, reason });
    if (!p) continue;
    if (action === "delete") removeFrom(posts(), (x) => x.id === id);
    else if (p.status === "published") { skip("Already posted"); continue; }
    else if (action === "unschedule") { if (p.status !== "scheduled") { skip("Not scheduled"); continue; } p.status = "approved"; }
    else if (problems(p).length) { skip(problems(p)[0]!); continue; }
    else if (action === "approve") { if (p.status !== "draft") { skip("Not a draft"); continue; } p.status = "approved"; }
    else {
      if (p.status === "scheduled") { skip("Already scheduled"); continue; }
      if (asPost(p).scheduledAt <= now) { skip("Its time has passed"); continue; }
      p.status = "scheduled";
      if (asPost(p).scheduledAt <= week) r.scheduledNextWeek++;
    }
    r.done++;
  }
  return r;
}

/* ---------- Courses and webinars ---------- */

const course = (id: string) => must(f[`/api/courses/${id}`]?.course, "This course");
const courseRows = () => (f["x:courses"] ??= f["/api/courses"].courses.map((c: Any) => c.id)).map((id: string) => course(id))
  .map((c: Any) => ({ ...keep(c, ["id", "title", "status", "format", "updatedAt"]), modules: c.modules.length, lessons: c.modules.reduce((n: number, m: Any) => n + m.lessons.length, 0) }));
const lessonIn = (c: Any, id: string) => { for (const m of c.modules) for (const l of m.lessons) if (l.id === id) return { m, l }; throw gone("This lesson"); };

const webinars = (): Any[] => f["/api/webinars"].webinars;
function webinar(id: string) {
  const w = must(webinars().find((x) => x.id === id), "This webinar");
  const sessions = w.kind === "evergreen" ? evergreenSessions(w.weekday, w.time, TZ, new Date()).map((d: Date) => d.toISOString()) : w.date ? [atLocal(w.date, w.time)] : [];
  const regs = f[`/api/webinars/${id}/registrants`] ??= { url: w.url, registrants: [] };
  return Object.assign(w, { sessions, startsAt: w.kind === "evergreen" ? null : sessions[0] ?? null, ended: w.kind !== "evergreen" && !!sessions[0] && Date.parse(sessions[0]) + w.minutes * 60_000 < Date.now(), registrants: regs.registrants.length });
}
function room(id: string) {
  const w = webinar(id), r = f[`/api/webinars/${id}/room`] ??= { messages: [], questions: [], poll: null };
  const opens = w.startsAt ? Date.parse(w.startsAt) - 15 * 60_000 : null, closes = w.startsAt ? Date.parse(w.startsAt) + (w.minutes + 30) * 60_000 : null;
  return Object.assign(r, { chat: w.kind !== "evergreen", opensAt: opens && new Date(opens).toISOString(), closesAt: closes && new Date(closes).toISOString(), open: !!opens && Date.now() >= opens && Date.now() < closes! });
}
export const register = (id: string, name: string, email: string, sessionAt: string) => {
  const w = webinar(id);
  f[`/api/webinars/${id}/registrants`].registrants.unshift({ id: uid(), name, email, registeredAt: iso(), sessionAt: sessionAt || w.sessions[0], unsubscribed: false });
};
export const site = { course, webinar, has: (what: "course" | "webinar", id: string) => (what === "course" ? !!f[`/api/courses/${id}`] : webinars().some((w) => w.id === id)), label: (kind: string) => (kind === "evergreen" ? EVERGREEN_LABEL : kind === "hybrid" ? HYBRID_LABEL : null), courses: () => courseRows().filter((c: Any) => c.status === "published"), name: () => me().workspace.name as string };

/* ---------- Community ---------- */

const com = () => f["/api/community"];
const feed = (): Any[] => f["/api/community/feed"].posts;
const requirePod = () => { if (!com().pod) throw conflict("Join a pod first."); };
const newFeedPost = (p: Any) => { feed().unshift({ id: uid(), kind: "post", body: "", status: "visible", checkIn: null, author: you(), createdAt: iso(), cheers: 0, cheered: false, reported: false, comments: [], ...p }); return { status: "visible" }; };
const circleIds = () => f["/api/community/circles"].circles.map((c: Any) => c.id);
const circle = (id: string) => must(f[`/api/community/circles/${id}`], "This circle");
const threadIn = (id: string) => { for (const c of circleIds()) for (const t of circle(c).threads) if (t.id === id) return { c: circle(c), t }; throw gone("This thread"); };
const challenge = (id: string) => must(f["/api/community/challenges"].challenges.find((c: Any) => c.id === id), "This challenge");
const live = () => {
  const v = f["/api/community/live"], now = Date.now();
  if (!com().pod) return { ...v, podCall: null };
  if (v.podCall) Object.assign(v.podCall.next, callTimes(v.podCall), { hasLink: !!v.podCall.joinUrl });
  for (const s of [...v.upcoming, ...(v.podCall ? [v.podCall.next] : [])]) s.status = now < Date.parse(s.startsAt) ? "upcoming" : now < Date.parse(s.endsAt) ? "live" : "ended";
  return v;
};
const liveOne = (id: string) => { const v = live(); return must([...v.upcoming, ...v.replays, v.podCall?.next, v.podCall?.last].find((s: Any) => s?.id === id), "This session"); };

const dm = () => f["/api/community/messages"];
const dmPerson = (id: string) => must(dm().people.find((p: Any) => p.id === id), "This person");
const REPLIES = ["That's great to hear! Let's talk about it on Sunday's pod call.", "Yes! Send it over and I'll read it tonight.", "Thanks for the nudge. I needed that today.", "Love it. What's the next small step?"];
function thread(id: string) {
  const t = must(f[`/api/community/messages/${id}`], "This conversation"), p = dmPerson(id);
  p.unread = 0;
  dm().unread = dm().people.reduce((n: number, x: Any) => n + (x.muted ? 0 : x.unread), 0);
  com().dmUnread = dm().unread;
  const last = t.messages.at(-1);
  // A pod mate answers a few seconds later, so the conversation feels like one.
  if (last?.mine && Date.now() - Date.parse(last.at) > 4000 && last.reply !== undefined) {
    const body = REPLIES[last.reply % REPLIES.length]!;
    delete last.reply;
    t.messages.push({ id: uid(), body, mine: false, at: iso(), removed: false });
    p.last = { body, mine: false, at: iso() };
  }
  return t;
}

const goals = () => f["/api/community/goalmates"];
const session = (id: string) => must(f[`/api/community/goalmates/${id}`], "This session");
function goalView(id: string) {
  const s = session(id), t = goalTimes({ startsAt: new Date(s.session.startsAt), minutes: s.session.minutes }), now = new Date();
  s.serverNow = iso();
  if (s.room) for (const p of s.room.people) p.here = now < t.endsAt && now.getTime() > t.startsAt.getTime() - 5 * 60_000;
  return s;
}
function goalList() {
  const g = goals(), now = Date.now();
  g.serverNow = iso();
  // Sessions that ended while the demo was open move to the past ones.
  for (const s of [...g.upcoming]) if (Date.parse(s.startsAt) + (s.minutes + 10) * 60_000 < now) {
    removeFrom(g.upcoming, (x) => x.id === s.id);
    g.recent.unshift({ ...s, summary: { completed: !!session(s.id).room?.completed, kudos: 0, with: s.people.filter((p: Any) => !p.you && p.status === "joined").map((p: Any) => ({ name: p.name, together: 1 })) } });
  }
  return g;
}
const myPerson = (host: boolean) => ({ id: me().workspace.id, name: me().user.name, status: "joined", host, you: true });
const roomPerson = (p: Any) => ({ id: p.id, name: p.name, host: p.host, you: p.you, here: p.you, checkedOut: false, completed: false, kudos: 0, kudosFromMe: false });
function newGoal(b: Any) {
  const now = b.startsAt === "now", s = {
    id: uid(), title: b.title, minutes: b.minutes, format: b.format, startsAt: now ? iso(5 * 60_000) : b.startsAt, focusNow: now, cancelled: false, meetingUrl: b.meetingUrl || null, seats: b.format === "group" ? 6 : 2,
    people: [myPerson(true)], you: "host", canJoin: false, canReport: false, link: "",
  };
  s.link = `${location.origin}${location.pathname}#/community/goalmates/${s.id}`;
  goals().upcoming.push(s);
  goals().upcoming.sort((a: Any, c: Any) => a.startsAt.localeCompare(c.startsAt));
  f[`/api/community/goalmates/${s.id}`] = { session: s, serverNow: iso(), room: { people: s.people.map(roomPerson), goals: [], chat: [], checkedOut: false, completed: false } };
  return s;
}
const PEOPLE: Any[] = [
  { name: "Ana Morales", why: "pod" }, { name: "Maya Santos", why: "pod" }, { name: "Ines Duarte", why: "pod" }, { name: "Marcus Bell", why: "partner" },
  { name: "Joel Kim", why: "member" }, { name: "Nina Kowalski", why: "member" }, { name: "Farah Aziz", why: "member" },
];
function findPeople(q: string, id: string) {
  const s = session(id).session, known = dm().people;
  return PEOPLE.filter((p) => (q.length >= 2 ? p.name.toLowerCase().includes(q.toLowerCase()) : p.why !== "member") && !s.people.some((x: Any) => x.name === p.name))
    .map((p) => ({ id: known.find((k: Any) => k.name === p.name)?.id ?? `demo-${p.name}`, name: p.name, why: p.why, together: 0 }));
}

/* ---------- The routes ---------- */

type Ctx = { p: string[]; q: URLSearchParams; b: Any; form?: FormData };
type Handler = (c: Ctx) => unknown;
const table: { method: string; re: RegExp; run: Handler }[] = [];
const on = (spec: string, run: Handler) => {
  const [methods, path] = spec.split(" ") as [string, string];
  const re = new RegExp(`^/api${path.replace(/:\w+/g, "([^/]+)")}$`);
  for (const method of methods.split("|")) table.push({ method, re, run });
};
const read = (path: string, get: Handler) => on(`GET ${path}`, get);

// Signing in and out
on("GET /me", () => { if (!S.signedIn) throw new Refused(401, "UNAUTHENTICATED", "Sign in first"); return me(); });
const signedIn = () => { S.signedIn = true; return { redirect: false, token: "demo", user: me().user }; };
on("POST /auth/sign-out", () => { S.signedIn = false; return { success: true }; });
on("POST /auth/sign-in/email", signedIn);
on("POST /auth/sign-in/social", () => { signedIn(); setTimeout(() => { location.hash = "#/"; location.reload(); }, 100); return { redirect: false, url: null }; });
on("POST /auth/sign-in/magic-link", () => ({ status: true }));
on("POST /auth/sign-up/email", ({ b }) => {
  // A new account: straight to choosing a username, with an unconfirmed plan, like the real sign-up.
  S.signedIn = true;
  Object.assign(me().user, { name: b.name || me().user.name, email: b.email || me().user.email, emailVerified: true });
  Object.assign(me().workspace, { onboarded: false, usernameChosen: false });
  return { token: "demo", user: me().user };
});
on("POST /auth/email-otp/.*", () => { me().user.emailVerified = true; return { status: true, success: true }; });
on("GET /auth/.*", () => null);
on("PUT /workspace/username", ({ b }) => { Object.assign(me().workspace, { usernameChosen: true }); f["x:username"] = b.username; return ok; });
on("POST /signup/complete", ({ b }) => { Object.assign(me().workspace, { onboarded: true, usernameChosen: true, plan: b.plan ?? me().workspace.plan, interval: b.interval ?? "monthly", launchStartsOn: b.launchStartsOn ?? me().workspace.launchStartsOn }); return ok; });
read("/username/check", ({ q }) => {
  const n = (q.get("name") ?? "").toLowerCase();
  if (n.length < 3) return { free: false, problem: "Use at least 3 characters." };
  return ["admin", "support", "freedom", "danareyes"].includes(n) ? { free: false, problem: "That username is taken.", suggestion: `${n}hq` } : { free: true };
});

// Launch and programs
const launch = () => f["/api/launch"];
function tickTask(key: string) {
  const l = launch();
  if (!l.done.includes(key)) l.done.push(key);
  const need = l.tasks.filter((t: Any) => !t.optional), n = need.filter((t: Any) => l.done.includes(t.key)).length;
  Object.assign(l.progress, { doneCount: n, stepsDone: n === l.progress.total });
  l.nextTaskKey = l.tasks.find((t: Any) => !l.done.includes(t.key) && t.dependsOn.every((d: string) => l.done.includes(d)))?.key ?? null;
  if (l.progress.stepsDone && l.program.later && !l.program.finishedAt) l.program.finishedAt = iso();
  const p = f["/api/programs"].programs.find((x: Any) => x.id === l.program.id);
  if (p) { p.doneCount = n; p.state = l.progress.stepsDone ? "finished" : "started"; for (const t of p.tasks) t.done = l.done.includes(t.key); if (l.program.finishedAt) p.finishedAt = l.program.finishedAt; }
}
on("POST /launch/tasks/:key/complete", ({ p, b }) => { if (b?.path) { launch().path = b.path; me().workspace.path = b.path; } tickTask(p[0]!); return { state: launch() }; });
on("POST /programs/:id/open", ({ p }) => {
  const id = p[0]!, known = f["sample:launch"];
  known[launch().program.id] = launch();
  f["/api/launch"] = must(known[id], "This program");
  for (const x of f["/api/programs"].programs) { x.current = x.id === id; if (x.current && x.state === "new") x.state = "started"; }
  return { state: launch() };
});

// Business Profile and research
on("PATCH /profile", ({ b }) => { const p = f["/api/profile"]; Object.assign(p.data, b.data ?? {}); if (b.wizardStep !== undefined) p.wizardStep = b.wizardStep; p.updatedAt = iso(); return p; });
on("POST /profile/save", () => { const p = f["/api/profile"]; p.version++; p.complete = true; me().workspace.name = p.data.businessName?.trim() || me().user.name; return { profile: p, ticked: [] }; });
const upload = async (form: FormData | undefined) => {
  const file = form?.get("file") as Blob;
  return new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(bad("Couldn't read that picture.")); r.readAsDataURL(file); });
};
on("POST /profile/logo", async ({ form }) => { const p = f["/api/profile"]; p.data.brandLogo = await upload(form); return p; });
on("POST /research/run", () => { const r = { id: uid(), createdAt: iso(), groups: copyOf(f["sample:research"].output.groups) }; f["/api/research"].latest = r; return new Stream(r, r, spend("research.niche")); });
on("POST /research/pins", ({ b }) => { f["/api/profile"].pinned = b.pinned; return { profile: f["/api/profile"], ticked: [] }; });

// Writing tools
on("POST /ai/generate", ({ b }) => ai(b.template, b.inputs));
on("POST /assets", ({ b }) => { const a = newAsset(b); return a; });
read("/assets/:id", ({ p }) => asset(p[0]!));
on("PATCH /assets/:id", ({ p, b }) => editAsset(p[0]!, b));
on("DELETE /assets/:id", ({ p }) => { removeFrom(assets(), (a) => a.id === p[0]); return ok; });
on("POST /assets/:id/restore", ({ p, b }) => {
  const a = asset(p[0]!), v = must(a.versions.find((x: Any) => x.id === b.versionId)), old = S.files[`version:${v.id}`];
  return editAsset(p[0]!, { ...(old ? JSON.parse(old) : { body: a.body }), versionLabel: `Restored “${v.label}”` });
});
read("/assets/:id/campaigns", ({ p }) => sendStatus(p[0]!));
on("POST /assets/:id/campaigns", ({ p, b }) => newCampaign(p[0]!, b));
on("POST /assets/:id/campaigns/preview", ({ b }) => { const all = audienceOf(b.audience), r = all.filter((l) => l.status === "subscribed"); return { recipients: r.length, skipped: all.length - r.length, alreadyGot: 0 }; });
on("POST /assets/:id/campaigns/test", () => ({ to: me().user.email, left: 4 }));
read("/campaigns", () => ({ campaigns: [...campaigns()].sort((a, b) => Number(b.status === "live") - Number(a.status === "live") || b.createdAt.localeCompare(a.createdAt)), next: null }));
on("PATCH /campaigns/:id", ({ p, b }) => changeCampaign(p[0]!, b));
on("DELETE /campaigns/:id", ({ p }) => { removeFrom(campaigns(), (c) => c.id === p[0]); return ok; });

const books = () => (f["x:drafts"] ??= {});
const book = (id: string) => must(books()[id] ?? f[`/api/ebooks/${id}`], "This guide");
on("POST /ebooks/outline", ({ b }) => ai("ebook.outline", {}, (o) => {
  const id = uid(), now = iso();
  if (b.topic) o.title = b.topic.charAt(0).toUpperCase() + b.topic.slice(1);
  books()[id] = { id, kind: "ebook", title: o.title, subtitle: o.subtitle, body: "", createdAt: now, updatedAt: now, profileVersion: f["/api/profile"].version, versions: [], status: "outline", format: b.format, outline: o.chapters, chapters: o.chapters.map(() => null), chapterBudget: 12, chapterCalls: 0 };
  return { id, title: o.title, subtitle: o.subtitle, chapters: o.chapters };
}));
read("/ebooks/:id", ({ p }) => book(p[0]!));
on("PUT /ebooks/:id", ({ p, b }) => Object.assign(book(p[0]!), { title: b.title, subtitle: b.subtitle ?? "", outline: b.chapters, chapters: b.chapters.map(() => null), status: "writing" }));
on("POST /ebooks/:id/chapters/:i", ({ p }) => { const k = book(p[0]!), i = Number(p[1]), chapter = k.outline[i]; return ai("ebook.chapter", { chapter: chapter.title }, (o) => { k.chapters[i] = o; k.chapterCalls++; return o; }); });
on("POST /ebooks/:id/finish", ({ p }) => {
  const k = book(p[0]!);
  k.status = "ready"; k.body = [`# ${k.title}`, k.subtitle, ...k.chapters.map((c: Any) => `## ${c.title}\n${c.body}`)].filter(Boolean).join("\n\n");
  k.versions = [{ id: uid(), label: "Generated", at: iso() }];
  S.files[`version:${k.versions[0].id}`] = JSON.stringify({ body: k.body });
  const a = keep(k, ["id", "kind", "title", "body", "createdAt", "updatedAt", "profileVersion", "versions", "status", "subtitle"]);
  assets().unshift(a); f[`/api/ebooks/${k.id}`] = k; delete books()[k.id];
  return { asset: a, ticked: [] };
});
read("/assets/:id/pdf", async ({ p }) => {
  const a = asset(p[0]!), { renderEbookPdf } = await import("@portal-server/pdf/ebook"), d = f["/api/profile"].data, logo = /^data:image\/(png|jpeg);base64,(.+)$/.exec(S.files[d.brandLogo] ?? "");
  const bytes = await renderEbookPdf({
    title: a.title, subtitle: a.subtitle, author: f["/api/me"].user.name, body: a.body, brandPrimary: d.brandPrimary, brandSecondary: d.brandSecondary, brandFont: d.brandFont,
    logo: logo && { bytes: Uint8Array.from(atob(logo[2]!), (c) => c.charCodeAt(0)), kind: logo[1] === "png" ? "png" : "jpg" },
  });
  return new Download(`${a.title.replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "ebook"}.pdf`, "application/pdf", bytes as BlobPart);
});

// People, pipeline, follow-ups
read("/leads", ({ q }) => {
  const all = people().filter((l) => match(l, Object.fromEntries(q))), page = Number(q.get("page")) || 1;
  return { leads: all.slice((page - 1) * 50, page * 50), total: all.length, page, pageSize: 50, groups: groups(), counts: { all: people().length } };
});
on("POST /leads", () => ok); // "Try it" in the page editor
on("DELETE /leads", ({ b }) => { const ids = new Set(picked(b).map((l) => l.id)); for (const id of ids) { removeFrom(people(), (l) => l.id === id); delete f[`/api/leads/${id}`]; } f["x:tasks"] = tasks().filter((t) => !ids.has(t.lead.id)); return { deleted: ids.size }; });
on("POST /leads/manual", ({ b }) => { if (!EMAIL.test(b.email ?? "")) throw bad("Enter a valid email address."); if (people().some((l) => l.email === b.email.trim().toLowerCase())) throw conflict("That person is already on your list."); return { lead: newPerson(b) }; });
on("POST /leads/import/preview", async ({ form }) => { const r = await readCsv(form!); return { ...r.plan, headers: r.headers, mapping: r.mapping, triggers: [] }; });
on("POST /leads/import", async ({ form }) => {
  const r = await readCsv(form!);
  for (const name of r.plan.newGroups) f["/api/leads"].groups.push({ id: uid(), name, count: 0 });
  for (const x of r.add) newPerson({ ...x, sourceLabel: "Imported", groupIds: groupsOwn().filter((g) => g.name.toLowerCase() === x.group.toLowerCase() || g.id === r.groupId).map((g) => g.id) });
  return r.plan;
});
read("/leads/export", () => new Download("leads.csv", "text/csv", ["Email,Name,Came from,Status", ...people().map((l) => [l.email, l.name ?? "", l.sourceLabel, l.status].map((v) => `"${v}"`).join(","))].join("\n")));
read("/leads/fields", () => ({ fields: f["/api/leads/fields"].fields.map((x: Any) => ({ ...x, used: people().filter((l) => f[`/api/leads/${l.id}`]?.fields.some((y: Any) => y.id === x.id && y.value)).length })) }));
on("POST /leads/fields", ({ b }) => { const x = { id: uid(), name: b.name.trim(), type: b.type, used: 0 }; f["/api/leads/fields"].fields.push(x); return { field: { id: x.id } }; });
on("PATCH /leads/fields/:id", ({ p, b }) => { must(f["/api/leads/fields"].fields.find((x: Any) => x.id === p[0])).name = b.name; return ok; });
on("DELETE /leads/fields/:id", ({ p }) => { removeFrom(f["/api/leads/fields"].fields, (x) => x.id === p[0]); return ok; });
on("POST /leads/groups", ({ b }) => { if (groups().some((g: Any) => g.name.toLowerCase() === b.name.trim().toLowerCase())) throw conflict("You already have a group with that name."); const g = { id: uid(), name: b.name.trim(), count: 0 }; f["/api/leads"].groups.push(g); return { group: { id: g.id, name: g.name } }; });
on("PATCH /leads/groups/:id", ({ p, b }) => { const g = must(groupsOwn().find((x) => x.id === p[0])); g.name = b.name.trim(); for (const l of people()) for (const x of l.groups) if (x.id === g.id) x.name = g.name; return { group: g }; });
on("DELETE /leads/groups/:id", ({ p }) => { removeFrom(f["/api/leads"].groups, (g) => g.id === p[0]); for (const l of people()) l.groups = l.groups.filter((g: Any) => g.id !== p[0]); return ok; });
on("POST /leads/groups/:id/triggers", ({ p, b }) => ({ triggers: triggersFor("added_to_group", "groupId", p[0]!, b) }));
on("POST /leads/groups/:id/members", ({ p, b }) => { const g = must(groupsOwn().find((x) => x.id === p[0])), who = picked(b).filter((l) => !inGroup(l, g.id)); for (const l of who) { l.groups.push({ id: g.id, name: g.name }); note(l.id, { type: "group", title: `Added to ${g.name}` }); } started("added_to_group", who, g.id); return { changed: who.length }; });
on("DELETE /leads/groups/:id/members", ({ p, b }) => { const who = picked(b).filter((l) => l.groups.some((g: Any) => g.id === p[0])); for (const l of who) l.groups = l.groups.filter((g: Any) => g.id !== p[0]); return { changed: who.length }; });
read("/leads/:id", ({ p }) => contact(p[0]!));
on("PATCH /leads/:id", ({ p, b }) => {
  const l = person(p[0]!); contact(l.id);
  Object.assign(l, keep(b, ["name", "phone", "company", "website", "value"]));
  for (const [id, value] of Object.entries(b.fields ?? {})) { const x = f[`/api/leads/${l.id}`].fields.find((y: Any) => y.id === id); if (x) x.value = value || null; }
  for (const t of tasks()) if (t.lead.id === l.id) t.lead.name = l.name;
  return { lead: l };
});
on("POST /leads/:id/opt-in", ({ p }) => { const l = person(p[0]!); l.status = "subscribed"; return { lead: l }; });
on("POST /leads/:id/notes", ({ p, b }) => { const id = uid(); note(p[0]!, { id: `note:${id}`, type: "note", title: "Note", note: { id, body: b.body, edited: false } }); return { note: { id } }; });
on("PATCH /leads/:id/notes/:note", ({ p, b }) => { contact(p[0]!); const e = must(f[`/api/leads/${p[0]}`].timeline.find((x: Any) => x.note?.id === p[1])); Object.assign(e.note, { body: b.body, edited: true }); return ok; });
on("DELETE /leads/:id/notes/:note", ({ p }) => { removeFrom(f[`/api/leads/${p[0]}`].timeline, (x) => x.note?.id === p[1]); return ok; });
const aboutPerson = (id: string) => { const c = contact(id), n = c.timeline.find((x: Any) => x.note); return { name: c.lead.name ?? "", stage: c.lead.stage?.name ?? "", ...(n ? { notes: n.note.body } : {}) }; };
on("POST /leads/:id/summary", ({ p }) => { const facts = aboutPerson(p[0]!); return ai("contact.summary", facts, (o) => { const out = { ...o, at: iso() }; f[`/api/leads/${p[0]}`].summary = { text: o.summary, nextStep: o.nextStep, at: out.at }; return out; }); });
on("POST /leads/:id/draft", ({ p, b }) => ai("contact.followup", { ...aboutPerson(p[0]!), about: b.about || "(nothing)" }));

read("/pipeline", () => board());
on("PATCH /pipeline", ({ b }) => { Object.assign(f["/api/pipeline"], keep(b, ["currency", "autoAdd"])); if (b.order) stages().sort((x, y) => b.order.indexOf(x.id) - b.order.indexOf(y.id)); return ok; });
on("POST /pipeline/triggers", ({ b }) => ({ triggers: triggersFor("moved_to_stage", "stageId", b.stageId, b.people) }));
on("POST /pipeline/move", ({ b }) => {
  const s = b.stageId ? must(stages().find((x) => x.id === b.stageId), "This stage") : null, who = picked(b.people).filter((l) => l.stage?.id !== s?.id);
  for (const l of who) { l.stage = s ? { id: s.id, name: s.name } : null; movedAt()[l.id] = iso(); note(l.id, { type: "stage", title: s ? `Moved to ${s.name}` : "Taken off the pipeline" }); }
  if (s) started("moved_to_stage", who, s.id);
  return { changed: who.length };
});
on("POST /pipeline/stages", ({ b }) => { const s = { id: uid(), name: b.name.trim(), kind: "open" }, i = stages().findIndex((x) => x.kind !== "open"); stages().splice(i < 0 ? stages().length : i, 0, s); return { stage: s }; });
read("/pipeline/stages/:id", ({ p, q }) => ({ people: must(board().stages.find((s: Any) => s.id === p[0])).people.slice(Number(q.get("skip")) || 0) }));
on("PATCH /pipeline/stages/:id", ({ p, b }) => { const s = must(stages().find((x) => x.id === p[0])); s.name = b.name.trim(); for (const l of people()) if (l.stage?.id === s.id) l.stage.name = s.name; return ok; });
on("DELETE /pipeline/stages/:id", ({ p, b }) => { const to = stages().find((x) => x.id === b?.moveTo); for (const l of people()) if (l.stage?.id === p[0]) l.stage = to ? { id: to.id, name: to.name } : null; removeFrom(stages(), (s) => s.id === p[0]); return ok; });

read("/follow-ups", ({ q }) => followUps(q.get("view") ?? "open", Number(q.get("skip")) || 0));
on("POST /follow-ups", ({ b }) => { const l = person(b.leadId), t = { id: uid(), title: b.title.trim(), dueOn: b.dueOn, doneAt: null, lead: { id: l.id, name: l.name, email: l.email } }; tasks().push(t); return { followUp: t }; });
on("PATCH /follow-ups/:id", ({ p, b }) => {
  const t = must(tasks().find((x) => x.id === p[0]));
  Object.assign(t, keep(b, ["title", "dueOn"]));
  if (b.done !== undefined) { t.doneAt = b.done ? iso() : null; if (b.done) note(t.lead.id, { type: "follow_up", title: `Done: ${t.title}` }); }
  return ok;
});
on("DELETE /follow-ups/:id", ({ p }) => { f["x:tasks"] = tasks().filter((t) => t.id !== p[0]); return ok; });

// Pages and domains
on("POST /funnel/template", ({ b }) => newFunnel(b.template));
on("PUT|PATCH /funnel(?:/pages)?", ({ b }) => Object.assign(funnel(), { pages: b.pages ?? b, editedAt: iso() }));
on("POST /funnel/publish", () => {
  const x = funnel(), missing = x.pages.filter((p: Any) => { const s = p.sections.find((y: Any) => !["footer", "header", "photo"].includes(y.type)); return !(plainText(s?.props.headline).trim() || plainText(s?.props.title).trim()); });
  if (missing.length) throw conflict(`Add a headline to: ${missing.map((p: Any) => p.name).join(", ")}`);
  Object.assign(x, { published: true, publishedAt: iso(1) });
  f["x:published"] = { pages: copyOf(x.pages), brand: copyOf(f["/api/profile"].data) };
  f["/api/dashboard"].funnel = { published: true, publishedAt: x.publishedAt, pagesLive: x.pages.length, name: x.name };
 
  return { funnel: x, ticked: [] };
});
on("POST /funnel/unpublish", () => { const x = funnel(); x.published = false; delete x.publishedAt; delete f["x:published"]; f["/api/dashboard"].funnel.published = false; return x; });
on("POST /funnel/images", async ({ form }) => { const url = `/api/files/pages/demo/${uid()}.png`; S.files[url] = await upload(form); return { url }; });
on("POST /domains", ({ b }) => {
  const host = String(b.domain).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host)) throw bad("Type a domain like www.example.com.");
  const d = { id: uid(), host, status: "pending", paused: false, problem: null, failingSince: null, stopsOn: null, checkedAt: null, records: [{ type: "CNAME", host: host.split(".")[0], name: host, value: f["/api/domains"].target }] };
  f["/api/domains"].domains.push(d); return { domain: d, bare: null };
});
on("POST /domains/:id/check", ({ p }) => Object.assign(must(f["/api/domains"].domains.find((d: Any) => d.id === p[0])), { checkedAt: iso(), problem: "We can't see that record yet. It can take an hour after you add it." }));
on("DELETE /domains/:id", ({ p }) => { removeFrom(f["/api/domains"].domains, (d) => d.id === p[0]); return ok; });

// Social
read("/social", () => social());
on("POST /social/posts", ({ b }) => newPost(b));
on("POST /social/posts/bulk", ({ b }) => { const r = bulk(b.ids, b.action); return r; });
on("PATCH /social/posts/:id", ({ p, b }) => { const x = must(posts().find((y) => y.id === p[0]), "This post"); Object.assign(x, b, b.hashtags ? { hashtags: clean(b.hashtags) } : {}); if (x.status === "scheduled" && problems(x).length) x.status = "draft"; return asPost(x); });
on("DELETE /social/posts/:id", ({ p }) => { removeFrom(posts(), (x) => x.id === p[0]); return ok; });
on("POST /social/posts/:id/posted", ({ p }) => { Object.assign(must(posts().find((x) => x.id === p[0]), "This post"), { status: "published", publishedAt: iso() }); return { ticked: false }; });
on("POST /social/announcement", () => { const had = posts().find((p) => p.announcement); return had ? asPost(had) : newPost({ ...copyOf(f["sample:announcement"]), id: uid(), date: addDays(today(), 1) }); });
on("POST /social/images", async ({ form }) => {
  const url = `/api/files/social/demo/${uid()}.jpg`, data = await upload(form);
  S.files[url] = data;
  const img = new Image(); img.src = data; await img.decode().catch(() => {});
  return { id: uid(), url, width: img.naturalWidth || 1080, height: img.naturalHeight || 1080 };
});
on("POST /social/plan", ({ b }) => {
  const per: Any[][] = b.platforms.map((platform: keyof typeof platformMeta) => {
    const n = Math.max(1, Math.round(((b.perWeek?.[platform] ?? platformMeta[platform].rec[0]) * b.days) / 7)), times = platformMeta[platform].times;
    return Array.from({ length: n }, (_, i) => ({ platform, date: addDays(b.start, Math.floor((i * b.days) / n)), time: times[i % times.length] }));
  });
  const slots: Any[] = [];
  for (let i = 0; slots.length < 20 && per.some((l) => l[i]); i++) for (const l of per) if (l[i] && slots.length < 20) slots.push(l[i]);
  slots.sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
  return ai("social-posts", { platforms: b.platforms.join(", "), count: String(slots.length) }, (o) => drafts(slots, o.posts, f["/api/profile"].data.pillars, "plan"));
});
on("POST /social/repurpose", ({ b }) => {
  const slots = Array.from({ length: b.count }, (_, i) => { const platform = b.platforms[i % b.platforms.length] as keyof typeof platformMeta; return { platform, date: addDays(b.start, i + 1), time: platformMeta[platform].times[0] }; });
  return ai("social.repurpose", { platforms: b.platforms.join(", "), count: String(slots.length) }, (o) => ({ ...drafts(slots, o.posts, [], "repurpose"), start: addDays(b.start, 1) }));
});
on("POST /social/accounts/facebook/page", () => ok);
on("POST /social/accounts/pinterest/board", () => ok);
on("POST /social/accounts/:platform", ({ p }) => {
  const name = PLATFORMS.find((x) => x.toLowerCase() === p[0]) ?? "Instagram", list = f["/api/social/accounts"].accounts;
  removeFrom(list, (a) => a.platform === name);
  list.push({ id: uid(), platform: name, name: name === "Facebook" ? "The 6 pm Reset" : me().user.name, status: "connected", expiresAt: iso(60 * DAY), reconnectSoon: false });
  return { url: `${location.pathname}?connected=${name.toLowerCase()}#/social/accounts` };
});
on("DELETE /social/accounts/:id", ({ p }) => { removeFrom(f["/api/social/accounts"].accounts, (a) => a.id === p[0]); return ok; });

// Courses
read("/courses", () => ({ courses: courseRows() }));
on("POST /courses/curriculum", ({ b }) => ai("course.curriculum", { modules: String(b.modules) }));
on("POST /courses", ({ b }) => {
  const c = {
    id: uid(), title: b.title, goal: b.goal ?? "", audience: b.audience ?? "", format: b.format === "self_paced" ? "self_paced" : "drip", dripMode: "days", status: "draft", certificate: true, updatedAt: iso(), publishedAt: null,
    modules: b.modules.map((m: Any, i: number) => ({ id: uid(), title: m.title, outcome: m.outcome ?? "", dripDays: i * 7, dripDate: null, lessons: m.lessons.map((l: Any) => ({ id: uid(), title: l.title, type: l.type, body: "", worksheet: "", quiz: [] })) })),
  };
  f[`/api/courses/${c.id}`] = { course: c }; f[`/api/courses/${c.id}/students`] = { url: `${siteUrl()}/learn/${c.id}`, students: [] };
  courseRows(); f["x:courses"].unshift(c.id);
  return { course: c };
});
on("PUT /courses/:id", ({ p, b }) => { const c = course(p[0]!); Object.assign(c, b, { id: c.id, status: c.status, publishedAt: c.publishedAt, updatedAt: iso() }); return { course: c }; });
on("DELETE /courses/:id", ({ p }) => { courseRows(); f["x:courses"] = f["x:courses"].filter((id: string) => id !== p[0]); return ok; });
on("POST /courses/:id/publish", ({ p, b }) => {
  const c = course(p[0]!);
  const undone = c.modules.flatMap((m: Any) => m.lessons).filter((l: Any) => (l.type === "quiz" ? !l.quiz.length : !l.body.trim()));
  if (b.publish && undone.length) throw conflict(`Finish ${undone.length === 1 ? `“${undone[0].title}”` : `${undone.length} lessons`} before you publish.`);
  Object.assign(c, { status: b.publish ? "published" : "draft", publishedAt: b.publish ? iso() : c.publishedAt, updatedAt: iso() });
  return { course: c };
});
on("POST /courses/:id/lessons/:lesson/ai", ({ p, b }) => {
  const { l } = lessonIn(course(p[0]!), p[1]!), keyOf: Any = { lesson: "body", worksheet: "worksheet", quiz: "questions" };
  return ai(`course.${b.kind}`, { lesson: l.title, type: l.type, count: String(b.count ?? 4) }, (o) => { if (b.kind === "quiz") l.quiz = [...l.quiz, ...o.questions]; else l[keyOf[b.kind]] = o[keyOf[b.kind]]; return o; });
});
on("DELETE /courses/:id/students", ({ p, q }) => { removeFrom(f[`/api/courses/${p[0]}/students`].students, (s) => s.id === q.get("enrollment")); return ok; });

// Webinars
read("/webinars", () => ({ ...f["/api/webinars"], webinars: webinars().map((w) => webinar(w.id)) }));
on("POST /webinars", ({ b }) => { const id = uid(), w = { ...b, id, kit: null, status: "draft", url: `${siteUrl()}/webinars/${id}`, timezone: TZ, publishedAt: null, cancelledAt: null, updatedAt: iso() }; webinars().unshift(w); return { webinar: webinar(id) }; });
read("/webinars/realtime", () => new Promise(() => {})); // no live socket here: the pages check again by themselves
read("/webinars/:id", ({ p }) => ({ webinar: webinar(p[0]!) }));
on("PATCH /webinars/:id", ({ p, b }) => { Object.assign(webinar(p[0]!), b, { updatedAt: iso() }); return { webinar: webinar(p[0]!) }; });
on("DELETE /webinars/:id", ({ p }) => { removeFrom(webinars(), (w) => w.id === p[0]); return ok; });
on("POST /webinars/:id/publish", ({ p, b }) => { const w = webinar(p[0]!); if (b.publish && w.kind === "live" && !w.link) throw conflict("Add the meeting link before you publish."); Object.assign(w, { status: b.publish ? "published" : "draft", publishedAt: b.publish ? iso() : null });return { webinar: w }; });
on("POST /webinars/:id/cancel", ({ p }) => ({ webinar: Object.assign(webinar(p[0]!), { status: "cancelled", cancelledAt: iso() }) }));
on("POST /webinars/:id/kit", ({ p }) => { const w = webinar(p[0]!); return ai("webinar.kit", { title: w.title, format: WEBINAR_KINDS[w.kind as "live"], minutes: `${w.minutes} minutes` }, (kit) => (w.kit = kit)); });
read("/webinars/:id/registrants", ({ p }) => { webinar(p[0]!); return f[`/api/webinars/${p[0]}/registrants`]; });
on("DELETE /webinars/:id/registrants", ({ p, q }) => { removeFrom(f[`/api/webinars/${p[0]}/registrants`].registrants, (r) => r.id === q.get("registrant")); return ok; });
read("/webinars/:id/registrants/csv", ({ p }) => new Download("registrants.csv", "text/csv", ["Name,Email,Session", ...f[`/api/webinars/${p[0]}/registrants`].registrants.map((r: Any) => `"${r.name}","${r.email}","${r.sessionAt}"`)].join("\n")));
read("/webinars/:id/room", ({ p }) => room(p[0]!));
on("POST /webinars/:id/room", ({ p, b }) => {
  const r = room(p[0]!);
  if (b.action !== "endPoll" && b.action !== "hide" && b.action !== "answer" && !r.open) throw conflict("The room isn't open right now. It opens 15 minutes before the start.");
  if (b.action === "say") r.messages.push({ id: uid(), name: me().user.name, body: b.body, host: true, hidden: false, at: iso() });
  if (b.action === "hide") for (const m of [...r.messages, ...r.questions]) if (m.id === b.messageId) m.hidden = !m.hidden;
  if (b.action === "answer") for (const m of r.questions) if (m.id === b.messageId) m.answered = !m.answered;
  if (b.action === "poll") r.poll = { id: uid(), question: b.question, options: b.options.filter(Boolean), ended: false, results: b.options.filter(Boolean).map(() => 0), votes: 0 };
  if (b.action === "endPoll" && r.poll) r.poll.ended = true;
  return ok;
});

// Affiliate
on("POST /me/affiliate", () => { Object.assign(me().user, { isAffiliate: true, affiliateTermsCurrent: true }); return ok; });
on("POST /me/affiliate/invite", () => { me().user.affiliateInviteDismissed = true; return ok; });
on("POST /affiliate/swipe", ({ b }) => {
  const s = f["/api/affiliate/summary"], extra = b.note?.trim() ? `${b.note.trim()}\n\n` : "", words: Record<string, string[]> = {
    email: ["Subject: The tool behind my first launch\n\nHi,\n\nI put my first page, my emails and a week of posts together in one weekend. This is what I used to do it.", "Subject: If you keep putting off your launch\n\nHi,\n\nI did too. What helped was having one checklist and one place for everything.", "Subject: Friday to Sunday\n\nHi,\n\nOne weekend, ten steps, and a page people can sign up on. That's how mine went."],
    social: ["I launched my first free guide in one weekend. No five tools, no tech headache: one checklist and one place.", "You don't need a perfect website to start. You need one page, one free guide and one welcome email.", "What I'd tell myself a year ago: pick a weekend, follow the steps, press publish."],
    ad: ["Launch your first offer this weekend. One checklist, one place for your page, emails and posts.", "Still planning your launch? Do it step by step, from Friday to Sunday.", "Your page, your emails, your first week of posts. One weekend."],
  };
  return { variants: words[b.format]!.map((t) => `${extra}${t}\n\n${s.linkBase}${s.code}\n\n${AFFILIATE_DISCLOSURE}`), creditsCharged: spend("affiliate-swipe") };
});

// Community
on("GET /community/realtime", () => new Promise(() => {}));
read("/community/feed", () => ({ posts: com().pod ? feed() : [] }));
on("POST /community/posts", ({ b }) => { requirePod(); return newFeedPost({ body: b.body, kind: b.kind ?? "post" }); });
on("DELETE /community/posts/:id", ({ p }) => { removeFrom(feed(), (x) => x.id === p[0]); return ok; });
on("POST /community/posts/:id/cheer", ({ p }) => { const x = must(feed().find((y) => y.id === p[0])); x.cheered = !x.cheered; x.cheers += x.cheered ? 1 : -1; return { cheered: x.cheered }; });
on("POST /community/posts/:id/comments", ({ p, b }) => { must(feed().find((y) => y.id === p[0])).comments.push({ id: uid(), body: b.body, status: "visible", author: you(), createdAt: iso(), reported: false }); return { status: "visible" }; });
on("DELETE /community/comments/:id", ({ p }) => { for (const x of feed()) removeFrom(x.comments, (c) => c.id === p[0]); return ok; });
on("POST /community/reports", ({ b }) => {
  for (const x of feed()) { if (x.id === b.postId) x.reported = true; for (const c of x.comments) if (c.id === b.commentId) c.reported = true; }
  for (const id of circleIds()) for (const t of circle(id).threads) { if (t.id === b.threadId) t.reported = true; for (const r of t.replies) if (r.id === b.replyId) r.reported = true; }
  for (const r of f["/api/community/hot-seat"].mine.flatMap((m: Any) => m.reviews)) if (r.id === b.reviewId) r.reported = true;
  return ok;
});
on("POST /community/notices/:id/seen", () => ok);
on("POST /community/check-ins", ({ b }) => {
  const c = com(), fields = keep(b, ["wins", "committed", "did", "stuck", "next"]);
  if (!c.checkedInThisWeek) { c.checkedInThisWeek = true; c.streak++; c.checkIns.unshift({ id: uid(), week: c.thisWeek, ...fields }); } else Object.assign(c.checkIns[0], fields);
  const mine = c.pod?.members.find((m: Any) => m.you); if (mine) Object.assign(mine, { checkedInThisWeek: true, streak: c.streak });
  if (b.share && c.pod) newFeedPost({ kind: "checkin", checkIn: fields });
  return { shared: !!(b.share && c.pod) };
});
on("POST /community/goals", ({ b }) => { com().goals.unshift({ id: uid(), title: b.title, target: b.target ?? "", due: b.due || null, progress: 0, done: false }); return ok; });
on("PATCH /community/goals/:id", ({ p, b }) => { const g = must(com().goals.find((x: Any) => x.id === p[0])); Object.assign(g, b); if (b.progress !== undefined && b.done === undefined) g.done = b.progress >= 100; return ok; });
on("DELETE /community/goals/:id", ({ p }) => { removeFrom(com().goals, (g) => g.id === p[0]); return ok; });
on("PATCH /community/preferences", ({ b }) => {
  const c = com(), emails: Record<string, string> = { mentionEmails: "mentions", dmEmails: "dms", reviewEmails: "reviews", liveEmails: "live", challengeEmails: "challenges", digest: "digest" };
  for (const [k, v] of Object.entries(b)) {
    if (emails[k]) c.notifications[emails[k]] = v;
    else if (k === "goalmatesFindable") goals().findable = v;
    else if (k === "leaderboardHidden") f["/api/community/challenges"].leaderboard.hidden = v;
    else if (k === "shareMilestones") c.milestones.share = v;
    else if (k === "milestonePosts") c.milestones.posts = v;
  }
  return ok;
});
on("PATCH /community/partner", ({ b }) => { const p = com().pod; p.wantsPartner = b.wantsPartner; if (!b.wantsPartner) p.partner = { status: "off" }; else if (p.partner.status === "off") p.partner = { status: "waiting" }; return ok; });
on("POST /community/partner/end", () => { Object.assign(com().pod, { wantsPartner: false, partner: { status: "off" } }); return ok; });
on("POST /community/leave", () => { f["x:pod"] = com().pod; com().pod = null; f["/api/community/hot-seat"].inPod = false; return ok; });
on("POST /community/match", ({ b }) => ({ pods: [
  { id: f["x:pod"]?.id ?? "north-star", name: "North Star", members: 4, capacity: 6, reasons: ["Same launch month", b.timezone ? "Same time zone" : "Close time zone", "Similar goal"], best: true },
  { id: "early-birds", name: "Early Birds", members: 3, capacity: 6, reasons: ["Similar hours"], best: false },
] }));
on("POST /community/join", ({ b }) => { const pod = f["x:pod"]; com().pod = b.podId === "early-birds" ? { ...copyOf(pod), name: "Early Birds", id: "early-birds" } : pod; f["/api/community/hot-seat"].inPod = true; return ok; });
on("POST /community/bell/seen", ({ b }) => { const x = f["/api/community/bell"]; for (const i of x.items) if (!b.ids || b.ids.includes(i.id)) i.unread = false; x.unread = x.items.filter((i: Any) => i.unread).length; return ok; });

read("/community/circles", () => ({ circles: circleIds().map((id: string) => circle(id).circle) }));
for (const [what, joined] of [["join", true], ["leave", false]] as const) on(`POST /community/circles/:id/${what}`, ({ p }) => { const c = circle(p[0]!).circle; if (c.joined !== joined) { c.joined = joined; c.members += joined ? 1 : -1; } return ok; });
on("POST /community/circles/:id/threads", ({ p, b }) => { circle(p[0]!).threads.unshift({ id: uid(), title: b.title, body: b.body, status: "visible", author: you(), createdAt: iso(), reported: false, replies: [], pinned: false }); return { status: "visible" }; });
on("DELETE /community/circle-threads/:id", ({ p }) => { const { c, t } = threadIn(p[0]!); removeFrom(c.threads, (x) => x === t); return ok; });
on("POST /community/circle-threads/:id/replies", ({ p, b }) => { threadIn(p[0]!).t.replies.push({ id: uid(), body: b.body, status: "visible", author: you(), createdAt: iso(), reported: false }); return { status: "visible" }; });
on("DELETE /community/circle-replies/:id", ({ p }) => { for (const id of circleIds()) for (const t of circle(id).threads) removeFrom(t.replies, (r) => r.id === p[0]); return ok; });
on("POST /community/circle-resources/:id/vote", ({ p }) => { for (const id of circleIds()) for (const r of circle(id).resources) if (r.id === p[0]) { r.voted = !r.voted; r.votes += r.voted ? 1 : -1; } return ok; });

for (const [what, joined] of [["join", true], ["leave", false]] as const) on(`POST /community/challenges/:id/${what}`, ({ p }) => { const c = challenge(p[0]!); if (c.joined !== joined) { c.joined = joined; c.members += joined ? 1 : -1; if (!joined) c.doneDays = []; } return ok; });
for (const done of [true, false]) on(`${done ? "PUT" : "DELETE"} /community/challenges/:id/days/:day`, ({ p }) => {
  const c = challenge(p[0]!), day = Number(p[1]), set = new Set<number>(c.doneDays), v = f["/api/community/challenges"];
  if (done) set.add(day); else set.delete(day);
  const change = (set.size - c.doneDays.length) * 1;
  c.doneDays = [...set].sort((a, b) => a - b);
  for (const r of [...v.leaderboard.rows, v.leaderboard.you]) if (r?.you) { r.days += change; r.points += change; }
  const finished = c.doneDays.length === c.tasks.length, badge = v.badges.find((b: Any) => b.key === "seven-day-creator");
  if (finished && badge && !badge.earnedAt) badge.earnedAt = iso();
  return { doneDays: c.doneDays, finished };
});

on("POST /community/hot-seat/first-pass", ({ b }) => {
  const o = write("hotseat.first-pass", { criteria: b.criteria.join(", "), question: b.note || "None" });
  const review = `${o.points.map((x: Any) => `${x.criterion}: ${x.comment}`).join("\n")}\n\nOverall: ${o.overall}`;
  f["x:pass"] = review;
  return { id: uid(), review, creditsCharged: spend("hotseat.first-pass") };
});
on("POST /community/hot-seat", ({ b }) => {
  const h = f["/api/community/hot-seat"], a = h.assets.find((x: Any) => x.id === b.asset.id), page = funnel().pages.find((x: Any) => x.id === b.asset.id), lib = assets().find((x) => x.id === b.asset.id);
  const copy = page ? page.sections.flatMap((s: Any) => [s.props.headline, s.props.subhead, s.props.title, s.props.body, s.props.items]).filter(Boolean).map((t: string) => plainText(t)).join("\n\n") : lib?.body ?? "";
  h.mine.unshift({ id: uid(), asset: a?.title ?? "Your work", criteria: b.criteria, note: b.note ?? "", copy, aiReview: b.firstPassId ? f["x:pass"] : null, createdAt: iso(), closesAt: iso(14 * DAY), open: true, reviews: [] });
  h.limits.open++;
  return ok;
});
on("POST /community/hot-seat/:id/close", ({ p }) => { const h = f["/api/community/hot-seat"], r = must(h.mine.find((x: Any) => x.id === p[0])); if (r.open) { r.open = false; h.limits.open--; } return ok; });
on("POST /community/hot-seat/:id/reviews", ({ p, b }) => { must(f["/api/community/hot-seat"].pod.find((x: Any) => x.id === p[0])).myReview = { scores: b.scores, comment: b.comment, status: "visible" }; return { status: "visible" }; });

read("/community/live", () => live());
for (const going of [true, false]) on(`${going ? "POST" : "DELETE"} /community/live/:id/rsvp`, ({ p }) => { const s = liveOne(p[0]!); if (s.going !== going) { s.going = going; s.goingCount += going ? 1 : -1; if (s.goingNames) s.goingNames = going ? [...s.goingNames, me().user.name] : s.goingNames.filter((n: string) => n !== me().user.name); } return ok; });
on("POST /community/live/:id/replay", ({ p, b }) => { liveOne(p[0]!).replayUrl = b.replayUrl; return ok; });
on("PUT /community/pod-call", ({ b }) => { const c = f["/api/community/live"].podCall; Object.assign(c, b, { weekdayLabel: WEEKDAYS[b.weekday], hasLink: !!b.joinUrl, changedBy: { name: me().user.name, at: iso() } }); return ok; });
on("POST /community/calendar/reset", () => ok);

read("/community/messages/:id", ({ p }) => thread(p[0]!));
on("POST /community/messages/:id", ({ p, b }) => {
  const t = must(f[`/api/community/messages/${p[0]}`]), n = t.messages.filter((m: Any) => m.mine).length;
  t.messages.push({ id: uid(), body: b.body, mine: true, at: iso(), removed: false, reply: n });
  dmPerson(p[0]!).last = { body: b.body, mine: true, at: iso() };
  return ok;
});
on("PATCH /community/messages/:id", ({ p, b }) => { dmPerson(p[0]!).muted = b.muted; f[`/api/community/messages/${p[0]}`].muted = b.muted; return ok; });
for (const block of [true, false]) on(`${block ? "PUT" : "DELETE"} /community/blocks/:id`, ({ p }) => { dmPerson(p[0]!).blocked = block ? "you" : null; Object.assign(f[`/api/community/messages/${p[0]}`], { blockedByYou: block, canSend: !block, cantSend: block ? "You blocked this person. Unblock them to write." : null }); return ok; });

read("/community/goalmates", () => goalList());
on("POST /community/goalmates", ({ b }) => newGoal(b));
read("/community/goalmates/people", ({ q }) => ({ people: findPeople(q.get("q") ?? "", q.get("session") ?? "") }));
read("/community/goalmates/:id", ({ p }) => goalView(p[0]!));
on("POST /community/goalmates/:id/heartbeat", () => ok);
on("POST /community/goalmates/:id/invite", ({ p, b }) => { const s = session(p[0]!).session; for (const id of b.ids) { const x = [...dm().people, ...PEOPLE.map((y) => ({ ...y, id: `demo-${y.name}` }))].find((y: Any) => y.id === id); if (x) s.people.push({ id, name: x.name, status: "invited", host: false, you: false }); } const u = goals().upcoming.find((x: Any) => x.id === s.id); if (u) u.people = s.people; return s; });
on("POST /community/goalmates/:id/join", ({ p }) => {
  const g = goals(), v = session(p[0]!), s = v.session, i = g.invitations.findIndex((x: Any) => x.id === s.id);
  Object.assign(s, { you: "joined", canJoin: false }); for (const x of s.people) if (x.you) x.status = "joined";
  v.room ??= { people: s.people.map(roomPerson), goals: [], chat: [], checkedOut: false, completed: false };
  if (i >= 0) g.invitations.splice(i, 1);
  if (!g.upcoming.some((x: Any) => x.id === s.id)) g.upcoming.push(s);
  return s;
});
for (const what of ["decline", "leave", "cancel"]) on(`POST /community/goalmates/:id/${what}`, ({ p }) => { const g = goals(), s = session(p[0]!).session; removeFrom(g.invitations, (x) => x.id === s.id); removeFrom(g.upcoming, (x) => x.id === s.id); if (what === "cancel") s.cancelled = true; s.you = what === "decline" ? "declined" : "none"; return s; });
on("POST /community/goalmates/:id/goals", ({ p, b }) => { session(p[0]!).room.goals.push({ id: uid(), ownerId: me().workspace.id, text: b.text, done: false, mine: true }); return ok; });
const goalWith = (id: string) => must(Object.entries(f).find(([k, v]) => k.startsWith("/api/community/goalmates/") && v.room?.goals.some((g: Any) => g.id === id))?.[1] as Any, "This goal").room;
on("PATCH /community/goalmates/goals/:goal", ({ p, b }) => { Object.assign(goalWith(p[0]!).goals.find((g: Any) => g.id === p[0]), b); return ok; });
on("DELETE /community/goalmates/goals/:goal", ({ p }) => { removeFrom(goalWith(p[0]!).goals, (g) => g.id === p[0]); return ok; });
on("POST /community/goalmates/:id/chat", ({ p, b }) => { session(p[0]!).room.chat.push({ id: uid(), author: me().user.name, authorId: me().workspace.id, body: b.body, at: iso(), mine: true }); return ok; });
on("POST /community/goalmates/:id/kudos", ({ p, b }) => { const x = must(session(p[0]!).room.people.find((y: Any) => y.id === b.to)); if (!x.kudosFromMe) { x.kudosFromMe = true; x.kudos++; } return ok; });
on("POST /community/goalmates/:id/checkout", ({ p }) => { const r = session(p[0]!).room; Object.assign(r, { checkedOut: true, completed: true }); Object.assign(r.people.find((x: Any) => x.you), { checkedOut: true, completed: true }); goals().completed++; return ok; });

// Settings
const account = () => f["/api/account"];
on("POST /account/reauth", () => ({ validUntil: iso(600_000) }));
on("POST /account/reauth/code", () => ({ sentTo: account().profile.email }));
on("PATCH /account/profile", ({ b }) => { account().profile.name = b.name; me().user.name = b.name; return account().profile; });
on("POST /account/photo", async ({ form }) => (me().user.image = account().profile.image = await upload(form), account().profile));
on("DELETE /account/photo", () => { me().user.image = account().profile.image = null; return account().profile; });
on("POST /account/email", ({ b }) => { account().profile.pendingEmail = b.email; return { pendingEmail: b.email }; });
on("DELETE /account/email", () => { account().profile.pendingEmail = null; return ok; });
on("POST /account/password", () => Object.assign(account().methods, { password: true }));
on("DELETE /account/methods/:m", ({ p }) => Object.assign(account().methods, { [p[0]!]: false }));
on("PUT /account/methods/magic-link", ({ b }) => Object.assign(account().methods, { magicLink: b.enabled }));
on("POST /account/sessions/revoke-others", () => { const s = f["/api/account/sessions"], n = s.sessions.length; s.sessions = s.sessions.filter((x: Any) => x.current); return { signedOut: n - s.sessions.length }; });
on("DELETE /account/sessions/:id", ({ p }) => { removeFrom(f["/api/account/sessions"].sessions, (x) => x.id === p[0]); return ok; });
on("PUT /account/email-prefs", ({ b }) => Object.assign(account().emailPrefs, b));
on("POST /account/export", () => ({ export: (account().export = { id: uid(), status: "done", createdAt: iso(), finishedAt: iso(), expiresAt: iso(DAY), sizeBytes: 48_213, downloadable: true, nextAllowedAt: iso(DAY) }) }));
read("/account/export/:id/download", () => new Download("freedom-portal-demo-export.json", "application/json", JSON.stringify({ note: "Sample export from the demo", people: people().length, library: assets().map((a) => a.title) }, null, 2)));
on("PUT /workspace/sender", ({ b }) => { const s = f["/api/workspace/sender"], name = b.name?.trim() || me().workspace.name; Object.assign(s, { name, custom: !!b.name?.trim() }); Object.assign(me().workspace, { senderName: name }); f["/api/email-senders"].senders[0].name = name; return s; });
on("PUT|PATCH /workspace/.*", ({ b }) => { Object.assign(me().workspace, keep(b, ["postalAddress", "timezone"])); return ok; });

const senders = () => f["/api/email-senders"], mailDomains = () => f["/api/email-domains"].domains;
on("POST /email-senders", ({ b }) => { const d = must(mailDomains().find((x: Any) => x.id === b.domainId)), s = { id: uid(), address: `${b.localPart}@${d.domain}`, name: b.name, domainId: d.id, ready: d.status === "ready", note: d.status === "ready" ? null : "Its domain isn't ready yet." }; senders().senders.push(s); return s; });
on("PUT /email-senders/default", ({ b }) => Object.assign(senders(), { defaultId: b.id }));
on("PATCH /email-senders/:id", ({ p, b }) => Object.assign(must(senders().senders.find((s: Any) => s.id === p[0])), { name: b.name }));
on("DELETE /email-senders/:id", ({ p }) => { removeFrom(senders().senders, (s) => s.id === p[0]); if (senders().defaultId === p[0]) senders().defaultId = null; return ok; });
on("POST /email-domains", ({ b }) => {
  const domain = String(b.domain).trim().toLowerCase();
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(domain)) throw bad("Type a domain like example.com.");
  const d = { id: uid(), domain, status: "pending", paused: false, pausedBy: null, heldElsewhere: false, problem: null, receivesMail: true, checkedAt: null, usedBy: 0, records: [{ type: "TXT", host: "fp._domainkey", name: `fp._domainkey.${domain}`, value: "v=DKIM1; k=rsa; p=DEMO-KEY" }, { type: "TXT", host: "_dmarc", name: `_dmarc.${domain}`, value: "v=DMARC1; p=none" }] };
  mailDomains().push(d); return d;
});
on("POST /email-domains/:id/check", ({ p }) => Object.assign(must(mailDomains().find((d: Any) => d.id === p[0])), { checkedAt: iso(), problem: "We can't see the records yet. They can take an hour to show up." }));
on("DELETE /email-domains/:id", ({ p }) => { removeFrom(mailDomains(), (d) => d.id === p[0]); return { ok: true, switched: 0 }; });
on("POST /keys", ({ b }) => { const tail = uid().replace(/-/g, ""), key = { id: uid(), name: b.name, access: b.access, prefix: "demo_key", createdAt: iso(), lastUsedAt: null, paused: false }; f["/api/keys"].keys.unshift(key); return { key, secret: `demo_key_${tail}` }; });
on("DELETE /keys/:id", ({ p }) => { removeFrom(f["/api/keys"].keys, (k) => k.id === p[0]); return ok; });
const hooks = () => f["/api/webhook-endpoints"];
on("POST /webhook-endpoints", ({ b }) => { if (!/^https:\/\//.test(b.url)) throw bad("Use an https address."); const e = { id: uid(), url: b.url, events: ["lead.created"], createdAt: iso(), disabled: null, disabledAt: null, failingSince: null, lastSuccessAt: null }; hooks().endpoints.push(e); return { endpoint: e, secret: `demo_secret_${uid().slice(0, 8)}` }; });
on("PATCH /webhook-endpoints/:id", ({ p, b }) => { Object.assign(must(hooks().endpoints.find((e: Any) => e.id === p[0])), { disabled: b.enabled ? null : "member", disabledAt: b.enabled ? null : iso() }); return ok; });
on("DELETE /webhook-endpoints/:id", ({ p }) => { removeFrom(hooks().endpoints, (e) => e.id === p[0]); return ok; });
on("POST /webhook-endpoints/:id/test", ({ p }) => { const e = must(hooks().endpoints.find((x: Any) => x.id === p[0])), d = { id: uid(), endpointId: e.id, url: e.url, eventType: "lead.created", test: true, status: "delivered", attempts: 1, responseStatus: 200, error: null, createdAt: iso(), lastAttemptAt: iso(), nextAttemptAt: null }; hooks().deliveries.unshift(d); e.lastSuccessAt = iso(); return { delivery: d }; });

// Plan and billing: the plan changes here, and nobody is charged.
const billing = () => f["/api/billing"], details = () => f["/api/billing/details"];
const priceOf = (plan: string, interval: string) => must(f["/api/plans"].plans.find((x: Any) => x.key === plan)).prices[interval] * 100;
read("/billing/plan", ({ q }) => {
  const plan = q.get("plan")!, interval = q.get("interval")!, price = priceOf(plan, interval), now = priceOf(billing().plan, billing().interval), left = Math.max(0, (Date.parse(billing().currentPeriodEnd) - Date.now()) / (30 * DAY));
  const when = price > now ? "now" : "later", charge = Math.round(price * (interval === billing().interval ? Math.min(1, left) : 1)), credit = Math.round(now * Math.min(1, left));
  return { plan, interval, when, currency: "usd", price, due: when === "now" ? Math.max(0, charge - credit) : 0, charge: when === "now" ? charge : 0, credit: when === "now" ? credit : 0, balance: 0, nextPayment: billing().currentPeriodEnd, prorationDate: Math.floor(Date.now() / 1000) };
});
on("PUT /billing/plan", ({ b }) => {
  if (b.when === "later") { details().change = { plan: b.plan, interval: b.interval, at: billing().currentPeriodEnd }; return ok; }
  const plan = f["/api/plans"].plans.find((x: Any) => x.key === b.plan), c = f["/api/credits"];
  c.balance += Math.max(0, plan.limits.credits - c.allowance); c.allowance = plan.limits.credits;
  Object.assign(billing(), { plan: b.plan, interval: b.interval }); Object.assign(me().workspace, { plan: b.plan, interval: b.interval });
  for (const l of billing().limits) if (plan.limits[l.key] !== undefined) l.limit = plan.limits[l.key];
  Object.assign(details(), { change: null, price: { amount: b.price, currency: "usd" } });
  return ok;
});
on("DELETE /billing/plan", () => { details().change = null; return ok; });
on("PUT /billing/renewal", ({ b }) => { billing().cancelAtPeriodEnd = !b.renews; return ok; });
on("PUT /billing/details", ({ b }) => (details().contact = b));
on("POST /billing/confirm", () => ({ state: "confirmed" }));
on("POST /billing/checkout", () => { billing().status = "active"; return { url: `${location.pathname}#/` }; });

// Calendar files
const ics = (title: string, startsAt: string, minutes: number) => { const z = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, ""); const s = new Date(startsAt); return new Download("session.ics", "text/calendar", ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Freedom Portal demo//EN", "BEGIN:VEVENT", `UID:${uid()}`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(s)}`, `DTEND:${z(new Date(s.getTime() + minutes * 60_000))}`, `SUMMARY:${title}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n")); };
read("/community/goalmates/:id/ics", ({ p }) => { const s = session(p[0]!).session; return ics(s.title, s.startsAt, s.minutes); });
read("/community/live/:id/ics", ({ p }) => { const s = liveOne(p[0]!); return ics(s.title, s.startsAt, s.minutes); });
read("/signup/calendar.ics", () => ics("Launch weekend", atLocal(me().workspace.launchStartsOn, "18:00"), 120));

/** Fixed paths win over ones with a placeholder, whatever order they were written in. */
export async function answer(method: string, url: URL, body: Any, form?: FormData): Promise<unknown> {
  const hits = table.filter((r) => r.method === method && r.re.test(url.pathname));
  const hit = hits.find((r) => !r.re.source.includes("([^/]+)") && !r.re.source.includes(".*")) ?? hits.at(-1);
  if (!S.signedIn && !/^\/api\/(auth|me$|plans|auth-options|referral|username)/.test(url.pathname)) throw new Refused(401, "UNAUTHENTICATED", "Sign in first");
  if (hit) return hit.run({ p: (url.pathname.match(hit.re) ?? []).slice(1).map(decodeURIComponent), q: url.searchParams, b: body ?? {}, form });
  if (method === "GET") {
    const known = f[url.pathname + url.search] ?? f[url.pathname];
    if (known !== undefined) return known;
    throw gone();
  }
  throw demoOnly();
}
