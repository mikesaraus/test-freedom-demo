// The sample member's public site (her pages, webinar sign-up and courses), from the same data as the app: what's
// changed and published in the demo shows here.
import "@portal/index.css";
import "./mock/install";
import { LivePage, brandOf, formatDate, formatTime } from "@shared";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { S, TZ, save, type Any } from "./mock/data";
import { published, register, signUp, site } from "./mock/routes";

const ink = "#1f2933", muted = "#52606d", accent = "#0b7285", line = "#d9e2ec";
const input = "min-h-11 w-full rounded-lg border bg-white px-3 text-base";
const when = (d: string) => `${formatDate(d, "weekday", TZ)} at ${formatTime(d, TZ)} (${TZ})`;
const go = (path: string) => { location.hash = `#${path}`; };

const Button = ({ children }: { children: ReactNode }) => <button type="submit" className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-4 text-sm font-semibold text-white" style={{ background: accent }}>{children}</button>;
const Card = ({ children }: { children: ReactNode }) => <section className="rounded-xl border bg-white p-5" style={{ borderColor: line }}>{children}</section>;
const Good = ({ children }: { children: ReactNode }) => <p role="status" className="rounded-lg px-4 py-3 text-sm font-medium" style={{ background: "#e3f9e5", color: "#1e6b34" }}>{children}</p>;
const Link = ({ to, children, className = "" }: { to: string; children: ReactNode; className?: string }) => <a href={`#${to}`} className={`underline ${className}`} style={{ color: accent }}>{children}</a>;

function Text({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-3 text-[16px] leading-relaxed">
      {text.trim().split(/\n\s*\n/).map((b, i) => b.split("\n").every((l) => /^\s*[-*•]\s+/.test(l))
        ? <ul key={i} className="list-disc pl-6">{b.split("\n").map((l, j) => <li key={j}>{l.replace(/^\s*[-*•]\s+/, "")}</li>)}</ul>
        : <p key={i} className="whitespace-pre-line">{b}</p>)}
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-[#f5f7fa]" style={{ color: ink, colorScheme: "light" }}>
      <header className="border-b bg-white" style={{ borderColor: line }}><div className="mx-auto max-w-3xl px-5 py-4"><a href="#/" className="font-semibold">{site.name()}</a></div></header>
      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-8">{children}</main>
      <footer className="mx-auto max-w-3xl px-5 pb-24 text-xs" style={{ color: muted }}><a href="#/" className="underline">{site.name()}&apos;s site</a></footer>
    </div>
  );
}

function Missing({ title = "Page not found", text = "This page isn't here." }) {
  return <main className="grid min-h-dvh place-items-center bg-white px-6 text-center" style={{ color: ink, colorScheme: "light" }}><div><h1 className="text-3xl font-semibold">{title}</h1><p className="mt-2" style={{ color: muted }}>{text}</p></div></main>;
}

function Who({ button, note, children, onJoin }: { button: string; note: string; children?: ReactNode; onJoin: (name: string, email: string, form: FormData) => void }) {
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const d = new FormData(e.currentTarget); onJoin(String(d.get("name") || "New visitor"), String(d.get("email")), d); };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {children}
      <label className="flex flex-col gap-1 text-sm font-medium">Your name<input name="name" maxLength={100} className={input} style={{ borderColor: line }} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium">Email<input name="email" type="email" required maxLength={254} className={input} style={{ borderColor: line }} /></label>
      <div><Button>{button}</Button></div>
      <p className="text-xs" style={{ color: muted }}>{note}</p>
    </form>
  );
}

function Page({ slug }: { slug: string }) {
  const pub = published(), page = pub?.pages.find((p: Any) => p.slug === slug);
  // The page's own form and menu use server addresses; here they stay in the demo.
  useEffect(() => {
    const send = (e: Event) => {
      const form = e.target as HTMLFormElement;
      e.preventDefault();
      e.stopPropagation();
      const d = new FormData(form), email = String(d.get("email") ?? "");
      if (!email || !page) return;
      signUp(email, String(d.get("name") ?? ""), page.name);
      save();
      const next = pub!.pages[pub!.pages.indexOf(page) + 1];
      if (next) go(`/${next.slug}`);
    };
    const click = (e: MouseEvent) => {
      const href = (e.target as Element).closest?.("a")?.getAttribute("href");
      if (href?.startsWith("/")) { e.preventDefault(); go(href); }
      else if (href?.startsWith("#") && !href.startsWith("#/")) { e.preventDefault(); document.getElementById(href.slice(1))?.scrollIntoView({ behavior: "smooth" }); }
    };
    document.addEventListener("submit", send, true);
    document.addEventListener("click", click, true);
    return () => { document.removeEventListener("submit", send, true); document.removeEventListener("click", click, true); };
  }, [page, pub]);
  if (!pub) return <Missing title="Coming soon" text="This page isn't published yet. Check back shortly." />;
  if (!page) return <Missing />;
  const next = pub.pages[pub.pages.indexOf(page) + 1]?.slug ?? "";
  return <LivePage page={page} brand={brandOf(pub.brand)} optin={{ action: "#", funnelId: "demo", next }} sender={site.name()} pages={pub.pages} logo={pub.brand.brandLogo || null} />;
}

