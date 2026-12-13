// Project content — manual entries (projects.manual.ts) plus entries synced
// from GitHub (projects.generated.json, written by scripts/sync-projects.mjs).

import generated from "./projects.generated.json";
import { insertOrdered } from "./insertOrdered";
import { manualProjects } from "./projects.manual";

export type Project = {
  id: string;
  name: string;
  blurb: string; // one line: what it is + the impact
  stack: string[];
  href: string | null;
  hrefLabel: string;
  repo: string | null;
  image: { src: string; width: number; height: number };
};

type GeneratedProject = Omit<Project, "image"> & {
  image: Project["image"] | null;
  order?: number;
};

const FALLBACK_IMAGE: Project["image"] = {
  src: "/images/Portfolio.png",
  width: 2830,
  height: 1475,
};

function merge(): Project[] {
  const synced = generated as GeneratedProject[];
  const strip = (g: GeneratedProject): Project => ({
    id: g.id,
    name: g.name,
    blurb: g.blurb,
    stack: g.stack,
    href: g.href,
    hrefLabel: g.hrefLabel,
    repo: g.repo,
    image: g.image ?? FALLBACK_IMAGE,
  });
  const byId = new Map(synced.map((g) => [g.id, g]));

  const manualIds = new Set(manualProjects.map((m) => m.id));
  // A synced entry replacing a manual one keeps the manual position unless it sets `order`.
  const list: Project[] = [];
  const toInsert: GeneratedProject[] = [];
  for (const m of manualProjects) {
    const g = byId.get(m.id);
    if (!g) list.push(m);
    else if (g.order === undefined) list.push(strip(g));
    else toInsert.push(g);
  }
  for (const g of synced) {
    if (manualIds.has(g.id)) continue;
    if (g.order === undefined) list.push(strip(g));
    else toInsert.push(g);
  }
  // Ordered entries are inserted at their 0-based index, lowest order first (ties keep input order).
  return insertOrdered(
    list,
    toInsert as (GeneratedProject & { order: number })[],
    strip,
  );
}

export const projects: Project[] = merge();
