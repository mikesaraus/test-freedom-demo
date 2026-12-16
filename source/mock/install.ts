// The demo's stand-in for the server: takes the app's /api calls, links and files, all in this browser.
import { S, reset, save } from "./data";
import { Download, ONLY_REAL, Refused, Stream, answer } from "./routes";

const realFetch = window.fetch.bind(window);
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The answer arrives in pieces, as the real AI's does, then the finished one. */
function stream({ text, output, credits }: Stream, signal?: AbortSignal | null) {
  const body = JSON.stringify(text), size = Math.max(16, Math.ceil(body.length / 40)), enc = new TextEncoder();
  const frame = (event: string, data: unknown) => enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  return new Response(new ReadableStream({
    async start(out) {
      for (let i = 0; i < body.length && !signal?.aborted; i += size) {
        out.enqueue(frame("text", { text: body.slice(i, i + size) }));
        await wait(28);
      }
      if (!signal?.aborted) out.enqueue(frame("done", { runId: crypto.randomUUID(), output, model: "sample-ai", creditsCharged: credits, profileVersion: S.f["/api/profile"].version }));
      out.close();
    },
  }), { headers: { "content-type": "text/event-stream" } });
}

async function call(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const given = input instanceof Request ? input : null, url = new URL(given?.url ?? String(input), location.href);
  if (url.origin !== location.origin || !url.pathname.includes("/api/")) return realFetch(input, init);
  url.pathname = url.pathname.slice(url.pathname.indexOf("/api/"));
  const method = (init.method ?? given?.method ?? "GET").toUpperCase(), raw = init.body ?? (given && method !== "GET" ? await given.text() : undefined);
  try {
    const form = raw instanceof FormData ? raw : undefined, result = await answer(method, url, typeof raw === "string" && raw ? JSON.parse(raw) : undefined, form);
    if (method !== "GET" || url.pathname.includes("/messages/")) save();
    if (result instanceof Stream) return stream(result, init.signal);
    if (result instanceof Download) return new Response(result.body, { headers: { "content-type": result.type, "x-name": encodeURIComponent(result.name) } });
    await wait(method === "GET" ? 40 : 160);
    return json(result ?? null);
  } catch (e) {
    if (e instanceof Refused) return json({ error: { code: e.code, message: e.message } }, e.status);
    console.error(e);
    return json({ error: { code: "DEMO", message: "That didn't work in the demo. Please try something else." } }, 500);
  }
}
window.fetch = call as typeof fetch;

/* ---------- Pictures the visitor adds stay in this browser ---------- */

const setAttribute = Element.prototype.setAttribute;
HTMLImageElement.prototype.setAttribute = function (name: string, value: string) {
  setAttribute.call(this, name, name === "src" && S.files[value] ? S.files[value]! : value);
};

/* ---------- Links ---------- */

let box: HTMLElement | null = null, hide = 0;
export function say(message: string) {
  box ??= document.body.appendChild(Object.assign(document.createElement("div"), { className: "demo-say" }));
  box.setAttribute("role", "status");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(hide);
  hide = window.setTimeout(() => { box!.hidden = true; }, 4000);
}

declare const __DEMO_BUILD__: string;
const DEMO_SITE = "danareyes.freedom-portal.com";
const here = new URL("./", document.baseURI);
/** Where a link of the app goes in the demo: the member's public pages are in the demo too; null: only in the real app. */
function target(href: string): string | null | undefined {
  const u = new URL(href, location.href);
  if (u.host === DEMO_SITE) return new URL(`site.html?v=${__DEMO_BUILD__}#${u.pathname}`, here).href;
  if (u.host.endsWith("freedom-portal.com") && u.origin !== location.origin) return null;
  if (u.host === "example.com" || u.host.endsWith(".example.com")) return null;
  if (u.origin === location.origin && /^\/(terms|privacy|refunds)$/.test(u.pathname)) return null;
  return undefined;
}

