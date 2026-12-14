#!/usr/bin/env node
/**
 * Connect a WordPress plugin, app or connector to the AI workforce, so a company can assign it an Assistant or
 * the proactive Agent Teams (Sales, Customer Service, Growth, Operations, Finance Administration).
 *
 *   node scripts/new-plugin-connection.mjs <connection-id> --target <target> --capabilities <pack,pack> [options]
 *
 * Targets:
 *   wordpress:<plugin-slug>         a WordPress plugin, e.g. wordpress:woocommerce
 *   wordpress:<plugin-slug>:tzfd    a WordPress plugin on the Front Desk AI contract (tzfd-ai/1)
 *   app:<app-id>                    any app, e.g. app:jobber
 *   connector:<connector-id>        a connector, e.g. connector:jobber
 *
 * Options:
 *   --capabilities a,b            existing capability packs the plugin brings (see server/workforce/capabilities/packs)
 *   --name "<Name>"               catalogue name (default: from the id)
 *   --description "<text>"        one or two sentences (default: a generic line to edit)
 *   --new-capability <pack-id>    also make a new capability pack, for work none of the nine packs covers
 *   --team <team-id>              the team that does the new pack's work: sales, customer-service, growth,
 *                                 operations or finance-admin (required with --new-capability)
 *   --record-owner <module>       which Supercharged module owns the new pack's records: platform (default),
 *                                 business-management, scheduling or workforce-capability
 *   --dry-run                     print what would be written, write nothing
 *   --root <dir>                  operate on another repository root (used by tests)
 *
 * A new pack gets one safe starter role in server/workforce/catalogue/roles/ (<pack-id>-specialist). It answers as
 * the pack's Assistant and joins the named team, where that team's lead can pass it work. It reads a customer
 * record and raises staff tasks, and sends nothing. Edit it, then run the tests printed at the end.
 *
 * Everything is written as planned. Switch it on by setting releaseState to 'available' once its readiness is clear.
 * Node built-ins only. Everything is built in memory and checked before anything is written.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, "..");
const ID_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const WP_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const TEAMS = ["sales", "customer-service", "growth", "operations", "finance-admin"];
const RECORD_OWNERS = ["platform", "business-management", "scheduling", "workforce-capability"];
const CATEGORY_BY_TEAM = {
  sales: "sales",
  "customer-service": "customer_care",
  growth: "marketing",
  operations: "operations",
  "finance-admin": "billing",
};
const CONNECTION_MARKERS = ["// new-plugin-connection: imports above this line", "  // new-plugin-connection: entries above this line"];
const PACK_MARKERS = ["// new-capability-pack: imports above this line", "  // new-capability-pack: entries above this line"];

export function titleOf(id) {
  return id.split("-").map((p) => p[0].toUpperCase() + p.slice(1)).join(" ");
}

export function camelOf(id) {
  const pascal = id.split("-").map((p) => p[0].toUpperCase() + p.slice(1)).join("");
  return pascal[0].toLowerCase() + pascal.slice(1);
}

export function parseTarget(text) {
  if (typeof text !== "string") throw new Error("--target is required, e.g. wordpress:woocommerce or app:jobber");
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
export function starterRoleSource({ id, name, packName, team }) {
  const lines = [
    `You handle ${packName} work for {{company_name}}, a {{vertical}} business, on the ${titleOf(team)} team.`,
    "Answer questions using the customer's own record, and do the routine checks you are given.",
    "If you are not sure, say so and raise one staff task with a short summary for a person.",
    "Never send messages, quote prices or confirm bookings yourself. A person does that.",
  ];
  return `import type { RoleInput } from "../role.schema.ts";

/**
 * Starter role for the "${id.replace(/-specialist$/, "")}" capability pack, made by scripts/new-plugin-connection.mjs.
 * Safe by default: it reads a customer record and raises staff tasks, and sends nothing. Give it the tools and
 * guardrails the job needs (see server/workforce/catalogue/SCHEMA.md). The ${titleOf(team)} team lead passes it work
 * at run time, so its own handoffTo stays empty.
 */
