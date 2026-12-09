/**
 * Copy ONE plan (and the rows it owns) from this workspace's database into the
 * production database, preserving the ids the already-sent email relies on.
 *
 * Why ids are preserved: the shared meeting email links to
 * `/{plan-slug}/flyers/{flyerId}`. The slug comes from the URL, but the flyer id
 * is looked up directly — so the copy has to land with the SAME `Client.id`,
 * the same `Client.slug` and the same `MarketingAsset.id`, or the link in an
 * inbox that is already delivered would point at nothing.
 *
 * Usage
 *   set PROD_DATABASE_URL=postgresql://…       (or put it in .env.prod.local)
 *   node scripts/copy-plan-to-production.mjs                   # dry run
 *   node scripts/copy-plan-to-production.mjs --apply           # writes
 *   node scripts/copy-plan-to-production.mjs --apply --create-user
 *
 * Options
 *   --slug=<slug>       plan to copy (default: team-seat-llc)
 *   --apply             actually write (without it nothing is modified)
 *   --create-user       clone the owning advisor's User row when production has
 *                       no account with that email (needed only when the two
 *                       environments have never shared the advisor)
 *
 * Safety
 *  - Read-only unless `--apply`.
 *  - Refuses to run when the target URL is the source URL.
 *  - Refuses when the target already has the slug pointing at another plan.
 *  - Reports per-table success/failure; one failing table does not abort the
 *    rest, and the summary says whether the flyer link can resolve afterwards.
 *  - R2 objects are NOT copied (they are storage, not rows). If the two
 *    environments use different buckets, images referenced by key will 404 —
 *    the flyer template still renders, but its photo will not.
 */
import fs from "node:fs";

import { Prisma, PrismaClient } from "@prisma/client";

// ── arguments ────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => {
  const match = args.find((arg) => arg.startsWith(`--${name}=`));
  return match ? match.slice(name.length + 3) : fallback;
};

const planSlug = option("slug", "team-seat-llc");
const apply = flag("apply");
const createUser = flag("create-user");

