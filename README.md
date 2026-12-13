# Jayam Patel — Portfolio

**Live → https://portfolio-website-tawny-sigma-95.vercel.app**

A live, full-stack personal portfolio. I'm a software / platform engineer building
AI-agent infrastructure, LLM observability, and cloud automation — currently a Software
Engineer Co-op at Analogic, and a Computer Science student at UMass Lowell (3.98 GPA).
Designed and built from scratch, not a template.

## What's inside

- **Real experience, up front** — Analogic co-op, Exponentia Strategies, Luxeciaga
- **Shipped projects** — Smart Degree, luxeciaga.com, PyPhone, and more
- **A secure, working contact form** — bot-gated, server-validated, and emailed, with no
  secrets ever exposed in the browser
- Light / dark theming, an interactive projects carousel, purposeful motion, responsive
  from phone to 4K, accessible (WCAG 2.1 AA), and SEO-ready

## Built with

Next.js · TypeScript · Tailwind CSS · Framer Motion · Cloudflare Turnstile · Resend ·
deployed on Vercel

---

**Jayam Patel** — [Portfolio](https://portfolio-website-tawny-sigma-95.vercel.app) ·
[LinkedIn](https://www.linkedin.com/in/jayam-patel73/) ·
[GitHub](https://github.com/Jayam743) · jayampatel7473@gmail.com

© 2026 Jayam Patel

## Syncing projects from GitHub

A daily workflow (`.github/workflows/sync-projects.yml`, also runnable manually) pulls
projects from repos that opt in, and commits `src/lib/projects.generated.json` plus images
under `public/images/projects/`. Projects with no repo stay hand-edited in
`src/lib/projects.manual.ts`. A synced entry with the same `id` as a manual one replaces it.

To opt a repo in:

1. Add the GitHub topic `portfolio` to the (public) repo.
2. Add a `portfolio.json` at its root on the default branch
   (schema: `schemas/portfolio.schema.json`):

```json
{
  "id": "my-project",
  "name": "My Project",
  "blurb": "One or two sentences on what it is and the impact (max 220 chars).",
  "stack": ["TypeScript", "Postgres"],
  "href": "https://example.com",
  "hrefLabel": "View live",
  "image": { "path": "docs/screenshot.png", "width": 1600, "height": 900 },
  "order": 2
}
```

`href` and `image` may be `null`. `order` is optional: a 0-based carousel position (integer >= 0);
omit it to append after the manual projects. A project replacing a manual one (same `id`)
keeps the manual position unless it sets `order`, in which case it moves there. Invalid files are logged and skipped.
Run locally with `node scripts/sync-projects.mjs <owner>` (set a GitHub token in the
environment for higher rate limits).
