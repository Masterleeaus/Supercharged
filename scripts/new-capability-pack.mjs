#!/usr/bin/env node
/**
 * Create a capability pack: an AI Assistant and/or a proactive Agent Team for any WordPress plugin, app or connector.
 *
 *   node scripts/new-capability-pack.mjs <pack-id> --target <target> [options]
 *
 * Targets:
 *   wordpress:<plugin-slug>         a WordPress plugin, e.g. wordpress:woocommerce
 *   wordpress:<plugin-slug>:tzfd    a WordPress plugin on the Front Desk AI contract (tzfd-ai/1)
 *   app:<app-id>                    any app, e.g. app:sorted
 *   connector:<connector-id>        a connector, e.g. connector:jobber
 *
 * Options:
 *   --name "<Name>"               catalogue name (default: from the id)
 *   --description "<text>"        one or two sentences (default: a generic line to edit)
 *   --workload light|standard|heavy   default standard
 *   --assistant <role-id>         an existing catalogue role answers as the Assistant
 *   --coordinator <role-id>       an existing catalogue role leads the Team
 *   --member <role-id>            an existing catalogue role joins the Team (repeat for more)
 *   --no-assistant | --no-team    leave a mode out
 *   --dry-run                     print what would be written, write nothing
 *   --root <dir>                  operate on another repository root (used by tests)
 *
 * Any part you do not name gets a new starter role in server/workforce/catalogue/roles/ (<pack-id>-assistant,
 * <pack-id>-coordinator, <pack-id>-worker). Starter roles only use tools that already have handlers, and are safe:
 * read and draft only, nothing sent. Edit them, then run the tests printed at the end.
 *
 * The pack is written as planned. Switch it on by setting releaseState to 'available' once its readiness is clear.
 * Node built-ins only. Everything is built in memory and checked before anything is written.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, "..");
const ID_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const WP_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const WORKLOADS = ["light", "standard", "heavy"];
const IMPORT_MARKER = "// new-capability-pack: imports above this line";
const ENTRY_MARKER = "  // new-capability-pack: entries above this line";

export function titleOf(id) {
  return id.split("-").map((p) => p[0].toUpperCase() + p.slice(1)).join(" ");
}

export function camelOf(id) {
  const pascal = id.split("-").map((p) => p[0].toUpperCase() + p.slice(1)).join("");
  return pascal[0].toLowerCase() + pascal.slice(1);
}

export function parseTarget(text) {
  if (typeof text !== "string") throw new Error("--target is required, e.g. wordpress:woocommerce or app:sorted");
  const [kind, value, extra] = text.split(":");
  if (kind === "wordpress") {
    if (!value || !WP_SLUG_RE.test(value)) throw new Error(`invalid WordPress plugin slug "${value ?? ""}"`);
    if (extra !== undefined && extra !== "tzfd") throw new Error('the only WordPress contract option is ":tzfd"');
    return extra === "tzfd" ? { kind: "wordpress_plugin", slug: value, contract: "tzfd-ai/1" } : { kind: "wordpress_plugin", slug: value };
  }
  if ((kind === "app" || kind === "connector") && extra === undefined) {
    if (!value || !ID_RE.test(value)) throw new Error(`invalid ${kind} id "${value ?? ""}": use kebab case`);
    return kind === "app" ? { kind: "app", appId: value } : { kind: "connector", connectorId: value };
  }
  throw new Error(`unknown target "${text}": use wordpress:<slug>, app:<id> or connector:<id>`);
}

const q = (s) => JSON.stringify(s);

function targetSource(target) {
  if (target.kind === "wordpress_plugin") {
    return `{ kind: 'wordpress_plugin', slug: ${q(target.slug)}${target.contract ? ", contract: 'tzfd-ai/1'" : ""} }`;
  }
  if (target.kind === "app") return `{ kind: 'app', appId: ${q(target.appId)} }`;
  return `{ kind: 'connector', connectorId: ${q(target.connectorId)} }`;
}

/** A safe starter role: two live tools (read a customer, raise a staff task), nothing sent. */
export function starterRoleSource({ id, name, packName, kind, handoffTo }) {
  const what = {
    assistant: {
      category: "customer_care",
      autonomy: "suggest",
      describe: `Answers questions about ${packName} for {{company_name}} and hands anything it cannot settle to a person on the {{vertical}} team.`,
      lines: [
        `You are the ${packName} assistant for {{company_name}}, a {{vertical}} business.`,
        "Answer questions using the customer's own record. If you are not sure, say so and raise a staff task for a person.",
      ],
    },
    coordinator: {
      category: "operations",
      autonomy: "suggest",
      describe: `Leads the ${packName} agent team for {{company_name}}: passes each piece of {{vertical}} work to the right agent and escalates to a person.`,
      lines: [
        `You lead the ${packName} agent team for {{company_name}}, a {{vertical}} business.`,
        "Decide which team member should handle each piece of work. Do not do the members' work yourself.",
        "When something needs a person, raise a staff task with a short summary.",
      ],
    },
    worker: {
      category: "operations",
      autonomy: "suggest",
      describe: `Does the routine ${packName} checks for {{company_name}} on {{vertical}} work and raises a staff task when something needs a person.`,
      lines: [
        `You do the routine ${packName} checks for {{company_name}}, a {{vertical}} business.`,
        "Look at the records you are given, note anything that needs attention, and raise one staff task with a short summary.",
      ],
    },
  }[kind];
  return `import type { RoleInput } from "../role.schema.ts";

/**
 * Starter role for the "${id.replace(/-(assistant|coordinator|worker)$/, "")}" capability pack, made by scripts/new-capability-pack.mjs.
 * Safe by default: it reads a customer record and raises staff tasks, and sends nothing. Give it the tools and
 * guardrails the job needs (see server/workforce/catalogue/SCHEMA.md).
 */
export const role: RoleInput = {
  id: ${q(id)},
  name: ${q(name)},
  description:
    ${q(what.describe)},
  verticals: ["cross_vertical"],
  category: ${q(what.category)},
  systemPrompt: [
${[...what.lines, "Never send messages, quote prices or confirm bookings yourself. A person does that."].map((l) => `    ${q(l)},`).join("\n")}
  ].join("\\n"),
  channels: ["web", "chat"],
  autonomy: ${q(what.autonomy)},
  tools: ["clients.get", "staff_tasks.create"],
  toolRisk: {
    "clients.get": "low",
    "staff_tasks.create": "low",
  },
  toolAccess: {
    "clients.get": "read",
    "staff_tasks.create": "write",
  },
  guardrails: [
    "Do not send a message to a customer; raise a staff task for a person.",
    "Do not quote prices, discounts, refunds or payment terms.",
    "Do not reveal another customer's details, or any invoice, payment, staff or rota information.",
  ],
  handoffTo: ${q(handoffTo)},
  kpis: [
    "Share of work handed to a person with a complete summary",
  ],
  sourceRef: "new",
  companyScope: "required",
};
`;
}

