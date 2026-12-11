#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PROFILE_NAME, PUBLISH_LAYOUTS } from './profiles/structured/constants.mjs';

const USAGE = `Usage:
  node decide.mjs <command> [options]

Commands:
  facts    Extract units, slots, signatures, hints and optional live probes into facts.json
  measure  Verify groups.json against facts.json and compute slot metrics into measures.json
  record   Validate proposals, run profile rules, build artifacts and write decisions.json
  check    Run answer-key-free self-checks and render the transparent decision report in report.md
  publish  Serialize and upload valid profile artifacts (--dry-run default, --write to upload)

Shared options:
  --dir <path>           Local Stardust directory (default: stardust)
  --profile <name>       Decision profile name (default: ${PROFILE_NAME})
  --store-url <url>      Remote REST artifact store base URL (requires --run-id)
  --run-id <id>          Run identifier for remote artifact store
  --store-token-env <V>  Environment variable with bearer token for remote store

Run \`node decide.mjs <command> --help\` for command flags.
`;

const SUBCOMMAND_HELP = {
  facts: `Usage: node decide.mjs facts [--dir <stardust>] [--store-url <url> --run-id <id>] [--live] [--max-pages <n>]
  --dir <path>      Stardust directory (default: stardust)
  --live            Fetch server HTML, run two-read probe and save crops via browser.mjs
  --max-pages <n>   Limit live probe page count
`,
  measure: `Usage: node decide.mjs measure [--dir <stardust>] [--store-url <url> --run-id <id>]
  --dir <path>      Stardust directory (default: stardust)
`,
  record: `Usage: node decide.mjs record [--profile <name>] [--dir <stardust>] [--store-url <url> --run-id <id>] [--attempt <n>]
  --profile <name>  Decision profile name (default: ${PROFILE_NAME})
  --dir <path>      Stardust directory (default: stardust)
  --attempt <n>     Record attempt counter for max-3-tries guard (default: 1)
`,
  check: `Usage: node decide.mjs check [--dir <stardust>] [--store-url <url> --run-id <id>]
  --dir <path>      Stardust directory (default: stardust)
`,
  publish: `Usage: node decide.mjs publish [--profile <name>] [--dir <stardust>] [--org <org> --repo <repo> | --site <site>] [--layout auto|prefixed|native] [--content-root <folder>] [--dry-run | --write] [--host-rewrite <from=to>]... [--token-env <NAME> | --token-file <path>]
  --profile <name>          Decision profile name (default: ${PROFILE_NAME})
  --dir <path>              Stardust directory (default: stardust)
  --org <org>               Target DA organization
  --repo <repo>             Target DA repository (alias: --site)
  --site <site>             Target DA site (alias for --repo)
  --layout <mode>           Storage layout: auto (default, probes admin.hlx.page/ping), prefixed (Helix 5 HTML) or native (Helix 6 JSON)
  --content-root <folder>   Target DA folder prefix for prefixed layout (default: ${PROFILE_NAME})
  --dry-run                 Plan and verify without HTTP writes (default)
  --write                   Upload media, schemas and documents, update editor.path for prefixed layout and write published.json
  --host-rewrite <from=to>  Rewrite broken or staging asset hosts before upload (repeatable)
  --token-env <NAME>        Environment variable with IMS token
  --token-file <path>       File holding IMS token
  --admin-url <url>         Override DA admin base URL (Helix 5)
  --content-url <url>       Override DA content base URL (Helix 5)
  --aem-api-url <url>       Override AEM API base URL (Helix 6)
  --hlx-url <url>           Override Helix admin base URL for ping detection
`,
};

const VALUE_FLAGS = new Set([
  '--dir',
  '--profile',
  '--store-url',
  '--run-id',
  '--store-token-env',
  '--max-pages',
  '--attempt',
  '--org',
  '--repo',
  '--site',
  '--layout',
  '--content-root',
  '--token-env',
  '--token-file',
  '--admin-url',
  '--content-url',
  '--aem-api-url',
  '--hlx-url',
]);

const VALID_PUBLISH_LAYOUTS = new Set(Object.values(PUBLISH_LAYOUTS));