// ── connection strings ───────────────────────────────────────────────────────
function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  const out = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    out[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

const localEnv = { ...readEnvFile(".env"), ...readEnvFile(".env.local") };
const prodEnv = {
  ...readEnvFile(".env.prod.local"),
  ...readEnvFile(".env.production.local"),
};
const sourceUrl =
  process.env.SOURCE_DATABASE_URL || localEnv.DATABASE_URL || "";
const targetUrl =
  process.env.PROD_DATABASE_URL ||
  prodEnv.PROD_DATABASE_URL ||
  prodEnv.DATABASE_URL ||
  "";

const dbIdentity = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname}`;
  } catch {
    return "";
  }
};

if (!sourceUrl) {
  console.error("No DATABASE_URL in .env — nothing to copy from.");
  process.exit(1);
}

const source = new PrismaClient({ datasources: { db: { url: sourceUrl } } });

// ── DMMF helpers: copy scalars, remap relations by id ────────────────────────
const models = new Map(
  Prisma.dmmf.datamodel.models.map((model) => [model.name, model]),
);

function scalarRow(modelName, row, overrides) {
  const model = models.get(modelName);
  if (!model) throw new Error(`Unknown Prisma model ${modelName}`);
  const data = {};
  for (const field of model.fields) {
    if (field.kind !== "scalar" && field.kind !== "enum") continue;
    // `@updatedAt` is managed by Prisma; sending it is rejected at runtime.
    if (field.isUpdatedAt) continue;
    if (row[field.name] !== undefined) data[field.name] = row[field.name];
  }
  return { ...data, ...overrides };
}

function hasScalar(modelName, fieldName) {
  const model = models.get(modelName);
  return !!model?.fields.some(
    (field) =>
      field.name === fieldName &&
      (field.kind === "scalar" || field.kind === "enum"),
  );
}

// ── source read ──────────────────────────────────────────────────────────────
const plan = await source.client.findFirst({ where: { slug: planSlug } });
if (!plan) {
  console.error(`No plan with slug "${planSlug}" in the source database.`);
  await source.$disconnect();
  process.exit(1);
}

const owner = await source.user.findUnique({ where: { id: plan.userId } });
const assets = await source.marketingAsset.findMany({
  where: { clientId: plan.id },
  orderBy: { createdAt: "asc" },
});
const flyers = assets.filter((asset) => asset.type === "flyer");

const children = {};
for (const modelName of [
  "Benefit",
  "Document",
  "Video",
  "Meeting",
  "MarketingAsset",
  "PortalSlug",
  "AccordionGroup",
]) {
  if (!hasScalar(modelName, "clientId")) {
    children[modelName] = [];
    continue;
  }
  children[modelName] = await source[modelName.charAt(0).toLowerCase() + modelName.slice(1)].findMany({
    where: { clientId: plan.id },
  });
}

console.log(`Source plan`);
console.log(`  id        ${plan.id}`);
console.log(`  slug      ${plan.slug}`);
console.log(`  company   ${plan.companyName} (${plan.status})`);
console.log(`  owner     ${owner?.email ?? "(missing user)"}`);
console.log(`  flyers    ${flyers.map((flyer) => flyer.id).join(", ") || "(none)"}`);
for (const [modelName, rows] of Object.entries(children)) {
  if (rows.length > 0) console.log(`  ${modelName.padEnd(9)} ${rows.length} row(s)`);
}

if (flyers.length === 0) {
  console.error("\nThis plan has no flyer to copy — nothing would make the link work.");
  await source.$disconnect();
  process.exit(1);
}

if (!targetUrl) {
  console.log(
    "\nDry run complete. Nothing was written.\n" +
      "Set PROD_DATABASE_URL (or add PROD_DATABASE_URL=… to .env.prod.local)\n" +
      "and re-run with --apply to copy this plan and its flyers into production.",
  );
  await source.$disconnect();
  process.exit(0);
}

if (dbIdentity(targetUrl) === dbIdentity(sourceUrl)) {
  console.error("\nPROD_DATABASE_URL points at the source database — refusing to run.");
  await source.$disconnect();
  process.exit(1);
}

console.log(
  `\nTarget: ${dbIdentity(targetUrl)}\nMode:   ${apply ? "APPLY (writing)" : "dry run (no writes)"}`,
);

const target = new PrismaClient({ datasources: { db: { url: targetUrl } } });
const report = [];
const remember = (step, detail) => {
  report.push({ step, detail });
  console.log(`  ${step}: ${detail}`);
};

// ── 1. owner account ────────────────────────────────────────────────────────
let targetOwner = owner
  ? await target.user.findUnique({ where: { email: owner.email } })
  : null;

if (!targetOwner && owner && createUser) {
  const organizationExists = owner.organizationId
    ? !!(await target.organization.findUnique({
        where: { id: owner.organizationId },
      }))
    : false;
  const data = scalarRow("User", owner, {
    organizationId: organizationExists ? owner.organizationId : null,
  });
  if (apply) {
    targetOwner = await target.user.create({ data });
  } else {
    targetOwner = owner;
  }
  remember(
    "User",
    `cloned ${owner.email}${organizationExists ? "" : " (organization reference cleared)"}`,
  );
}

if (!targetOwner) {
  console.error(
    `\nProduction has no account for ${owner?.email ?? "(unknown owner)"}.\n` +
      "Log in to production once with that account (or re-run with --create-user),\n" +
      "then run this script again.",
  );
  await source.$disconnect();
  await target.$disconnect();
  process.exit(1);
}
remember("User", `resolved to ${targetOwner.email}`);

// ── 2. slug ownership ───────────────────────────────────────────────────────
const slugOwner = await target.client.findFirst({
  where: { slug: plan.slug, NOT: { id: plan.id } },
  select: { id: true, companyName: true },
});
if (slugOwner) {
  console.error(
    `\nProduction already has slug "${plan.slug}" on another plan ` +
      `(${slugOwner.id} — ${slugOwner.companyName}). Free the slug first; ` +
      "nothing was written.",
  );
  await source.$disconnect();
  await target.$disconnect();
  process.exit(1);
}

// The slug registry is globally unique, so a different plan owning the name in
// `PortalSlug` would make the portal (and every alias lookup) resolve elsewhere
// even though `Client.slug` copied cleanly.
const registryOwner = await target.portalSlug.findFirst({
  where: { slug: plan.slug },
});
if (registryOwner && registryOwner.clientId !== plan.id) {
  console.error(
    `\nProduction's slug registry keeps "${plan.slug}" for plan ` +
      `${registryOwner.clientId}. Free it before copying; nothing was written.`,
  );
  await source.$disconnect();
  await target.$disconnect();
  process.exit(1);
}

const targetOrganizationId = plan.organizationId
  ? (await target.organization.findUnique({ where: { id: plan.organizationId } }))
      ?.id ?? null
  : null;

