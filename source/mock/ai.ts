// The portal's own sample AI, run in the browser: it answers from the profile and from what the visitor types.
// No AI service is called. The prompts of the real AI are not part of the demo.
import { sampleOutput } from "@portal-server/ai/sampleAi";
import { S, type Any } from "./data";

const list = (xs: string[] | undefined) => (xs?.length ? xs.map((x) => `  - ${x}`).join("\n") : "  (none yet)");

function profileBlock() {
  const d = S.f["/api/profile"].data;
  return `Member: ${S.f["/api/me"].user.name}\nNiche: ${d.niche}\nAudience: ${d.audience}\nPains:\n${list(d.pains)}\nOutcomes they want:\n${list(d.outcomes)}\nOffer: ${d.offerName} (${d.offerType})\nContent pillars:\n${list(d.pillars)}\nKeywords:\n${list(d.keywords)}\n`;
}

/** `keys`: the fields of the answer, which is how the sample AI knows what to write. */
const TEMPLATES: Record<string, { keys: string[]; labels: Record<string, string> }> = {
  "profile.suggest": { keys: ["suggestions"], labels: { field: "Field" } },
  rewrite: { keys: ["text"], labels: { mode: "Mode", text: "\nText" } },
  hooks: { keys: ["hooks"], labels: { topic: "Topic" } },
  "email-sequence": { keys: ["emails"], labels: { count: "Number of emails" } },
  "email.single": { keys: ["subject", "preview", "body"], labels: { topic: "What the email is about", cta: "Call to action" } },
  "social-posts": { keys: ["posts"], labels: { platforms: "Platforms", count: "Number of posts" } },
  "social.repurpose": { keys: ["posts"], labels: { platforms: "Platforms", count: "Number of posts" } },
  "web-copy": { keys: ["sections"], labels: { sections: "Sections to fill (JSON: id, type and slot names)" } },
  "section.regenerate": { keys: ["slots"], labels: { current: "Current slots (JSON)" } },
  "ebook.outline": { keys: ["title", "subtitle", "chapters"], labels: {} },
  "ebook.chapter": { keys: ["title", "body"], labels: { chapter: "Write this chapter" } },
  "course.curriculum": { keys: ["modules"], labels: { modules: "Number of modules" } },
  "course.lesson": { keys: ["body"], labels: { lesson: "Lesson", type: "Lesson type" } },
  "course.worksheet": { keys: ["worksheet"], labels: { lesson: "Lesson" } },
  "course.quiz": { keys: ["questions"], labels: { count: "Number of questions" } },
  "webinar.kit": { keys: ["outline", "slides", "registration", "reminder"], labels: { title: "Webinar", format: "Format", minutes: "Length" } },
  "hotseat.first-pass": { keys: ["points", "overall"], labels: { criteria: "Criteria", question: "Their question" } },
  "contact.summary": { keys: ["summary", "nextStep"], labels: { name: "Name", stage: "Pipeline stage", notes: "The member's note" } },
  "contact.followup": { keys: ["subject", "body"], labels: { name: "Name", about: "What the member wants to say" } },
};

export function write(template: string, inputs: Record<string, string> = {}): Any {
  const t = TEMPLATES[template];
  if (!t) throw new Error(`No sample for ${template}`);
  const lines = Object.entries(t.labels).filter(([k]) => inputs[k] !== undefined)
    .map(([k, label]) => `${label}:${k === "text" || k === "sections" || k === "current" ? "\n" : " "}${inputs[k]}`).join("\n");
  return sampleOutput({
    system: profileBlock(),
    messages: [{ role: "user", content: `<inputs>\n${lines}\n</inputs>` }],
    output_config: { format: { type: "json_schema", schema: { properties: Object.fromEntries(t.keys.map((k) => [k, {}])) } } },
  } as never);
}

/** Takes the price off the balance. It fills up again instead of running out: this is a demo. */
export function spend(template: string): number {
  const price = S.f["/api/ai/prices"].prices[template] ?? 0;
  const c = S.f["/api/credits"];
  if (c.balance < price) c.balance = c.allowance;
  c.balance -= price;
  return price;
}