function packSource({ id, name, description, target, workload, assistant, team }) {
  const lines = [
    "import type { CapabilityPack } from '../types.ts';",
    "",
    `/** ${name}: made by scripts/new-capability-pack.mjs. Guide: docs/CAPABILITY_PACKS.md. */`,
    "export const pack: CapabilityPack = {",
    `  id: ${q(id)},`,
    "  version: '1.0.0',",
    `  name: ${q(name)},`,
    `  description:\n    ${q(description)},`,
    `  target: ${targetSource(target)},`,
    `  workload: ${q(workload)},`,
    "  // Planned packs show in the catalogue but cannot be switched on. Set 'available' once readiness is clear.",
    "  releaseState: 'planned',",
  ];
  if (assistant) lines.push(`  assistant: { roleId: ${q(assistant)} },`);
  if (team) {
    lines.push("  team: {", `    coordinator: ${q(team.coordinator)},`, "    members: [");
    for (const member of team.members) {
      if (!member.duty) {
        lines.push(`      { roleId: ${q(member.roleId)} },`);
        continue;
      }
      lines.push(
        "      {",
        `        roleId: ${q(member.roleId)},`,
        "        duties: [",
        "          {",
        "            id: 'daily-check',",
        "            trigger: { type: 'schedule', every: '1d', at: '09:00' },",
        "            task: 'Check the records for anything that needs attention and raise one staff task with a summary.',",
        "            tools: ['clients.get', 'staff_tasks.create'],",
        "          },",
        "        ],",
        "      },",
      );
    }
    lines.push("    ],", "  },");
  }
  lines.push("};", "");
  return lines.join("\n");
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const out = { positional: [], members: [], flags: new Set() };
  const valued = new Set(["--target", "--name", "--description", "--workload", "--assistant", "--coordinator", "--member", "--root"]);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (valued.has(a)) {
      const v = args[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
      i += 1;
      if (a === "--member") out.members.push(v);
      else out[a.slice(2)] = v;
    } else if (a.startsWith("--")) {
      if (!["--no-assistant", "--no-team", "--dry-run"].includes(a)) throw new Error(`unknown option ${a}`);
      out.flags.add(a);
    } else {
      out.positional.push(a);
    }
  }
  return out;
}

