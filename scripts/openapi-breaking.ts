// Fails when the HTTP API or the provisioning document schema breaks the last
// release (`npm run openapi:breaking`). Both specs are read from the newest
// `tereo@*` tag with `git show` and compared with oasdiff, a pinned release
// downloaded and checksum-verified on first use.
//
//   npm run openapi:breaking                       against the newest tag
//   npm run openapi:breaking -- tereo@0.10.0       against another tag
//   OASDIFF_BIN=/path/to/oasdiff                   use this binary instead
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { arch, platform, tmpdir } from "node:os";
import path from "node:path";
import { parse, stringify } from "yaml";

const OASDIFF_VERSION = "1.42.0";

// From the release's checksums.txt, so a changed or tampered download fails.
const OASDIFF_SHA256: Record<string, string> = {
  darwin_all:
    "3c07a587a766a391bbf13cae77458ae41d139280f226ea9df02ec49138e644f8",
  linux_amd64:
    "38e86350eac8a1cb6e0dfe2e87b0fee04ebb44f552e2db693ce7284cbaed9462",
  linux_arm64:
    "6a61b7ae41de86fd9b2dcf3ef082ac8394fc1a34e26e6ad9f047578f944d0987",
};

const REPO = path.resolve(import.meta.dirname, "..");
const OPENAPI = "packages/tereo/openapi/bundled-openapi.yaml";
const PROVISIONING = "packages/tereo/provisioning.schema.json";
// The severity file takes no comments. It makes response enum additions warnings
// (consumers must ignore values they do not know) and removals of response
// fields, statuses and enum values, and of request fields and parameters,
// errors; oasdiff counts those removals compatible by default.
const SEVERITY = path.join(REPO, "packages/tereo/openapi/oasdiff-severity.txt");

const run = (command: string, args: string[], cwd = REPO) =>
  spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 256 << 20 });

const fail = (message: string): never => {
  console.error(message);
  process.exit(2);
};

/** The pinned oasdiff binary, downloaded once into a cache directory. */
const oasdiffBinary = async (): Promise<string> => {
  if (process.env.OASDIFF_BIN) return process.env.OASDIFF_BIN;

  const key =
    platform() === "darwin"
      ? "darwin_all"
      : `${platform()}_${arch() === "arm64" ? "arm64" : "amd64"}`;
  const expected = OASDIFF_SHA256[key];
  if (!expected) fail(`No pinned oasdiff for ${key}; set OASDIFF_BIN.`);

  const dir = path.join(tmpdir(), `tereo-oasdiff-${OASDIFF_VERSION}-${key}`);
  const binary = path.join(dir, "oasdiff");
  if (existsSync(binary)) return binary;

  const url = `https://github.com/oasdiff/oasdiff/releases/download/v${OASDIFF_VERSION}/oasdiff_${OASDIFF_VERSION}_${key}.tar.gz`;
  const response = await fetch(url);
  if (!response.ok) fail(`Downloading ${url} failed: ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(archive).digest("hex");
  if (actual !== expected) {
    fail(`oasdiff checksum mismatch for ${url}: ${actual}`);
  }

  mkdirSync(dir, { recursive: true });
  const tarball = path.join(dir, "oasdiff.tar.gz");
  writeFileSync(tarball, archive);
  const untar = run("tar", ["-xzf", tarball, "-C", dir, "oasdiff"]);
  if (untar.status !== 0) fail(`Unpacking oasdiff failed: ${untar.stderr}`);
  return binary;
};

/** The release to compare with: the argument, else the newest `tereo@*` tag. */
const baseTag = (): string | null => {
  const given = process.argv[2] ?? process.env.OPENAPI_BASE_TAG;
  if (given) return given;
  const tags = run("git", ["tag", "-l", "tereo@*", "--sort=-v:refname"]);
  return tags.stdout.split("\n")[0] || null;
};

const fileAt = (tag: string, file: string): string | null => {
  const shown = run("git", ["show", `${tag}:${file}`]);
  return shown.status === 0 ? shown.stdout : null;
};

/**
 * oasdiff compares paths, not webhooks, so each webhook becomes a path whose
 * 200 response carries the payload: a removed or retyped payload property is
 * then judged as it is for any response.
 */
const webhooksAsPaths = (spec: string): string => {
  const doc = parse(spec) as {
    paths: Record<string, unknown>;
    webhooks?: Record<string, { post?: Record<string, unknown> }>;
  };
  for (const [name, item] of Object.entries(doc.webhooks ?? {})) {
    const post = item.post as {
      operationId: string;
      requestBody: { content: unknown };
    };
    doc.paths[`/__webhooks__/${name}`] = {
      post: {
        operationId: post.operationId,
        responses: {
          "200": { description: "payload", content: post.requestBody.content },
        },
      },
    };
  }
  delete doc.webhooks;
  return stringify(doc);
};

/** The provisioning schema as the request body of one operation. */
const provisioningAsApi = (schemaJson: string): string => {
  const { $schema: _draft, $defs, ...schema } = JSON.parse(schemaJson);
  const inlined = JSON.parse(
    JSON.stringify(schema).replaceAll("#/$defs/", "#/components/schemas/")
  );
  return stringify({
    openapi: "3.1.0",
    info: { title: "Provisioning document", version: "1" },
    paths: {
      "/provisioning": {
        post: {
          operationId: "provision",
          requestBody: {
            required: true,
            content: { "application/json": { schema: inlined } },
          },
          responses: { "200": { description: "applied" } },
        },
      },
    },
    components: { schemas: $defs ?? {} },
  });
};

const tag = baseTag();
if (!tag) {
  console.log("No tereo@* tag to compare with; nothing to check.");
  process.exit(0);
}
const exists = run("git", ["rev-parse", "--verify", "--quiet", tag]);
if (exists.status !== 0) fail(`No tag or revision ${tag}; fetch the tags.`);

const oasdiff = await oasdiffBinary();
const work = mkdtempSync(path.join(tmpdir(), "tereo-openapi-breaking-"));
let failed = false;

/** Compares two documents, printing the changes; any ERR fails the run. */
const compare = (title: string, base: string, current: string) => {
  const files = [
    path.join(work, `${title}-base.yaml`),
    path.join(work, `${title}-current.yaml`),
  ];
  writeFileSync(files[0]!, base);
  writeFileSync(files[1]!, current);
  console.log(`\n== ${title}: ${tag} -> working tree`);
  const result = spawnSync(
    oasdiff,
    [
      "breaking",
      files[0]!,
      files[1]!,
      "--fail-on",
      "ERR",
      "--severity-levels",
      SEVERITY,
    ],
    { cwd: REPO, stdio: "inherit" }
  );
  if (result.status !== 0) failed = true;
};

try {
  const baseApi = fileAt(tag, OPENAPI);
  if (baseApi === null) fail(`${tag} has no ${OPENAPI}`);
  compare(
    "api",
    webhooksAsPaths(baseApi!),
    webhooksAsPaths(readFileSync(path.join(REPO, OPENAPI), "utf8"))
  );

  const baseSchema = fileAt(tag, PROVISIONING);
  if (baseSchema === null) {
    console.log(`\n${tag} has no ${PROVISIONING}; skipping it.`);
  } else {
    compare(
      "provisioning",
      provisioningAsApi(baseSchema),
      provisioningAsApi(readFileSync(path.join(REPO, PROVISIONING), "utf8"))
    );
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failed) {
  console.error(
    "\nBreaking changes against the last release. See docs/stability.md; " +
      "additions only, until the next major."
  );
}
process.exitCode = failed ? 1 : 0;