async function download(href: string, name?: string) {
  const res = await call(href);
  if (!res.ok) return say((await res.json()).error.message);
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(await res.blob()), download: name || decodeURIComponent(res.headers.get("x-name") ?? "download") });
  a.dataset.demo = "file";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

window.addEventListener("click", (e) => {
  const a = (e.target as Element | null)?.closest?.("a");
  if (!a || a.dataset.demo || a.getAttribute("href")?.startsWith("#")) return;
  const u = new URL(a.href, location.href);
  if (u.origin === location.origin && u.pathname.startsWith("/api/")) {
    e.preventDefault();
    if (S.files[u.pathname]) Object.assign(document.createElement("a"), { href: S.files[u.pathname], download: a.download }).click();
    else void download(a.href, a.download);
    return;
  }
  const to = target(a.href);
  if (to === null) { e.preventDefault(); say(ONLY_REAL); }
  else if (to) { e.preventDefault(); window.open(to, "_blank"); }
}, true);
// A link made and clicked by the app itself isn't in the page, so it doesn't reach the listener above.
const click = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function () {
  const u = new URL(this.href, location.href);
  if (!this.dataset.demo && !this.isConnected && u.origin === location.origin && u.pathname.startsWith("/api/")) return void download(this.href, this.download);
  click.call(this);
};

const openWindow = window.open.bind(window);
window.open = (href, name, features) => {
  const u = href ? new URL(String(href), location.href) : null;
  if (u?.origin === location.origin && u.pathname.startsWith("/api/")) { void download(u.href); return null; }
  return openWindow(href, name, features);
};

/* ---------- "This is a demo" ---------- */

const style = document.createElement("style");
style.textContent = `
.demo-pill,.demo-say{position:fixed;z-index:60;font:500 12.5px/1.3 Lexend,system-ui,sans-serif;background:#0e1519;color:#fff;box-shadow:0 4px 18px rgb(0 0 0/.28);border:1px solid rgb(255 255 255/.16)}
.demo-pill{right:16px;bottom:16px;display:flex;align-items:center;gap:2px;border-radius:99px;padding:3px 4px 3px 13px}
.demo-pill button{min-height:32px;padding:0 10px;border-radius:99px;color:#fff;font:inherit;cursor:pointer;background:none;border:0}
.demo-pill button:first-of-type{text-decoration:underline;text-underline-offset:3px}
.demo-pill button:hover{background:rgb(255 255 255/.14)}
.demo-pill button:focus-visible{outline:2px solid #7ddbe8;outline-offset:1px}
.demo-say{left:50%;transform:translateX(-50%);bottom:76px;border-radius:10px;padding:11px 16px;font-size:14px;max-width:min(92vw,420px);text-align:center;z-index:90}
body:has([role=dialog]) .demo-pill{display:none}
nav[aria-label="Community sections"] a{position:relative}
@media(max-width:1023px){.demo-pill{right:10px;bottom:calc(74px + env(safe-area-inset-bottom))}.demo-say{bottom:130px}}`;
document.head.append(style);

if (!sessionStorage.getItem("freedom-demo-pill")) {
  const pill = document.body.appendChild(Object.assign(document.createElement("div"), { className: "demo-pill" }));
  pill.append("Demo · sample data");
  const again = Object.assign(document.createElement("button"), { type: "button", textContent: "Reset", title: "Start the demo again with the first sample data" });
  const close = Object.assign(document.createElement("button"), { type: "button", textContent: "✕" });
  close.setAttribute("aria-label", "Hide this note");
  again.onclick = reset;
  close.onclick = () => { sessionStorage.setItem("freedom-demo-pill", "off"); pill.remove(); };
  pill.append(again, close);
}

// Other tabs of the demo (the public site) see and make changes too.
window.addEventListener("storage", (e) => { 
  if (e.key !== "freedom-demo" || !e.newValue) return;
  const { f, ...rest } = JSON.parse(e.newValue);
  for (const k of Object.keys(S.f)) if (!(k in f)) delete S.f[k];
  Object.assign(S.f, f);
  Object.assign(S, rest);
});