const REPEATABLE_VALUE_FLAGS = new Set(['--host-rewrite']);

const BOOLEAN_FLAGS = new Set(['--live', '--dry-run', '--write', '--help', '-h']);
const EXIT_CODES = Object.freeze({
  OK: 0,
  ERROR: 1,
  USAGE: 2,
});

class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.exitCode = EXIT_CODES.USAGE;
  }
}

export function parseCliArgs(argv) {
  if (argv.length === 0) {
    throw new CliUsageError(USAGE.trim());
  }
  if (argv[0] === '--help' || argv[0] === '-h') {
    return { help: true, command: undefined, flags: {} };
  }
  const command = argv[0];
  if (!(command in SUBCOMMAND_HELP)) {
    throw new CliUsageError(`decide: unknown command "${command}". Run with --help for usage.`);
  }
  const flags = {};
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      return { help: true, command, flags };
    }
    if (BOOLEAN_FLAGS.has(token)) {
      flags[token.slice(2)] = true;
      continue;
    }
    if (REPEATABLE_VALUE_FLAGS.has(token)) {
      const nextValue = argv[index + 1];
      if (nextValue === undefined || nextValue.startsWith('-')) {
        throw new CliUsageError(`decide: ${token} needs a value`);
      }
      const key = token.slice(2);
      flags[key] = [...(flags[key] || []), nextValue];
      index += 1;
      continue;
    }
    if (VALUE_FLAGS.has(token)) {
      const nextValue = argv[index + 1];
      if (nextValue === undefined || nextValue.startsWith('-')) {
        throw new CliUsageError(`decide: ${token} needs a value`);
      }
      flags[token.slice(2)] = nextValue;
      index += 1;
      continue;
    }
    throw new CliUsageError(`decide: unknown option "${token}"`);
  }
  return { help: false, command, flags };
}

function parseHostRewrites(rawRules = []) {
  return rawRules.map((ruleText) => {
    const separatorIndex = ruleText.indexOf('=');
    if (separatorIndex <= 0 || separatorIndex === ruleText.length - 1) {
      throw new CliUsageError(`decide publish: --host-rewrite expects <from=to>, got "${ruleText}"`);
    }
    return {
      from: ruleText.slice(0, separatorIndex),
      to: ruleText.slice(separatorIndex + 1),
    };
  });
}

async function buildStoreFromFlags(flags) {
  const { createArtifactStore } = await import('./adapters/artifact-store.mjs');
  if (flags['store-url'] && !flags['run-id']) {
    throw new CliUsageError('decide: --store-url requires --run-id');
  }
  const tokenEnvName = flags['store-token-env'];
  const token = tokenEnvName ? process.env[tokenEnvName] : undefined;
  return createArtifactStore({
    projectRoot: process.cwd(),
    stardustDirectory: flags.dir || 'stardust',
    storeUrl: flags['store-url'],
    runId: flags['run-id'],
    token,
  });
}

async function resolveProfile(flags) {
  const { createDefaultProfileRegistry } = await import(
    './profiles/structured/index.mjs'
  );
  const registry = createDefaultProfileRegistry();
  const profileName = flags.profile || PROFILE_NAME;
  try {
    return registry.get(profileName);
  } catch (error) {
    throw new CliUsageError(`decide: ${error.message}`);
  }
}

async function handleFacts(flags, io) {
  const [store, { UnitExtractor }, { LivePageChecker }] = await Promise.all([
    buildStoreFromFlags(flags),
    import('./core/unit-extractor.mjs'),
    import('./adapters/live-page-checker.mjs'),
  ]);
  const capture = await store.readCapture();
  const extractor = new UnitExtractor();
  const baseFacts = extractor.extractSiteFacts(capture);
  const maxPages = flags['max-pages'] !== undefined ? Number.parseInt(flags['max-pages'], 10) : undefined;
  const runtimeResult = await new LivePageChecker().check({
    pages: capture.pages,
    units: baseFacts.units,
    live: Boolean(flags.live),
    maxPages: Number.isFinite(maxPages) ? maxPages : undefined,
    writeWorkFile: (relativePath, content) => (
      Buffer.isBuffer(content)
        ? store.writeBuffer(`work/${relativePath}`, content)
        : store.writeText(`work/${relativePath}`, content)
    ),
  });
  const facts = extractor.mergeRuntimeFacts(baseFacts, runtimeResult);
  const outputKey = await store.writeJson('facts.json', facts, {
    stage: 'facts',
    readArtifacts: capture.pages.map((page) => page.pageJsonPath),
  });
  io.stdout.write(
    `facts: ${facts.pages.length} page(s), ${facts.units.length} unit(s), ${facts.relationalLinks.length} link(s), runtime=${facts.runtime.status} -> ${outputKey}\n`,
  );
  return EXIT_CODES.OK;
}

