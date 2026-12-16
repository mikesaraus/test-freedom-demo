// Builds the portal's own member screens (apps/web/src) into static files for the demo. Run through source/build.sh.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const PORTAL = process.env.PORTAL;
const web = path.join(PORTAL, "apps/web");
const req = createRequire(path.join(web, "package.json"));
const here = fileURLToPath(new URL(".", import.meta.url));
const tailwind = req("@tailwindcss/postcss");
const LIVE = process.env.DEMO_LIVE === "1"; // only for recording: talk to the real API instead of the stand-in

/** The demo shows members only: staff screens are replaced with nothing, so none of their code is in the files. */
const STAFF = /[\\/](views[\\/]admin|components[\\/]admin)[\\/]|[\\/]StaffShell\.tsx$|[\\/]StaffWorkspaceSetup\.tsx$|[\\/]DevMail\.tsx$/;
/** Plain layout parts that live in the admin folder but that member screens use too. */
const SHARED = /[\\/]admin[\\/]settings[\\/]SettingsSection\.tsx$/;
const membersOnly = {
  name: "members-only",
  enforce: "pre",
  load(id) {
    const file = id.split("?")[0];
    if (!file.startsWith(path.join(web, "src")) || !STAFF.test(file) || SHARED.test(file)) return null;
    const names = new Set();
    for (const m of readFileSync(file, "utf8").matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)) names.add(m[1]);
    return { code: [...names].map((n) => `export const ${n} = () => null;`).join("\n") || "export {};", map: null };
  },
};

/** The staff menu, routes and pages leave the app's own files too. Each change must still find its text, or the build stops. */
const noStaff = {
  name: "no-staff-routes",
  enforce: "pre",
  transform(code, id) {
    const file = id.split("?")[0];
    const cut = (re, to) => { const out = code.replace(re, to); if (out === code) throw new Error(`${path.basename(file)} changed: check what ${re} should take out`); code = out; };
    if (file === path.join(web, "src/nav.ts")) cut(/(export const staffNavGroups: NavGroup\[\] = \[)[\s\S]*?\n\];/, "$1];");
    else if (file === path.join(web, "src/App.tsx")) {
      cut(/^function StaffApp\(\) \{[\s\S]*?^\}/m, "const StaffApp = MemberApp;");
      cut(/^function StaffWorkspace\(\) \{[\s\S]*?^\}/m, "const StaffWorkspace = MemberApp;");
      cut(/^const \w+ = page\(\(\) => import\("\.\/(views|components)\/(admin\/[^"]+|StaffWorkspaceSetup|DevMail)"\), "\w+"\);\n/gm, "");
      cut(/<Route path="dev\/mail"[^\n]*\n/, "\n");
    } else if (file === path.join(web, "src/lib/pageKey.ts")) cut(/\/\^\\\/admin[^\n]*?(?=\];)/, "");
    else if (file === path.join(PORTAL, "packages/shared/src/features.ts")) cut(/route: "\/admin\/programs"([^\n]*)\n(\s*)summary: "[^"]*"/, 'route: "/programs"$1\n$2summary: ""');
    else return null;
    return { code, map: null };
  },
};

/** One download sets the page's address itself, which a static page can't catch: send it through window.open, which the stand-in does catch. */
const catchable = {
  name: "catchable-downloads",
  enforce: "pre",
  transform(code, id) {
    if (!id.split("?")[0].endsWith("/src/views/AssetEditor.tsx")) return null;
    const out = code.replace(/window\.location\.href = (`\/api\/[^`]*`);/g, 'window.open($1, "_self");');
    if (out === code) throw new Error("AssetEditor.tsx no longer sets window.location.href: check how it downloads the PDF");
    return { code: out, map: null };
  },
};

/** The tab icon, added last so Vite leaves its address alone: brand/ is copied as it is. */
const icon = { name: "tab-icon", transformIndexHtml: { order: "post", handler: (html) => html.replace("</title>", '</title>\n    <link rel="icon" href="./brand/mark.svg" type="image/svg+xml" />') } };

export default {
  root: here,
  base: "./",
  logLevel: "error",
  publicDir: false,
  plugins: [membersOnly, noStaff, catchable, icon],
  css: { postcss: { plugins: [tailwind({ base: web })] } },
  resolve: {
    alias: [
      { find: "@portal", replacement: path.join(web, "src") },
      { find: "@portal-server", replacement: path.join(web, "server") },
      { find: "@shared", replacement: path.join(PORTAL, "packages/shared/src/index.ts") },
      { find: "pdf-lib", replacement: req.resolve("pdf-lib/dist/pdf-lib.esm.js") },
      { find: "@sentry/nextjs", replacement: path.join(here, "sentry-stub.ts") },
      { find: /^react-dom\/client$/, replacement: req.resolve("react-dom/client") },
      { find: /^react$/, replacement: req.resolve("react") },
      { find: /^react\/jsx-runtime$/, replacement: req.resolve("react/jsx-runtime") },
    ],
    dedupe: ["react", "react-dom"],
  },
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    "process.env": "{}",
    __DEMO_LIVE__: JSON.stringify(LIVE),
    __DEMO_BUILD__: JSON.stringify(Date.now().toString(36)),
  },
  build: { outDir: process.env.DEMO_OUT, emptyOutDir: true, assetsDir: "assets", target: "es2022", chunkSizeWarningLimit: 2000,
    rollupOptions: { output: { entryFileNames: "assets/[name]-[hash].js", chunkFileNames: "assets/[hash].js" }, input: { index: path.join(here, "index.html"), ...(LIVE ? {} : { site: path.join(here, "site.html") }) } } },
};
