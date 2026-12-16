# Launchpad demo

The clickable demo at https://demo.freedom-portal.com: the member side of Launchpad, with sample data. There is no staff side in it.

It is the portal's own member screens, built into static files. There is no server behind it: everything is answered inside the visitor's browser, every person in it is invented, and nothing is sent, charged or published.

- A visitor's changes stay in their own browser until the next day, until they press **Reset**, or until a new build goes live.
- All dates move with the calendar, so the demo always looks like today.
- The AI is the portal's sample AI. No real AI is called.
- "View your page" opens `site.html`, the sample member's public site: funnel pages, webinar sign-up and a course.

## Update it after the portal changes

With the portal checked out next to this repo (`../test-freedom-portal`) and its packages installed:

```sh
source/build.sh                  # rebuilds index.html, site.html, assets/ and brand/
python3 -m http.server 5190      # look at it on http://localhost:5190
```

Commit and push, then run `deploy/deploy-demo.sh <branch>` in the portal repo (`main` when no branch is given).

The build stops, with a reason, when the portal's files changed in a way it doesn't know, or when something from the staff side would end up in the files.

## What's where

| Path | What it is |
| --- | --- |
| `index.html`, `site.html`, `assets/`, `brand/` | The built demo. Don't edit these by hand. |
| `source/mock/` | The stand-in for the server: sample answers, what each button does, downloads and links. |
| `source/site.tsx` | The sample member's public site. |
| `source/vite.config.mjs` | The build, and what it leaves out. |

When the portal gets a new member feature, add what its requests should answer to `source/mock/routes.ts`. Until then that button says "This is a demo, so that part only works in the real app."