async function handleMeasure(flags, io) {
  const [store, { GroupMeasurer }] = await Promise.all([
    buildStoreFromFlags(flags),
    import('./core/group-measurer.mjs'),
  ]);
  const facts = await store.readJson('facts.json');
  if (facts === undefined) {
    throw new CliUsageError('decide measure: missing facts.json. Run `decide.mjs facts` first.');
  }
  const groups = await store.readJson('groups.json');
  if (groups === undefined) {
    throw new CliUsageError('decide measure: missing groups.json. Complete the group stage first.');
  }
  const measured = new GroupMeasurer().measure(facts, groups);
  if (!measured.valid) {
    io.stderr.write(`decide measure: claim verification failed:\n- ${measured.errors.join('\n- ')}\n`);
    return EXIT_CODES.ERROR;
  }
  const outputKey = await store.writeJson('measures.json', { candidates: measured.candidates }, {
    stage: 'measure',
    readArtifacts: ['stardust/decide/facts.json', 'stardust/decide/groups.json'],
  });
  io.stdout.write(`measure: ${measured.candidates.length} candidate(s) measured -> ${outputKey}\n`);
  return EXIT_CODES.OK;
}

async function handleRecord(flags, io) {
  const MAX_RECORD_ATTEMPTS = 3;
  const attempt = flags.attempt !== undefined ? Number.parseInt(flags.attempt, 10) : 1;
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > MAX_RECORD_ATTEMPTS) {
    throw new CliUsageError(`decide record: --attempt must be between 1 and ${MAX_RECORD_ATTEMPTS}`);
  }

  const [store, profile, { DecisionRecorder }] = await Promise.all([
    buildStoreFromFlags(flags),
    resolveProfile(flags),
    import('./core/record-orchestrator.mjs'),
  ]);

  const [facts, measures, proposal, evaluation, priorDecisions] = await Promise.all([
    store.readJson('facts.json'),
    store.readJson('measures.json'),
    store.readJson('proposal.json'),
    store.readJson('evaluation.json'),
    store.readJson('decisions.json'),
  ]);
  if (!facts || !measures || !proposal) {
    throw new CliUsageError('decide record: requires facts.json, measures.json and proposal.json');
  }

  const artifactValidator = profile.createArtifactValidator
    ? await profile.createArtifactValidator({ projectRoot: process.cwd() })
    : undefined;
  const recorder = new DecisionRecorder({ profile, artifactValidator });

  const validation = recorder.validateProposal({ facts, measures, proposal });
  if (!validation.valid) {
    io.stderr.write(`decide record: proposal validation failed (attempt ${attempt}/${MAX_RECORD_ATTEMPTS}):\n`);
    for (const error of validation.errors) {
      io.stderr.write(`- [${error.code}] ${error.candidateId}: ${error.message} (${error.fixHint})\n`);
    }
    return EXIT_CODES.ERROR;
  }

  const recorded = await recorder.recordAll({
    facts,
    measures,
    proposal,
    evaluation: evaluation || { candidates: [] },
    priorDecisions,
  });

  for (const schemaOutput of recorded.schemaOutputs) {
    await store.writePureJson(schemaOutput.relativePath, schemaOutput.schema);
  }
  for (const documentOutput of recorded.documentOutputs) {
    await store.writePureJson(documentOutput.documentRelativePath, documentOutput.document);
    await store.writeJson(documentOutput.metadataRelativePath, documentOutput.meta, {
      stage: 'record',
      readArtifacts: ['stardust/decide/facts.json', 'stardust/decide/proposal.json'],
    });
  }

  const readArtifacts = ['stardust/decide/facts.json', 'stardust/decide/measures.json', 'stardust/decide/proposal.json'];
  await store.writeJson('decisions.json', recorded.decisions, { stage: 'record', readArtifacts });
  const outputKey = await store.writeJson('manifest.json', recorded.manifest, { stage: 'record', readArtifacts });

  io.stdout.write(
    `record (${profile.name}): ${recorded.decisions.candidates.length} decision(s), ${recorded.manifest.schemas.length} schema(s), ${recorded.manifest.documents.length} document(s) -> ${outputKey}\n`,
  );
  return EXIT_CODES.OK;
}

