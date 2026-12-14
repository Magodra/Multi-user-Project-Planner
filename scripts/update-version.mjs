/**
 * Releases a version, as in ar-graph-view and ar-timeline-view. Run from the
 * root package's "version" lifecycle script, which `npm version <version>`
 * calls after bumping the root package.json and before committing and tagging:
 *
 * - gives the workspaces (shared, server, client) the same version, also in
 *   their dependencies on @planning/shared and in package-lock.json;
 * - renames "## Unreleased" in CHANGELOG.md to "## <version>".
 *
 * The "version" script then stages these files, so they go into npm's commit.
 * With --check (the "preversion" script) it only makes sure CHANGELOG.md has
 * an "## Unreleased" section with something in it, before anything changes.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const path = (file) => fileURLToPath(new URL(`../${file}`, import.meta.url));
const UNRELEASED = /^## Unreleased\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/m;

if (process.argv.includes("--check")) {
  const notes = readFileSync(path("CHANGELOG.md"), "utf8").match(UNRELEASED)?.[1].trim();
  if (!notes) {
    console.error('CHANGELOG.md has no "## Unreleased" section with changes: nothing to release.');
    process.exit(1);
  }
  process.exit(0);
}

const version = process.env.npm_package_version;
if (!version) {
  console.error("npm_package_version is not set; run this through npm (npm version ...).");
  process.exit(1);
}

const readJson = (file) => JSON.parse(readFileSync(path(file), "utf8"));
const writeJson = (file, data) => writeFileSync(path(file), `${JSON.stringify(data, null, 2)}\n`);

const WORKSPACES = ["shared", "server", "client"];
const OWN = /^@planning\//;

/** Our own packages' dependencies on each other, at the new version. */
const pinOwn = (deps) => {
  for (const name of Object.keys(deps ?? {})) if (OWN.test(name)) deps[name] = version;
};

for (const ws of WORKSPACES) {
  const file = `${ws}/package.json`;
  const pkg = readJson(file);
  pkg.version = version;
  pinOwn(pkg.dependencies);
  pinOwn(pkg.devDependencies);
  writeJson(file, pkg);
}

const lock = readJson("package-lock.json");
lock.version = version;
for (const key of ["", ...WORKSPACES]) {
  const entry = lock.packages[key];
  if (!entry) continue;
  entry.version = version;
  pinOwn(entry.dependencies);
  pinOwn(entry.devDependencies);
}
writeJson("package-lock.json", lock);
console.log(`package.json of ${WORKSPACES.join(", ")} and package-lock.json: version ${version}`);

const changelog = readFileSync(path("CHANGELOG.md"), "utf8");
const updated = changelog.replace(/^## Unreleased(?=\r?$)/m, `## ${version}`);
if (updated !== changelog) {
  writeFileSync(path("CHANGELOG.md"), updated);
  console.log(`CHANGELOG.md: "## Unreleased" replaced with "## ${version}"`);
} else {
  console.error('CHANGELOG.md has no "## Unreleased" section: nothing to release.');
  process.exit(1);
}
