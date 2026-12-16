// Offline candidate discovery against the existing development registry, not a resolver.
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const id = v => typeof v === 'string' && /^[a-z][a-z0-9_.-]{0,127}$/.test(v);
const name = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(v);
const digest = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const version = v => typeof v === 'string' && /^[A-Za-z0-9.*+<>=~^|,! -]{1,128}$/.test(v) && v.trim().length > 0;
const identity = v => typeof v === 'string' && v.length <= 256 ? v.toLowerCase().replace(/[\s_.-]+/g, '') : '';
const issue = v => Number.isSafeInteger(v) && v > 0 ? v : null;
const ordered = (a, b) => a < b ? -1 : a > b ? 1 : 0;

export function mapHostDependencies(report, registry) {
  const base = { status: 'unknown', dependencyClosureVerified: false, activationAllowed: false, required: [], optional: [], hostRequirements: [], missingDeclarations: [] };
  if (!record(report) || !digest(report.archiveSha256) || report.activationAllowed !== false || !record(report.hostDeclarations)) return { ...base, status: 'invalid-inventory' };
  const host = report.hostDeclarations;
  if (host.status !== 'declared-unverified') return { ...base, status: 'manifest-review-required' };
  if (host.dependencyClosureVerified !== false || !digest(host.manifestSha256) || !Array.isArray(report.inventory?.files) || !report.inventory.files.some(f => f?.path === 'extension.json' && f.sha256 === host.manifestSha256)) return { ...base, status: 'invalid-inventory' };
  if (!record(registry) || registry.schema_version !== 1 || !Array.isArray(registry.capabilities) || !Array.isArray(registry.integration_packages) || registry.capabilities.length > 1000 || registry.integration_packages.length > 1000) return { ...base, status: 'invalid-registry' };
  const index = new Map(), seen = new Set();
  const add = (row, kind, labels, owningIssue) => {
    if (!record(row) || !id(row.id) || seen.has(row.id)) throw Error('registry identity');
    seen.add(row.id);
    const candidate = { id: row.id, kind, issue: issue(owningIssue) };
    for (const label of labels) {
      const key = identity(label);
      if (!key) continue;
      const matches = index.get(key) ?? new Map();
      matches.set(row.id, candidate); index.set(key, matches);
    }
  };
  try {
    for (const row of registry.capabilities) {
      if (!record(row) || (row.aliases !== undefined && (!Array.isArray(row.aliases) || row.aliases.length > 1000 || row.aliases.some(x => typeof x !== 'string' || x.length > 256)))) throw Error('registry aliases');
      add(row, 'capability', [row.id, row.name, ...(row.aliases ?? [])], row.issue);
    }
    for (const row of registry.integration_packages) {
      if (!record(row) || typeof row.name !== 'string' || row.name.length > 256) throw Error('registry name');
      // A package label can explicitly name more than one engine. Never fuzzy-match fragments.
      add(row, 'package', [row.id, row.name, ...row.name.split(/\s(?:\/|\+|—)\s/)], row.owning_issue);
    }
  } catch { return { ...base, status: 'invalid-registry' }; }
  const required = new Map(), optional = new Set(), missing = [];
  try {
    for (const field of ['dependencies', 'requiredEngines', 'optionalEngines', 'requires']) if (host[field] === null) missing.push(field);
    if (host.dependencies !== null) {
      if (!Array.isArray(host.dependencies) || host.dependencies.length > 256) throw Error('dependencies');
      for (const row of host.dependencies) {
        if (!record(row) || !name(row.slug) || !version(row.version) || required.has(row.slug.toLowerCase())) throw Error('dependency');
        required.set(row.slug.toLowerCase(), row.version);
      }
    }
    for (const [field, destination] of [['requiredEngines', required], ['optionalEngines', optional]]) {
      if (host[field] === null) continue;
      if (!Array.isArray(host[field]) || host[field].length > 256) throw Error('engines');
      const observed = new Set();
      for (const value of host[field]) {
        if (!name(value) || observed.has(value.toLowerCase())) throw Error('engine');
        const key = value.toLowerCase(); observed.add(key);
        if (destination === required) { if (!required.has(key)) required.set(key, null); }
        else { if (required.has(key)) throw Error('overlap'); optional.add(key); }
      }
    }
    if (host.requires !== null && (!record(host.requires) || Object.keys(host.requires).length > 256 || Object.entries(host.requires).some(([k,v]) => !name(k) || !version(v)))) throw Error('requires');
  } catch { return { ...base, status: 'invalid-inventory' }; }
  const match = (slug, versionConstraint) => {
    const candidates = [...(index.get(identity(slug))?.values() ?? [])].sort((a,b) => ordered(a.id,b.id));
    return { slug, versionConstraint, candidates, status: candidates.length === 0 ? 'unmapped' : candidates.length === 1 ? 'candidate-review-required' : 'ambiguous', compatibilityVerified: false };
  };
  return { ...base, status: 'review-required', archiveSha256: report.archiveSha256, manifestSha256: host.manifestSha256,
    required: [...required].sort(([a],[b]) => ordered(a,b)).map(([slug,constraint]) => match(slug,constraint)),
    optional: [...optional].sort().map(slug => match(slug,null)),
    hostRequirements: Object.entries(host.requires ?? {}).sort(([a],[b]) => ordered(a,b)).map(([key,constraint]) => ({ name: key, versionConstraint: constraint, status: 'host-review-required' })),
    missingDeclarations: missing };
}