async function handleCheck(flags, io) {
  const [store, { SelfChecker, UsageAggregator }, { ReportWriter }] = await Promise.all([
    buildStoreFromFlags(flags),
    import('./core/self-checker.mjs'),
    import('./core/report-writer.mjs'),
  ]);
  const [facts, groups, measures, decisions, manifest] = await Promise.all([
    store.readJson('facts.json'),
    store.readJson('groups.json'),
    store.readJson('measures.json'),
    store.readJson('decisions.json'),
    store.readJson('manifest.json'),
  ]);
  if (!facts || !decisions) {
    throw new CliUsageError('decide check: requires facts.json and decisions.json');
  }

  const { schemasByType, documentsByKey } = await store.loadGeneratedArtifacts(
    manifest || { schemas: [], documents: [] },
  );
  const selfChecks = new SelfChecker().check({
    facts,
    groups: groups || { candidates: [] },
    decisions,
    manifest: manifest || { schemas: [], documents: [] },
    schemasByType,
    documentsByKey,
  });
  const usage = new UsageAggregator().summarize(await store.readJsonl('work/usage.jsonl'));
  const markdown = new ReportWriter().render({
    selfChecks,
    usage,
    decisions,
    facts,
    measures: measures || { candidates: [] },
  });
  const outputKey = await store.writeText('report.md', markdown, {
    stage: 'check',
    readArtifacts: [
      'stardust/decide/facts.json',
      'stardust/decide/measures.json',
      'stardust/decide/decisions.json',
      'stardust/decide/manifest.json',
    ],
  });

  io.stdout.write(
    `check: valid=${selfChecks.validation.allValid} parity=${(selfChecks.valueParity.parityRate * 100).toFixed(1)}% flags=${selfChecks.flags.total} -> ${outputKey}\n`,
  );
  return EXIT_CODES.OK;
}

