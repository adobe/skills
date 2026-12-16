'use strict';

const { FAILURE_CLASSES } = require('../../failure-classes.js');
const { readJarManifest, manifestImportsPackage } = require('../lib/jar.js');
const { getBundleDiagnosis } = require('../lib/diagnosis.js');
const { bundleGate } = require('../lib/runtime-gate.js');

module.exports = {
  describe: 'Sling Replication Agent → CQ Replicator or Sling Distribution API',
  discover: (jar, args) => {
    // Only the Sling Replication Agent API is missing from the Cloud Service SDK;
    // CQ Replicator and Sling Distribution are both supported.
    const manifest = readJarManifest(jar);
    const importsDistribution = manifestImportsPackage(manifest, 'org.apache.sling.distribution');
    const importsCqReplication = manifestImportsPackage(manifest, 'com.day.cq.replication');
    const importsSlingReplication = manifestImportsPackage(manifest, 'org.apache.sling.replication');
    return { importsDistribution, importsCqReplication, importsSlingReplication, fqcn: (args && args.fqcn) || null };
  },
  async verify({ bundleBSN, discovered, args }) {
    // Bundle state via MCP. Manifest headers are inspected offline from the
    // built artifact (see discover); the publishing service references are not
    // exposed by diagnose-osgi-bundle today — tracked as a restricted check.
    const diagnosis = await getBundleDiagnosis({ bundleBSN, args });
    const bundleFailure = bundleGate(diagnosis, bundleBSN);
    if (bundleFailure) return bundleFailure;

    if (discovered.importsSlingReplication) {
      return {
        result: 'fail',
        failure_class: FAILURE_CLASSES.CONTRACT_MISMATCH,
        bundle_state: 'Active', component_state: 'Active',
        evidence: 'bundle still imports org.apache.sling.replication, which the Cloud Service SDK does not provide — migration incomplete',
      };
    }
    if (!discovered.importsCqReplication && !discovered.importsDistribution) {
      return {
        result: 'fail',
        failure_class: FAILURE_CLASSES.CONTRACT_MISMATCH,
        bundle_state: 'Active', component_state: 'Active',
        evidence: 'bundle imports neither com.day.cq.replication nor org.apache.sling.distribution — no supported publishing API',
      };
    }

    return {
      result: 'pass',
      bundle_state: 'Active', component_state: 'Active',
      restricted: true,
      restricted_reason: 'Replicator/Distributor service reference not exposed by diagnose-osgi-bundle',
      checks: { imports_cq_replication: discovered.importsCqReplication, imports_distribution: discovered.importsDistribution },
    };
  },
};
