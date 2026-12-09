#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const USAGE = `Usage:
  node decide.mjs <command> [options]

Commands:
  facts    Extract units, slots, signatures, hints and optional live probes into facts.json
  measure  Verify groups.json against facts.json and compute slot metrics into measures.json
  record   Validate proposals, run profile rules, build artifacts and write decisions.json
  check    Run answer-key-free self-checks and render the transparent decision ledger report.md
  check-views Validate views.json bindings and verification evidence for published list/detail views
  publish  Serialize and upload valid profile artifacts (--dry-run default, --write to upload)

Shared options:
  --dir <path>           Local Stardust directory (default: stardust)
  --profile <name>       Decision profile name (default: structured-content)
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
  --profile <name>  Decision profile name (default: structured-content)
  --dir <path>      Stardust directory (default: stardust)
  --attempt <n>     Record attempt counter for max-3-tries guard (default: 1)
`,
  check: `Usage: node decide.mjs check [--dir <stardust>] [--store-url <url> --run-id <id>]
  --dir <path>      Stardust directory (default: stardust)
`,
  'check-views': `Usage: node decide.mjs check-views [--dir <stardust>] [--store-url <url> --run-id <id>]
  --dir <path>      Stardust directory (default: stardust)
  Validate stardust/decide/views.json against facts.json, manifest.json and generated document metadata.
  Checks binding completeness and declared evidence; it does not independently verify the live pages.
`,
  publish: `Usage: node decide.mjs publish [--profile <name>] [--dir <stardust>] [--org <org> --repo <repo> | --site <site>] [--dry-run | --write] [--host-rewrite <from=to>]... [--token-env <NAME> | --token-file <path>]
  --profile <name>          Decision profile name (default: structured-content)
  --dir <path>              Stardust directory (default: stardust)
  --org <org>               Target DA organization
  --repo <repo>             Target DA repository (alias: --site)
  --site <site>             Target DA site (alias for --repo)
  --dry-run                 Plan and round-trip verify without HTTP writes (default)
  --write                   Upload media via da-media-upload, publish schemas/docs and merge editor.path config
  --host-rewrite <from=to>  Rewrite broken or staging asset hosts before upload (repeatable)
  --token-env <NAME>        Environment variable with IMS token
  --token-file <path>       File holding IMS token
  --admin-url <url>         Override DA admin base URL
  --content-url <url>       Override DA content base URL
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
  '--token-env',
  '--token-file',
  '--admin-url',
  '--content-url',
]);

const REPEATABLE_VALUE_FLAGS = new Set(['--host-rewrite']);

const BOOLEAN_FLAGS = new Set(['--live', '--dry-run', '--write', '--help', '-h']);

class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.exitCode = 2;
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
  const { createDefaultProfileRegistry, STRUCTURED_CONTENT_PROFILE_NAME } = await import(
    './profiles/structured-content/index.mjs'
  );
  const registry = createDefaultProfileRegistry();
  const profileName = flags.profile || STRUCTURED_CONTENT_PROFILE_NAME;
  try {
    return registry.get(profileName);
  } catch (error) {
    throw new CliUsageError(`decide: ${error.message}`);
  }
}

async function handleFacts(flags, io) {
  const [store, { UnitExtractor }, { RuntimeProbe }] = await Promise.all([
    buildStoreFromFlags(flags),
    import('./core/unit-extractor.mjs'),
    import('./adapters/runtime-probe.mjs'),
  ]);
  const capture = await store.readCapture();
  const extractor = new UnitExtractor();
  const baseFacts = extractor.extractSiteFacts(capture);
  const maxPages = flags['max-pages'] !== undefined ? Number.parseInt(flags['max-pages'], 10) : undefined;
  const runtimeResult = await new RuntimeProbe().probe({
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
  return 0;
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
    return 1;
  }
  const outputKey = await store.writeJson('measures.json', { candidates: measured.candidates }, {
    stage: 'measure',
    readArtifacts: ['stardust/decide/facts.json', 'stardust/decide/groups.json'],
  });
  io.stdout.write(`measure: ${measured.candidates.length} candidate(s) measured -> ${outputKey}\n`);
  return 0;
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
    return 1;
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
  return 0;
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
  return 0;
}

async function handleCheckViews(flags, io) {
  const [store, { ViewIntegrationChecker }] = await Promise.all([
    buildStoreFromFlags(flags),
    import('./core/self-checker.mjs'),
  ]);
  const [facts, manifest, views] = await Promise.all([
    store.readJson('facts.json'),
    store.readJson('manifest.json'),
    store.readJson('views.json'),
  ]);
  if (!facts || !manifest || !views) {
    throw new CliUsageError('decide check-views: requires facts.json, manifest.json and views.json');
  }
  const { documentsByKey } = await store.loadGeneratedArtifacts(manifest);
  const result = new ViewIntegrationChecker().check({ facts, manifest, documentsByKey, views });
  if (!result.valid) {
    io.stderr.write(`check-views: invalid (${result.errors.length} issue(s))\n`);
    for (const error of result.errors) io.stderr.write(`- ${error}\n`);
    return 1;
  }
  io.stdout.write(
    `check-views: valid documents=${result.validDocumentCount} listings=${result.listingCount} details=${result.detailCount}; declared evidence is present (live behavior not independently verified)\n`,
  );
  return 0;
}

async function handlePublish(flags, io) {
  if (flags['dry-run'] && flags.write) {
    throw new CliUsageError('decide publish: pass either --dry-run or --write, not both');
  }
  if (flags.repo && flags.site && flags.repo !== flags.site) {
    throw new CliUsageError('decide publish: --repo and --site disagree; pass only one or the same value');
  }
  const targetRepository = flags.repo || flags.site;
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

  const [{ schemasByType, documentsByKey }, { serializer, publisher, TokenExpiredError }, capture] = await Promise.all([
    store.loadGeneratedArtifacts(manifest),
    profile.createPublisher({
      projectRoot: process.cwd(),
      adminBaseUrl: flags['admin-url'],
      contentBaseUrl: flags['content-url'],
    }),
    store.readCapture(),
  ]);

  try {
    const assets = serializer.collectPublishAssets({ manifest, schemasByType, documentsByKey, hostRewrites });
    const manifestPath = typeof store.materializePath === 'function'
      ? store.materializePath('work/media-manifest.json')
      : undefined;
    const ledgerPath = typeof store.materializePath === 'function'
      ? store.materializePath('media-ledger.json')
      : undefined;
    const workDirectory = typeof store.materializePath === 'function'
      ? store.workRoot
      : undefined;

    const assetOutcome = await publisher.uploadAssets(assets, {
      org: flags.org,
      repo: targetRepository,
      write: writeMode,
      manifestPath,
      ledgerPath,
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
    io.stdout.write(`${JSON.stringify(result, undefined, 2)}\n`);
    return result.failedCount > 0 ? 1 : 0;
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
  'check-views': handleCheckViews,
  publish: handlePublish,
};

export async function runCli(argv, io = { stdout: process.stdout, stderr: process.stderr }) {
  try {
    const parsed = parseCliArgs(argv);
    if (parsed.help) {
      io.stdout.write(parsed.command ? SUBCOMMAND_HELP[parsed.command] : USAGE);
      return 0;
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
    return 1;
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