async function handlePublish(flags, io) {
  if (flags['dry-run'] && flags.write) {
    throw new CliUsageError('decide publish: pass either --dry-run or --write, not both');
  }
  if (flags.repo && flags.site && flags.repo !== flags.site) {
    throw new CliUsageError('decide publish: --repo and --site disagree. Pass only one or pass the same value.');
  }
  const targetRepository = flags.repo || flags.site;
  const layout = flags.layout || PUBLISH_LAYOUTS.AUTO;
  if (!VALID_PUBLISH_LAYOUTS.has(layout)) {
    throw new CliUsageError(
      `decide publish: invalid --layout "${layout}". Use "${PUBLISH_LAYOUTS.AUTO}", "${PUBLISH_LAYOUTS.PREFIXED}" or "${PUBLISH_LAYOUTS.NATIVE}".`,
    );
  }
  const writeMode = Boolean(flags.write);
  if (writeMode && (!flags.org || !targetRepository)) {
    throw new CliUsageError('decide publish --write: requires --org and --repo (or --site)');
  }
  const hostRewrites = parseHostRewrites(flags['host-rewrite'] || []);

  const [store, profile] = await Promise.all([
    buildStoreFromFlags(flags),
    resolveProfile(flags),
  ]);
  if (!profile.createPublisher) {
    throw new CliUsageError(`decide publish: profile "${profile.name}" does not support publishing`);
  }

  const manifest = await store.readJson('manifest.json');
  if (!manifest) {
    throw new CliUsageError('decide publish: missing manifest.json. Run `decide.mjs record` first.');
  }

  let publisherBundle;
  let schemasByType;
  let documentsByKey;
  let capture;
  try {
    [{ schemasByType, documentsByKey }, publisherBundle, capture] = await Promise.all([
      store.loadGeneratedArtifacts(manifest),
      profile.createPublisher({
        projectRoot: process.cwd(),
        adminBaseUrl: flags['admin-url'],
        contentBaseUrl: flags['content-url'],
        aemApiBaseUrl: flags['aem-api-url'],
        hlxBaseUrl: flags['hlx-url'],
        contentRoot: flags['content-root'],
        layout,
        org: flags.org,
        repo: targetRepository,
        write: writeMode,
        tokenEnv: flags['token-env'],
        tokenFile: flags['token-file'],
      }),
      store.readCapture(),
    ]);
  } catch (error) {
    if (error?.name === 'TokenExpiredError' && typeof error.exitCode === 'number') {
      io.stderr.write(`decide publish: ${error.message}\n`);
      return error.exitCode;
    }
    throw error;
  }

  const { serializer, publisher, TokenExpiredError } = publisherBundle;

  try {
    const assets = serializer.collectPublishAssets({ manifest, schemasByType, documentsByKey, hostRewrites });
    const manifestPath = typeof store.materializePath === 'function'
      ? store.materializePath('work/media-manifest.json')
      : undefined;
    const uploadCachePath = typeof store.materializePath === 'function'
      ? store.materializePath('media-uploads.json')
      : undefined;
    const workDirectory = typeof store.materializePath === 'function'
      ? store.workRoot
      : undefined;

    const assetOutcome = await publisher.uploadAssets(assets, {
      org: flags.org,
      repo: targetRepository,
      write: writeMode,
      manifestPath,
      uploadCachePath,
      mediaDirectory: capture.mediaDirectory,
      workDirectory,
      tokenEnv: flags['token-env'],
      tokenFile: flags['token-file'],
    });
    const plan = await serializer.planPublish({
      manifest,
      schemasByType,
      documentsByKey,
      uploadedUrlBySource: assetOutcome.uploadedUrlBySource,
      unresolvedReasonBySource: assetOutcome.failedBySource,
      hostRewrites,
    });
    const result = await publisher.publish(plan, {
      org: flags.org,
      repo: targetRepository,
      write: writeMode,
      tokenEnv: flags['token-env'],
      tokenFile: flags['token-file'],
      assetUploadEntries: assetOutcome.entries,
    });
    if (writeMode) {
      await store.writeJson('published.json', result, {
        stage: 'publish',
        readArtifacts: ['stardust/decide/manifest.json'],
      });
    }
    io.stdout.write(`${JSON.stringify(result, undefined, 2)}\n`);
    return result.failedCount > 0 ? EXIT_CODES.ERROR : EXIT_CODES.OK;
  } catch (error) {
    if (error instanceof TokenExpiredError) {
      io.stderr.write(`decide publish: ${error.message}\n`);
      return error.exitCode;
    }
    throw error;
  }
}

const COMMAND_HANDLERS = {
  facts: handleFacts,
  measure: handleMeasure,
  record: handleRecord,
  check: handleCheck,
  publish: handlePublish,
};

export async function runCli(argv, io = { stdout: process.stdout, stderr: process.stderr }) {
  try {
    const parsed = parseCliArgs(argv);
    if (parsed.help) {
      io.stdout.write(parsed.command ? SUBCOMMAND_HELP[parsed.command] : USAGE);
      return EXIT_CODES.OK;
    }
    const handler = COMMAND_HANDLERS[parsed.command];
    if (!handler) {
      throw new CliUsageError(`decide: command "${parsed.command}" is not implemented yet`);
    }
    return await handler(parsed.flags, io);
  } catch (error) {
    if (error instanceof CliUsageError) {
      io.stderr.write(`${error.message}\n`);
      return error.exitCode;
    }
    io.stderr.write(`decide: ${error.message}\n`);
    return EXIT_CODES.ERROR;
  }
}

function isEntrypoint() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  const code = await runCli(process.argv.slice(2));
  process.exit(code);
}
