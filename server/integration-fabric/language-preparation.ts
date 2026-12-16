import { snapshotPlainData } from "./plain-data.ts";

// Provisional projection of importer metadata, not an archive reader or executable manifest.
export type LanguageCandidate = {
  language: "typescript" | "php" | "python" | "rust";
  framework: "none" | "laravel-candidate" | "wordpress-candidate";
  manifests: string[];
  locks: string[];
  sources: string[];
  tests: string[];
  review: string[];
};
export type LanguagePreparation = { status: "candidate" | "blocked"; errors: string[]; candidates: LanguageCandidate[]; activationAllowed: false };
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const digest = /^[a-f0-9]{64}$/;
function safePath(v: unknown): v is string {
  return typeof v === "string" && v.length <= 512 && v.length > 0 && /^[A-Za-z0-9_./@+ -]+$/.test(v) && v.split("/").every(p=>p.length>0 && p!=="." && p!==".." && p.trim()===p && !p.endsWith("."));
}
/** One package-root-relative inventory. Paths and hashes are claims from the importer;
 * this function never reads files, installs packages, executes code or certifies evidence.
 */
export function prepareLanguages(input: unknown): LanguagePreparation {
  const blocked = (error: string): LanguagePreparation => ({status:"blocked",errors:[error],candidates:[],activationAllowed:false});
  const data=snapshotPlainData(input);
  if(!data.ok || !record(data.value) || Object.keys(data.value).length!==2 || data.value.schemaVersion!==1 || !Array.isArray(data.value.files) || data.value.files.length>5000) return blocked("inventory.shape");
  const paths=new Set<string>(), folded=new Set<string>();
  for(const entry of data.value.files) {
    if(!record(entry) || Object.keys(entry).length!==2 || !safePath(entry.path) || typeof entry.sha256!=="string" || !digest.test(entry.sha256)) return blocked("inventory.entry");
    const key=entry.path.toLowerCase();
    if(folded.has(key)) return blocked("inventory.duplicate");
    folded.add(key);paths.add(entry.path);
  }
  const files=[...paths].sort();
  // Exclude vendor/build trees from candidate source and test discovery, not from validation.
  const sourceFiles=files.filter(p=>!p.split("/").some(s=>["node_modules","vendor","target","dist","build",".git",".venv"].includes(s.toLowerCase())));
  const pick=(names:string[])=>names.filter(p=>paths.has(p)).sort();
  const candidates:LanguageCandidate[]=[];
  function add(language:LanguageCandidate["language"], framework:LanguageCandidate["framework"], suffix:RegExp, manifestNames:string[], lockNames:string[]):void {
    const manifests=pick(manifestNames), locks=pick(lockNames);
    const relevant=sourceFiles.filter(p=>suffix.test(p));
    if(!relevant.length || !manifests.length) return;
    const tests=relevant.filter(p=>/(^|\/)(tests?|__tests__)(\/|$)|(?:\.test|\.spec)\.[^.]+$|(?:^|\/)test_[^/]+\.py$|Test\.php$/.test(p));
    const review=["review-source-hashes","review-license-and-dependencies","review-runtime-contract"];
    if(!locks.length) review.push("lockfile-not-observed");
    if(!tests.length) review.push("tests-not-observed");
    if(framework!=="none") review.push("confirm-framework-from-source");
    if(language==="php" && manifests.includes("extension.json")) review.push("confirm-extension-manifest","review-host-framework-dependencies");
    candidates.push({language,framework,manifests,locks,sources:relevant.filter(p=>!tests.includes(p)),tests,review});
  }
  add("typescript","none",/\.(?:ts|tsx|mts|cts)$/,["package.json","tsconfig.json"],["package-lock.json","pnpm-lock.yaml","yarn.lock","bun.lock"]);
  const laravel=paths.has("artisan")&&paths.has("bootstrap/app.php");
  const wordpress=paths.has("wp-includes/version.php")||sourceFiles.some(p=>p.startsWith("wp-content/plugins/"));
  if(laravel&&wordpress) return blocked("inventory.framework-ambiguous");
  add("php",laravel?"laravel-candidate":wordpress?"wordpress-candidate":"none",/\.php$/,["composer.json","extension.json",...(wordpress?["wp-includes/version.php"]:[])],["composer.lock"]);
  add("python","none",/\.py$/,["pyproject.toml","requirements.txt","setup.py"],["uv.lock","poetry.lock","Pipfile.lock"]);
  add("rust","none",/\.rs$/,["Cargo.toml"],["Cargo.lock"]);
  return candidates.length?{status:"candidate",errors:[],candidates,activationAllowed:false}:blocked("inventory.unsupported");
}