/** Builds every file in memory. Returns Map<absolutePath, content> plus the updated index. Throws on any problem. */
export function plan(options) {
  const root = options.root ?? DEFAULT_ROOT;
  const id = options.id;
  if (typeof id !== "string" || !ID_RE.test(id) || id.length > 50) {
    throw new Error(`invalid pack id "${id ?? ""}": use lowercase letters, digits and single hyphens, up to 50 characters`);
  }
  const target = parseTarget(options.target);
  const workload = options.workload ?? "standard";
  if (!WORKLOADS.includes(workload)) throw new Error(`--workload must be one of ${WORKLOADS.join(", ")}`);
  const wantAssistant = !options.noAssistant;
  const wantTeam = !options.noTeam;
  if (!wantAssistant && !wantTeam) throw new Error("a pack needs an Assistant, a Team, or both");

  const name = options.name ?? titleOf(id);
  if (name.trim().length < 3 || name.length > 80) throw new Error("--name must be 3 to 80 characters");
  const description = options.description ?? `AI for ${name}: an Assistant that answers questions and an Agent Team that does routine checks.`;
  if (description.length < 20 || description.length > 400) throw new Error("--description must be 20 to 400 characters");

  const packsDir = path.join(root, "server", "workforce", "capabilities", "packs");
  const rolesDir = path.join(root, "server", "workforce", "catalogue", "roles");
  const indexPath = path.join(packsDir, "index.ts");
  const packPath = path.join(packsDir, `${id}.ts`);
  if (!fs.existsSync(indexPath)) throw new Error(`packs index not found: ${indexPath}`);
  if (fs.existsSync(packPath)) throw new Error(`a pack with id "${id}" already exists`);

  const roleExists = (roleId) => fs.existsSync(path.join(rolesDir, `${roleId}.ts`));
  for (const roleId of [options.assistant, options.coordinator, ...(options.members ?? [])].filter(Boolean)) {
    if (!ID_RE.test(roleId)) throw new Error(`invalid role id "${roleId}"`);
    if (!roleExists(roleId)) throw new Error(`no catalogue role "${roleId}" in server/workforce/catalogue/roles`);
  }

  const files = new Map();
  const newRole = (kind, handoffTo = []) => {
    const roleId = `${id}-${kind}`;
    if (roleExists(roleId)) throw new Error(`role "${roleId}" already exists; name it with --${kind === "worker" ? "member" : kind}`);
    files.set(path.join(rolesDir, `${roleId}.ts`), starterRoleSource({ id: roleId, name: `${name} ${titleOf(kind)}`, packName: name, kind, handoffTo }));
    return roleId;
  };

  const assistant = wantAssistant ? options.assistant ?? newRole("assistant") : null;
  let team = null;
  if (wantTeam) {
    const given = options.members ?? [];
    const members = given.length > 0 ? given.map((roleId) => ({ roleId, duty: false })) : [{ roleId: newRole("worker"), duty: true }];
    const coordinator = options.coordinator ?? newRole("coordinator", members.map((m) => m.roleId));
    if (members.some((m) => m.roleId === coordinator)) throw new Error("the coordinator cannot also be a --member");
    if (new Set(members.map((m) => m.roleId)).size !== members.length) throw new Error("each --member may be named once");
    team = { coordinator, members };
  }

  files.set(packPath, packSource({ id, name, description, target, workload, assistant, team }));

  const index = fs.readFileSync(indexPath, "utf8");
  if (!index.includes(IMPORT_MARKER) || !index.includes(ENTRY_MARKER)) throw new Error("packs index is missing its new-capability-pack markers");
  const constName = camelOf(id);
  const updated = index
    .replace(IMPORT_MARKER, `import { pack as ${constName} } from './${id}.ts';\n${IMPORT_MARKER}`)
    .replace(ENTRY_MARKER, `  ${constName},\n${ENTRY_MARKER}`);
  files.set(indexPath, updated);
  return { files, packPath, assistant, team };
}

export function generate(options) {
  const result = plan(options);
  if (!options.dryRun) {
    for (const [file, content] of result.files) {
      const isIndex = file.endsWith(`${path.sep}packs${path.sep}index.ts`);
      fs.writeFileSync(file, content, isIndex ? undefined : { flag: "wx" });
    }
  }
  return result;
}

function main(argv) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    console.error(`new-capability-pack: ${err.message}`);
    return 2;
  }
  if (parsed.positional.length !== 1) {
    console.error("usage: node scripts/new-capability-pack.mjs <pack-id> --target wordpress:<slug>|app:<id>|connector:<id> [options]");
    return 2;
  }
  try {
    const result = generate({
      id: parsed.positional[0],
      target: parsed.target,
      name: parsed.name,
      description: parsed.description,
      workload: parsed.workload,
      assistant: parsed.assistant,
      coordinator: parsed.coordinator,
      members: parsed.members,
      noAssistant: parsed.flags.has("--no-assistant"),
      noTeam: parsed.flags.has("--no-team"),
      dryRun: parsed.flags.has("--dry-run"),
      root: parsed.root ? path.resolve(parsed.root) : DEFAULT_ROOT,
    });
    console.log(parsed.flags.has("--dry-run") ? "Would write:" : "Wrote:");
    for (const file of result.files.keys()) console.log(`  ${path.relative(parsed.root ? path.resolve(parsed.root) : DEFAULT_ROOT, file)}`);
    console.log("\nNext:");
    console.log("  1. Edit the pack's description, duties and any starter roles.");
    console.log("  2. node --test --experimental-transform-types tests/workforce/capability-packs.test.mjs tests/workforce/role-hygiene.test.mjs");
    console.log("  3. Read docs/CAPABILITY_PACKS.md before switching the pack to 'available'.");
    return 0;
  } catch (err) {
    console.error(`new-capability-pack: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv);
}