function Webinar({ id }: { id: string }) {
  const [done, setDone] = useState(false), w = site.webinar(id), label = site.label(w.kind);
  return (
    <Shell>
      <div className="flex flex-col gap-3">
        <p className="text-sm font-medium" style={{ color: muted }}>Free webinar with {site.name()}</p>
        <h1 className="text-3xl font-semibold break-words">{w.title}</h1>
        {label && <span className="inline-flex w-fit rounded-full px-3 py-1 text-xs font-semibold" style={{ background: "#e6f6f8", color: "#0b525b" }}>{label}</span>}
        <p>{w.kind !== "evergreen" && w.startsAt ? `${when(w.startsAt)} · ` : ""}{w.minutes} minutes</p>
      </div>
      {w.summary && <Text text={w.summary} />}
      {done ? <Good>You&apos;re registered. In the real app, an email with the join page is on its way.</Good>
        : w.status !== "published" || w.ended ? <Card><p>Registration for this webinar is closed.</p></Card>
        : (
          <Card>
            <Who button="Save my seat" note="You'll get the reminder emails for this webinar. Every email has a link to stop them." onJoin={(name, email, d) => { register(id, name, email, String(d.get("session") ?? "")); save(); setDone(true); }}>
              {w.kind === "evergreen" && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1 text-sm font-medium">Pick a time</legend>
                  {w.sessions.map((s: string, i: number) => <label key={s} className="flex min-h-11 items-center gap-3 rounded-lg border px-3" style={{ borderColor: line }}><input type="radio" name="session" value={s} defaultChecked={i === 0} />{when(s)}</label>)}
                </fieldset>
              )}
            </Who>
          </Card>
        )}
    </Shell>
  );
}

const joined = (id: string) => S.learn.joined.includes(id);
const isDone = (id: string) => S.learn.done[id] !== undefined;
const kind: Record<string, string> = { text: "Lesson", assignment: "Assignment", quiz: "Quiz" };

function Courses() {
  return <Shell><h1 className="text-3xl font-semibold">Courses</h1>{site.courses().map((c: Any) => <Card key={c.id}><h2 className="text-lg font-semibold"><Link to={`/learn/${c.id}`}>{c.title}</Link></h2><p className="mt-1 text-sm" style={{ color: muted }}>{c.lessons} lessons</p></Card>)}</Shell>;
}

function Course({ id }: { id: string }) {
  const [, redraw] = useState(0), c = site.course(id), all = c.modules.flatMap((m: Any) => m.lessons), done = all.filter((l: Any) => isDone(l.id)).length, next = all.find((l: Any) => !isDone(l.id));
  if (c.status !== "published") return <Missing title="Coming soon" text="This course isn't published yet." />;
  return (
    <Shell>
      <div><Link to="/learn" className="text-sm">All courses</Link><h1 className="mt-2 text-3xl font-semibold">{c.title}</h1>{c.goal && <p className="mt-2 text-lg" style={{ color: muted }}>{c.goal}</p>}</div>
      <Card>
        {joined(id) ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3"><p className="font-medium">{done} of {all.length} lessons done</p>{next ? <Link to={`/learn/${id}/${next.id}`} className="text-sm font-semibold">{done ? "Continue" : "Start"}: {next.title}</Link> : <span className="text-sm font-semibold" style={{ color: "#1e6b34" }}>You finished the course. Well done!</span>}</div>
            <div className="mt-3 h-2 overflow-hidden rounded-full" style={{ background: line }} role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={all.length} aria-label="Course progress"><div className="h-full rounded-full" style={{ width: `${(done / Math.max(1, all.length)) * 100}%`, background: accent }} /></div>
          </>
        ) : (
          <>
            {c.audience && <p className="mb-4" style={{ color: muted }}><b className="font-medium">Who it&apos;s for:</b> {c.audience}</p>}
            <h2 className="mb-3 text-lg font-semibold">Join free</h2>
            <Who button="Join the course" note="In the real app you get a sign-in link by email. In the demo you go straight in." onJoin={() => { S.learn.joined.push(id); save(); redraw((n) => n + 1); }} />
          </>
        )}
      </Card>
      {c.modules.map((m: Any, i: number) => (
        <Card key={m.id}>
          <h2 className="text-lg font-semibold">Module {i + 1}: {m.title}</h2>
          {m.outcome && <p className="mt-1 text-sm" style={{ color: muted }}>{m.outcome}</p>}
          <ul className="mt-3 flex flex-col">{m.lessons.map((l: Any) => <li key={l.id} className="flex items-center justify-between gap-3 border-t py-2.5" style={{ borderColor: line }}>{joined(id) ? <Link to={`/learn/${id}/${l.id}`}>{l.title}</Link> : <span>{l.title}</span>}<span className="shrink-0 text-xs" style={{ color: muted }}>{isDone(l.id) ? "Done ✓" : kind[l.type]}</span></li>)}</ul>
        </Card>
      ))}
    </Shell>
  );
}