// ── 3. rows ─────────────────────────────────────────────────────────────────
async function copyRows(modelName, rows, overridesFor) {
  if (rows.length === 0) return;
  let written = 0;
  const failures = [];
  for (const row of rows) {
    const data = scalarRow(modelName, row, overridesFor(row));
    if (!apply) {
      written += 1;
      continue;
    }
    try {
      await target[modelName.charAt(0).toLowerCase() + modelName.slice(1)].upsert({
        where: { id: row.id },
        create: data,
        update: data,
      });
      written += 1;
    } catch (error) {
      const reason = error.message?.split("\n")[0] || error.code || "unknown error";
      failures.push(`${row.id}: ${reason}`);
    }
  }
  remember(
    modelName,
    `${written}/${rows.length} row(s)${failures.length ? ` — ${failures.length} failed` : ""}`,
  );
  for (const failure of failures.slice(0, 5)) console.log(`      ${failure}`);
}

const clientOverrides = () => ({
  userId: targetOwner.id,
  organizationId: targetOrganizationId,
});

await copyRows("Client", [plan], clientOverrides);

for (const modelName of Object.keys(children)) {
  const rows = children[modelName];
  await copyRows(modelName, rows, (row) => ({
    ...(hasScalar(modelName, "clientId") ? { clientId: plan.id } : {}),
    ...(hasScalar(modelName, "userId") ? { userId: targetOwner.id } : {}),
    ...(row.id ? {} : {}),
  }));
}

// ── 3b. question topics + their placements ──────────────────────────────────
// `TopicPlacement.topicId` → `Topic` is a foreign key, so the placements cannot
// be copied before the question bank they point at. Topics are matched by id,
// then by their globally unique slug (every environment seeds the same system
// topics), and only genuinely new ones are created. Placements are written in
// one `createMany` with `skipDuplicates`, so a second run is a no-op.
const placements = await source.topicPlacement.findMany({
  where: { clientId: plan.id },
});
if (placements.length > 0) {
  const topicIds = [...new Set(placements.map((row) => row.topicId))];
  const sourceTopics = await source.topic.findMany({
    where: { id: { in: topicIds } },
  });
  const existingTopics = await target.topic.findMany({
    where: {
      OR: [
        { id: { in: sourceTopics.map((topic) => topic.id) } },
        { slug: { in: sourceTopics.map((topic) => topic.slug) } },
      ],
    },
    select: { id: true, slug: true },
  });
  const topicById = new Map(existingTopics.map((row) => [row.id, row.id]));
  const topicBySlug = new Map(existingTopics.map((row) => [row.slug, row.id]));
  const missingTopics = sourceTopics.filter(
    (topic) => !topicById.has(topic.id) && !topicBySlug.has(topic.slug),
  );

  if (apply && missingTopics.length > 0) {
    await target.topic.createMany({
      data: missingTopics.map((topic) =>
        scalarRow("Topic", topic, { organizationId: null }),
      ),
      skipDuplicates: true,
    });
  }

  const topicIdMap = new Map();
  for (const topic of sourceTopics) {
    topicIdMap.set(
      topic.id,
      topicById.get(topic.id) ?? topicBySlug.get(topic.slug) ?? topic.id,
    );
  }

  const placementRows = placements.map((placement) =>
    scalarRow("TopicPlacement", placement, {
      clientId: plan.id,
      topicId: topicIdMap.get(placement.topicId) ?? placement.topicId,
    }),
  );

  remember(
    "Topic",
    `${sourceTopics.length} topic(s), ${missingTopics.length} ${apply ? "created" : "to create"}`,
  );

  if (apply) {
    const inserted = await target.topicPlacement.createMany({
      data: placementRows,
      skipDuplicates: true,
    });
    remember(
      "TopicPlacement",
      `${inserted.count}/${placementRows.length} inserted`,
    );
  } else {
    remember("TopicPlacement", `${placementRows.length} row(s)`);
  }
}

// ── 4. verification ─────────────────────────────────────────────────────────
console.log("\nVerification (target database)");
const verifyPlan = await target.client.findFirst({ where: { slug: plan.slug } });
const verifyFlyers = await target.marketingAsset.findMany({
  where: { clientId: plan.id, type: "flyer" },
});
console.log(`  plan   ${verifyPlan ? `${verifyPlan.id} (${verifyPlan.companyName})` : "MISSING"}`);
console.log(
  `  flyers ${verifyFlyers.length ? verifyFlyers.map((row) => row.id).join(", ") : "MISSING"}`,
);

const linkWorks = !!verifyPlan && verifyFlyers.some((row) => row.status !== "Archived");
console.log(
  linkWorks
    ? `\nOK — /${plan.slug}/flyers/${verifyFlyers[0]?.id ?? "<id>"} resolves in production.`
    : "\nSTILL BROKEN — the plan or its flyer did not land. See the per-table report above.",
);

await source.$disconnect();
await target.$disconnect();
process.exit(linkWorks ? 0 : 1);