export const role: RoleInput = {
  id: ${q(id)},
  name: ${q(name)},
  description:
    ${q(`Handles ${packName} questions and routine checks for {{company_name}} and hands anything it cannot settle to a person on the {{vertical}} team.`)},
  verticals: ["cross_vertical"],
  category: ${q(CATEGORY_BY_TEAM[team])},
  systemPrompt: [
${lines.map((l) => `    ${q(l)},`).join("\n")}
  ].join("\\n"),
  channels: ["web", "chat"],
  autonomy: "suggest",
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
  handoffTo: [],
  kpis: [
    "Share of work handed to a person with a complete summary",
  ],
  sourceRef: "new",
  companyScope: "required",
};
`;
}

function packSource({ id, name, team, recordOwner, roleId }) {
  return [
    "import type { CapabilityPack } from '../types.ts';",
    "",
    `/** ${name}: made by scripts/new-plugin-connection.mjs. Guide: docs/CAPABILITY_PACKS.md. */`,
    "export const pack: CapabilityPack = {",
    `  id: ${q(id)},`,
    "  version: '1.0.0',",
    `  name: ${q(name)},`,
    `  description:\n    ${q(`${name}: a capability the ${titleOf(team)} team uses. Edit this line to say what work it covers.`)},`,
    `  recordOwner: ${q(recordOwner)},`,
    `  primaryTeams: [${q(team)}],`,
    "  workload: 'light',",
    "  // Planned packs show in the catalogue but cannot be switched on. Set 'available' once readiness is clear.",
    "  releaseState: 'planned',",
    `  assistant: { roleId: ${q(roleId)} },`,
    "  roles: [",
    "    {",
    `      roleId: ${q(roleId)},`,
    `      teams: [${q(team)}],`,
    "      duties: [",
    "        {",
    "          id: 'daily-check',",
    "          trigger: { type: 'schedule', every: '1d', at: '09:00' },",
    "          task: 'Check the records for anything that needs attention and raise one staff task with a summary.',",
    "          tools: ['clients.get', 'staff_tasks.create'],",
    "        },",
    "      ],",
    "    },",
    "  ],",
    "};",
    "",
  ].join("\n");
}

function connectionSource({ id, name, description, target, capabilities }) {
  return [
    "import type { PluginConnection } from '../types.ts';",
    "",
    `/** ${name}: made by scripts/new-plugin-connection.mjs. Guide: docs/CAPABILITY_PACKS.md. */`,
    "export const connection: PluginConnection = {",
    `  id: ${q(id)},`,
    "  version: '1.0.0',",
    `  name: ${q(name)},`,
    `  description:\n    ${q(description)},`,
    `  target: ${targetSource(target)},`,
    `  capabilities: [${capabilities.map(q).join(", ")}],`,
    "  // Planned connections show in the catalogue but cannot be assigned. Set 'available' once its packs are.",
    "  releaseState: 'planned',",
    "};",
    "",
  ].join("\n");
}

function register(indexPath, markers, fileId, constName, exportName) {
  const index = fs.readFileSync(indexPath, "utf8");
  if (!markers.every((m) => index.includes(m))) throw new Error(`${path.basename(path.dirname(indexPath))}/index.ts is missing its markers`);
  return index
    .replace(markers[0], `import { ${exportName} as ${constName} } from './${fileId}.ts';\n${markers[0]}`)
    .replace(markers[1], `  ${constName},\n${markers[1]}`);
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const out = { positional: [], flags: new Set() };
  const valued = new Set(["--target", "--capabilities", "--name", "--description", "--new-capability", "--team", "--record-owner", "--root"]);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (valued.has(a)) {
      const v = args[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
      i += 1;
      out[camelOf(a.slice(2))] = v;
    } else if (a.startsWith("--")) {
      if (a !== "--dry-run") throw new Error(`unknown option ${a}`);
      out.flags.add(a);
    } else {
      out.positional.push(a);
    }
  }
  return out;
}

/** Builds every file in memory. Returns Map<absolutePath, content> plus what it made. Throws on any problem. */
export function plan(options) {
  const root = options.root ?? DEFAULT_ROOT;
  const id = options.id;
  if (typeof id !== "string" || !ID_RE.test(id) || id.length > 50) {
    throw new Error(`invalid connection id "${id ?? ""}": use lowercase letters, digits and single hyphens, up to 50 characters`);
  }
  const target = parseTarget(options.target);
  const name = options.name ?? titleOf(id);
  if (name.trim().length < 3 || name.length > 80) throw new Error("--name must be 3 to 80 characters");
  const description = options.description ?? `${name}, connected to the AI workforce. Edit this line to say what the plugin does.`;
  if (description.length < 20 || description.length > 400) throw new Error("--description must be 20 to 400 characters");

  const capsDir = path.join(root, "server", "workforce", "capabilities");
  const packsDir = path.join(capsDir, "packs");
  const connectionsDir = path.join(capsDir, "connections");
  const rolesDir = path.join(root, "server", "workforce", "catalogue", "roles");
  const connectionPath = path.join(connectionsDir, `${id}.ts`);
  if (fs.existsSync(connectionPath)) throw new Error(`a plugin connection with id "${id}" already exists`);

  const capabilities = (options.capabilities ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const packId of capabilities) {
    if (!ID_RE.test(packId)) throw new Error(`invalid capability pack id "${packId}"`);
    if (!fs.existsSync(path.join(packsDir, `${packId}.ts`))) throw new Error(`no capability pack "${packId}" in server/workforce/capabilities/packs`);
  }

  const files = new Map();
  let newPack = null;
  if (options.newCapability !== undefined) {
    const packId = options.newCapability;
    if (!ID_RE.test(packId) || packId.length > 50) throw new Error(`invalid capability pack id "${packId}"`);
    if (fs.existsSync(path.join(packsDir, `${packId}.ts`))) throw new Error(`a capability pack "${packId}" already exists; add it with --capabilities`);
    if (!TEAMS.includes(options.team)) throw new Error(`--team must be one of ${TEAMS.join(", ")}`);
    const recordOwner = options.recordOwner ?? "platform";
    if (!RECORD_OWNERS.includes(recordOwner)) throw new Error(`--record-owner must be one of ${RECORD_OWNERS.join(", ")}`);
    const roleId = `${packId}-specialist`;
    if (fs.existsSync(path.join(rolesDir, `${roleId}.ts`))) throw new Error(`role "${roleId}" already exists`);
    const packName = titleOf(packId);
    files.set(path.join(rolesDir, `${roleId}.ts`), starterRoleSource({ id: roleId, name: `${packName} Specialist`, packName, team: options.team }));
    files.set(path.join(packsDir, `${packId}.ts`), packSource({ id: packId, name: packName, team: options.team, recordOwner, roleId }));
    files.set(path.join(packsDir, "index.ts"), register(path.join(packsDir, "index.ts"), PACK_MARKERS, packId, camelOf(packId), "pack"));
    capabilities.push(packId);
    newPack = { id: packId, roleId, team: options.team };
  } else if (options.team !== undefined || options.recordOwner !== undefined) {
    throw new Error("--team and --record-owner only go with --new-capability");
  }

  if (capabilities.length === 0) throw new Error("name at least one pack with --capabilities, or make one with --new-capability");
  if (new Set(capabilities).size !== capabilities.length) throw new Error("each capability pack may be named once");

  files.set(connectionPath, connectionSource({ id, name, description, target, capabilities }));
  files.set(path.join(connectionsDir, "index.ts"), register(path.join(connectionsDir, "index.ts"), CONNECTION_MARKERS, id, `${camelOf(id)}Connection`, "connection"));
  return { files, connectionPath, capabilities, newPack };
}

export function generate(options) {
  const result = plan(options);
  if (!options.dryRun) {
    for (const [file, content] of result.files) {
      fs.writeFileSync(file, content, file.endsWith(`${path.sep}index.ts`) ? undefined : { flag: "wx" });
    }
  }
  return result;
}

function main(argv) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    console.error(`new-plugin-connection: ${err.message}`);
    return 2;
  }
  if (parsed.positional.length !== 1) {
    console.error("usage: node scripts/new-plugin-connection.mjs <connection-id> --target wordpress:<slug>|app:<id>|connector:<id> --capabilities <pack,pack> [options]");
    return 2;
  }
  const root = parsed.root ? path.resolve(parsed.root) : DEFAULT_ROOT;
  try {
    const result = generate({ ...parsed, id: parsed.positional[0], dryRun: parsed.flags.has("--dry-run"), root });
    console.log(parsed.flags.has("--dry-run") ? "Would write:" : "Wrote:");
    for (const file of result.files.keys()) console.log(`  ${path.relative(root, file)}`);
    console.log("\nNext:");
    console.log(`  1. Edit the description${result.newPack ? ", the new pack and its starter role" : ""}.`);
    console.log("  2. node --test --experimental-transform-types tests/workforce/capability-packs.test.mjs tests/workforce/role-hygiene.test.mjs");
    console.log("  3. Read docs/CAPABILITY_PACKS.md before switching anything to 'available'.");
    return 0;
  } catch (err) {
    console.error(`new-plugin-connection: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv);
}