function Lesson({ id, lesson }: { id: string; lesson: string }) {
  const [, redraw] = useState(0), c = site.course(id), all = c.modules.flatMap((m: Any) => m.lessons), at = all.findIndex((l: Any) => l.id === lesson), l = all[at];
  if (!l || !joined(id)) return <Course id={id} />;
  const mark = (v: unknown) => { if (v === undefined) delete S.learn.done[l.id]; else S.learn.done[l.id] = v; save(); redraw((n) => n + 1); scrollTo(0, 0); }, answers = S.learn.done[l.id] as number[] | undefined;
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const d = new FormData(e.currentTarget); mark(l.quiz.map((_: Any, i: number) => Number(d.get(`q${i}`)))); };
  return (
    <Shell>
      <div><Link to={`/learn/${id}`} className="text-sm">{c.title}</Link><h1 className="mt-2 text-3xl font-semibold">{l.title}</h1></div>
      {(l.body || l.worksheet) && <Card>{l.body && <Text text={l.body} />}{l.worksheet && <div className="mt-6 border-t pt-5" style={{ borderColor: line }}><h2 className="mb-2 text-lg font-semibold">Worksheet</h2><Text text={l.worksheet} /></div>}</Card>}
      {l.type === "quiz" ? answers ? (
        <Card>
          <h2 className="text-lg font-semibold">Your answers · {l.quiz.filter((q: Any, i: number) => q.correct === answers[i]).length}/{l.quiz.length}</h2>
          <ol className="mt-4 flex flex-col gap-5">{l.quiz.map((q: Any, i: number) => <li key={i}><p className="font-medium">{i + 1}. {q.q}</p>{q.options.map((o: string, j: number) => <p key={j} className="mt-1 rounded-md px-3 py-2 text-sm" style={{ background: q.correct === j ? "#e3f9e5" : answers[i] === j ? "#fde8e8" : "transparent", color: q.correct === j ? "#1e6b34" : answers[i] === j ? "#9b1c1c" : muted }}>{o}{q.correct === j ? " · right answer" : ""}{answers[i] === j ? " · your answer" : ""}</p>)}</li>)}</ol>
          <button type="button" className="mt-5 cursor-pointer text-sm font-semibold underline" style={{ color: accent }} onClick={() => mark(undefined)}>Take it again</button>
        </Card>
      ) : (
        <Card>
          <form onSubmit={submit} className="flex flex-col gap-6">
            {l.quiz.map((q: Any, i: number) => <fieldset key={i} className="flex flex-col gap-2"><legend className="mb-2 font-medium">{i + 1}. {q.q}</legend>{q.options.map((o: string, j: number) => <label key={j} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3" style={{ borderColor: line }}><input type="radio" name={`q${i}`} value={j} required className="size-4" />{o}</label>)}</fieldset>)}
            <div><Button>Submit answers</Button></div>
          </form>
        </Card>
      ) : isDone(l.id) ? <Good>Done ✓</Good> : <form onSubmit={(e) => { e.preventDefault(); mark(true); }}><Button>Mark as done</Button></form>}
      <nav className="flex justify-between gap-3 text-sm font-semibold" aria-label="Lessons">{all[at - 1] ? <Link to={`/learn/${id}/${all[at - 1].id}`}>← Previous</Link> : <span />}{all[at + 1] ? <Link to={`/learn/${id}/${all[at + 1].id}`}>Next →</Link> : <Link to={`/learn/${id}`}>Course page</Link>}</nav>
    </Shell>
  );
}

function Site() {
  const [path, setPath] = useState(() => location.hash.slice(1) || "/");
  useEffect(() => {
    const f = () => { setPath(location.hash.slice(1) || "/"); scrollTo(0, 0); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  const [a = "", b, c] = path.split("?")[0]!.split("/").filter(Boolean);
  if (a === "webinars" && b) return site.has("webinar", b) ? <Webinar key={b} id={b} /> : <Missing />;
  if (a === "learn" && b && !site.has("course", b)) return <Missing />;
  if (a === "learn") return c ? <Lesson key={c} id={b!} lesson={c} /> : b ? <Course key={b} id={b} /> : <Courses />;
  return <Page key={a} slug={a} />;
}

createRoot(document.getElementById("root")!).render(<Site />);
