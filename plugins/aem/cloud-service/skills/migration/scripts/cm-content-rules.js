/**
 * Cloud Manager OakPAL checks over content packages (Branch J, `cm-quality-precheck.js`)
 *
 * Reads the FileVault sources under every `jcr_root` of the project and predicts
 * the package-level issues Cloud Manager's Code Quality step reports:
 *
 *   - CloudServiceIncompatibleWorkflowProcess (Bug, Blocker: fails Reliability):
 *     a workflow model step whose PROCESS Adobe's wf-migrator removes.
 *   - ConfigAndInstallShouldOnlyContainOsgiNodes (Bug, Major): a `config` or
 *     `install` node under /apps with other children than OSGi configurations.
 *   - SupportedRunmode, StaticTemplateUsage, LegacyFoundationComponentUsage,
 *     ComponentWithOnlyClassicUIDialog (Code Smell, Minor).
 *
 * Each finding carries the repository path (`jcrPath`) Cloud Manager names in
 * its message, so a local run can be paired with a real export.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { fixFor } = require('./cm-issues-report.js');

// Workflow processes Adobe's Asset Workflow Migration Tool (wf-migrator) removes from a model, by its category
// (aem-cloud-migration src/main/resources/workflowSteps.properties). Cloud Manager reports each as incompatible.
const WF_CATEGORIES = {
  UNNECESSARY: ['not necessary in AEM as a Cloud Service', [
    'com.day.cq.dam.core.impl.process.DamMetadataWritebackWorkflowCompletedProcess', 'com.day.cq.dam.core.process.DeleteImagePreviewProcess',
    'com.day.cq.dam.s7dam.common.process.DMEncodeVideoWorkflowCompletedProcess', 'com.day.cq.dam.core.process.GateKeeperProcess',
  ]],
  NUI_OOTB: ['provided by the Asset Compute Service', ['com.day.cq.dam.core.process.AssetOffloadingProcess', 'com.day.cq.dam.core.process.MetadataProcessorProcess']],
  DMS7_OOTB: ['provided by the Dynamic Media connectors', [
    'com.adobe.cq.dam.dm.process.workflow.DMImageProcess', 'com.day.cq.dam.s7dam.common.process.S7VideoThumbnailProcess',
    'com.day.cq.dam.scene7.impl.process.Scene7UploadProcess', 'com.day.cq.dam.s7dam.common.process.VideoProxyServiceProcess',
    'com.day.cq.dam.s7dam.common.process.VideoThumbnailDownloadProcess', 'com.day.cq.dam.s7dam.common.process.VideoUserUploadedThumbnailProcess',
    'com.day.cq.dam.scene7.impl.process.Scene7BatchUploadProcess', 'com.day.cq.dam.scene7.impl.process.DirectBinaryAccessS7UplProcess',
  ]],
  NUI_MIGRATED: ['migrated to an Asset Compute processing profile rendition', [
    'com.day.cq.dam.core.process.CommandLineProcess', 'com.day.cq.dam.core.process.CreatePdfPreviewProcess',
    'com.day.cq.dam.core.process.CreateWebEnabledImageProcess', 'com.day.cq.dam.video.FFMpegThumbnailProcess',
    'com.day.cq.dam.video.FFMpegTranscodeProcess', 'com.day.cq.dam.core.process.ThumbnailProcess', 'com.day.cq.dam.core.impl.process.ThumbnailProcess',
  ]],
  UNSUPPORTED: ['not supported; agree a replacement (custom Asset Compute worker, profile rendition) or drop it', [
    'com.day.cq.dam.cameraraw.process.CameraRawHandlingProcess', 'com.day.cq.dam.pdfrasterizer.process.PdfRasterizerHandlingProcess',
    'com.day.cq.dam.core.process.AddPropertyWorkflowProcess', 'com.day.cq.dam.core.process.CreateSubAssetsProcess',
    'com.day.cq.dam.core.process.DownloadAssetProcess', 'com.day.cq.dam.word.process.ExtractImagesProcess', 'com.day.cq.dam.word.process.ExtractPlainProcess',
    'com.day.cq.dam.ids.impl.process.IDSJobProcess', 'com.day.cq.dam.indd.process.INDDMediaExtractProcess', 'com.day.cq.dam.indd.process.INDDPageExtractProcess',
    'com.day.cq.dam.core.impl.lightbox.LightboxUpdateAssetProcess', 'com.day.cq.dam.pim.impl.sourcing.upload.process.ProductAssetsUploadProcess',
    'com.day.cq.dam.core.process.SendDownloadAssetEmailProcess', 'com.day.cq.dam.similaritysearch.internal.workflow.smarttags.StartTrainingProcess',
    'com.day.cq.dam.similaritysearch.internal.workflow.smarttags.TransferTrainingDataProcess', 'com.day.cq.dam.switchengine.process.SwitchEngineHandlingProcess',
    'com.day.cq.dam.core.impl.process.BatchThumbnailProcess', 'com.day.cq.dam.core.process.CreateThumbnailProcess',
  ]],
};
const INCOMPATIBLE_PROCESS = new Map(Object.values(WF_CATEGORIES).flatMap(([why, classes]) => classes.map((c) => [c, why])));

const RUNMODE_SERVICES = new Set(['author', 'publish']);
const RUNMODE_ENVIRONMENTS = new Set(['dev', 'stage', 'prod', 'rde']);
const OSGI_DIR = /^(config|install)(?:\.(.+))?$/;
const OSGI_FILE = /\.(?:config|cfg|cfg\.json|json|jar|xml)$/;
// Only these trees hold code and configuration that the checks below apply to; /content is skipped for speed.
const SCOPES = ['/apps/', '/conf/', '/etc/', '/var/workflow/'];

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text[i] === '\n') line++;
  return line;
}

function rel(root, file) {
  return path.relative(root, file).split(path.sep).join('/');
}

/** Minimal FileVault XML tree: `{ name, attrs, children, index }`. */
function parseVaultXml(xml) {
  const root = { name: '#doc', attrs: {}, children: [], index: 0 };
  const stack = [root];
  const re = /<(\/?)([A-Za-z_][\w:.\-]*)((?:\s+[\w:.\-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    m[3].replace(/([\w:.\-]+)\s*=\s*"([^"]*)"/g, (_, k, v) => { attrs[k] = v; return ''; });
    const node = { name: m[2], attrs, children: [], index: m.index };
    stack[stack.length - 1].children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}

function vaultValue(v) {
  return v == null ? null : String(v).replace(/^\{[A-Za-z]+\}/, '');
}

/** FileVault file-name escaping: `_cq_dialog` → `cq:dialog`, `__x` → `_x`, `%3a` → `:`. */
function decodeSegment(seg) {
  const n = /^_([A-Za-z][\w-]*)_(.+)$/.test(seg) ? seg.replace(/^_([A-Za-z][\w-]*)_/, '$1:') : seg.replace(/^__/, '_');
  return n.replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
const decodeElement = (name) => name.replace(/_x([0-9a-fA-F]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

const JCR_ROOT = `${path.sep}jcr_root${path.sep}`;

/** Repository path of a file or directory under `jcr_root` (a `.content.xml` stands for its directory's node). */
function repositoryPath(file) {
  const i = file.lastIndexOf(JCR_ROOT);
  if (i < 0) return null;
  const segs = file.slice(i + JCR_ROOT.length).split(path.sep).filter(Boolean);
  const base = segs[segs.length - 1];
  if (base === '.content.xml') segs.pop();
  else if (base && base.endsWith('.xml')) segs[segs.length - 1] = base.slice(0, -4);
  return `/${segs.map(decodeSegment).join('/')}`;
}

const inScope = (p) => SCOPES.some((s) => `${p}/`.startsWith(s));
const typeOf = (node) => vaultValue(node.attrs['jcr:primaryType']);

/** Every node of every docview XML file in scope: `{ path, name, attrs, children, index, file, xml }`. */
function contentNodes(files) {
  const out = [];
  for (const file of files) {
    if (!file.endsWith('.xml')) continue;
    const base = repositoryPath(file);
    if (!base || !inScope(base)) continue;
    let xml;
    try { xml = fs.readFileSync(file, 'utf8'); } catch { continue; }
    if (!xml.includes('jcr:root')) continue;
    const top = parseVaultXml(xml).children.find((c) => c.name === 'jcr:root');
    if (!top) continue;
    const visit = (node, nodePath) => {
      const entry = { ...node, path: nodePath, name: nodePath.slice(nodePath.lastIndexOf('/') + 1), file, xml, children: [] };
      out.push(entry);
      entry.children = node.children.map((c) => visit(c, `${nodePath === '/' ? '' : nodePath}/${decodeElement(c.name)}`));
      return entry;
    };
    visit(top, base);
  }
  return out;
}

function checkWorkflowProcesses(nodes, at) {
  const findings = [];
  for (const n of nodes) {
    if (!n.path.includes('/workflow/models/')) continue;
    const meta = n.children.find((c) => c.name === 'metaData');
    const process = meta && vaultValue(meta.attrs.PROCESS);
    if (!process || !INCOMPATIBLE_PROCESS.has(process)) continue;
    const title = n.attrs['jcr:title'] || n.attrs.title || '';
    findings.push({ rule: 'CloudServiceIncompatibleWorkflowProcess', ...at(n), jcrPath: n.path, processClass: process,
      message: `The workflow process definition at ${n.path} [${title}] uses a workflow process ${process} which is not supported on AEM as a Cloud Service.`,
      fix: `${fixFor('CloudServiceIncompatibleWorkflowProcess')} wf-migrator: ${INCOMPATIBLE_PROCESS.get(process)}.` });
  }
  return findings;
}

const configAndInstallMessage = (p) => `Node ${p} is an OSGi config or install path which contains non-OSGi-related children that will not be visible to non-administrative users.`;
const CONFIG_AND_INSTALL_FIX = fixFor('ConfigAndInstallShouldOnlyContainOsgiNodes');

function checkConfigAndInstall(root, nodes, dirs, at) {
  const findings = [];
  const seen = new Set();
  const add = (f) => { if (!seen.has(f.jcrPath)) { seen.add(f.jcrPath); findings.push(f); } };
  for (const n of nodes) {
    if (!n.path.startsWith('/apps/') || !OSGI_DIR.test(n.name)) continue;
    // A child without jcr:primaryType only declares the order of a node defined in its own file.
    if (n.children.some((c) => typeOf(c) && typeOf(c) !== 'sling:OsgiConfig')) {
      add({ rule: 'ConfigAndInstallShouldOnlyContainOsgiNodes', ...at(n), jcrPath: n.path, message: configAndInstallMessage(n.path), fix: CONFIG_AND_INSTALL_FIX });
    }
  }
  for (const dir of dirs) {
    const p = repositoryPath(dir);
    if (!p || !p.startsWith('/apps/') || !OSGI_DIR.test(path.basename(dir))) continue;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const foreign = entries.some((e) => {
      // The package build drops dot-files and -directories (.DS_Store, .vlt, .svn), so Cloud Manager never sees them.
      if (e.name.startsWith('.') && e.name !== '.content.xml') return false;
      if (e.isFile()) return e.name !== '.content.xml' && !OSGI_FILE.test(e.name);
      if (!e.isDirectory()) return false;
      const content = path.join(dir, e.name, '.content.xml');
      return !(fs.existsSync(content) && /jcr:primaryType="sling:OsgiConfig"/.test(fs.readFileSync(content, 'utf8')));
    });
    if (foreign) add({ rule: 'ConfigAndInstallShouldOnlyContainOsgiNodes', file: rel(root, dir), line: null, jcrPath: p, message: configAndInstallMessage(p), fix: CONFIG_AND_INSTALL_FIX });
  }
  return findings;
}

const RUNMODE_FIX = fixFor('SupportedRunmode');

function checkRunmodes(root, dirs) {
  const findings = [];
  for (const dir of dirs) {
    const p = repositoryPath(dir);
    const m = OSGI_DIR.exec(path.basename(dir));
    if (!p || !p.startsWith('/apps/') || !m || !m[2]) continue;
    const tokens = m[2].split('.');
    const install = m[1] === 'install';
    const known = (t) => RUNMODE_SERVICES.has(t) || (!install && RUNMODE_ENVIRONMENTS.has(t));
    const base = { rule: 'SupportedRunmode', file: rel(root, dir), line: null, jcrPath: p, fix: RUNMODE_FIX };
    const unknown = tokens.filter((t) => !known(t));
    for (const t of unknown) findings.push({ ...base, message: `The OSGi installer path ${p} uses a runmode ${t} that is not supported on AEM as a Cloud Service.` });
    if (unknown.length) continue;
    const valid = install
      ? tokens.length === 1
      : tokens.length === 1 || (tokens.length === 2 && RUNMODE_SERVICES.has(tokens[0]) && RUNMODE_ENVIRONMENTS.has(tokens[1]));
    if (!valid) findings.push({ ...base, message: `The OSGi installer path ${p} combines the run modes ${tokens.join('.')} in a way AEM as a Cloud Service does not support: use <service>.<environment>.` });
  }
  return findings;
}

function checkComponentsAndTemplates(nodes, at) {
  const findings = [];
  for (const n of nodes) {
    if (!n.path.startsWith('/apps/')) continue;
    const type = typeOf(n);
    if (type === 'cq:Template') {
      findings.push({ rule: 'StaticTemplateUsage', ...at(n), jcrPath: n.path,
        message: `${n.path} is a Static Template under /apps. The use of Editable Templates is recommended.`,
        fix: fixFor('StaticTemplateUsage') });
    }
    if (type !== 'cq:Component') continue;
    const superType = vaultValue(n.attrs['sling:resourceSuperType']);
    if (superType && /^(?:\/libs\/)?foundation\/components\//.test(superType)) {
      const legacy = superType.replace(/^\/libs\//, '');
      findings.push({ rule: 'LegacyFoundationComponentUsage', ...at(n), jcrPath: n.path,
        message: `The component ${n.path} extends the legacy foundation component ${legacy}.`,
        fix: fixFor('LegacyFoundationComponentUsage') });
    }
    const dir = path.basename(n.file) === '.content.xml' && n.path === repositoryPath(n.file) ? path.dirname(n.file) : null;
    const has = (name, encoded) => n.children.some((c) => c.name === name)
      || Boolean(dir && [encoded, `${encoded}.xml`].some((e) => fs.existsSync(path.join(dir, e))));
    for (const [classic, touch, what] of [['dialog', 'cq:dialog', 'dialog'], ['design_dialog', 'cq:design_dialog', 'design dialog']]) {
      if (has(classic, classic) && !has(touch, `_${touch.replace(':', '_')}`)) {
        findings.push({ rule: 'ComponentWithOnlyClassicUIDialog', ...at(n), jcrPath: n.path,
          message: `Component ${n.path} has a Classic UI ${what}, but no corresponding Touch UI ${what}.`,
          fix: fixFor('ComponentWithOnlyClassicUIDialog') });
      }
    }
  }
  return findings;
}

/**
 * Package-level checks over `files` (every file under a `jcr_root` of the project). Severity, type and
 * Cloud Manager severity are added by the caller from `CM_RULES`.
 */
function checkContentRules(root, files) {
  const nodes = contentNodes(files);
  const at = (n) => ({ file: rel(root, n.file), line: lineAt(n.xml, n.index) });
  const dirs = new Set();
  for (const f of files) {
    for (let d = path.dirname(f); d.includes(JCR_ROOT); d = path.dirname(d)) if (OSGI_DIR.test(path.basename(d))) dirs.add(d);
  }
  return [
    ...checkWorkflowProcesses(nodes, at),
    ...checkConfigAndInstall(root, nodes, dirs, at),
    ...checkRunmodes(root, dirs),
    ...checkComponentsAndTemplates(nodes, at),
  ];
}

module.exports = { checkContentRules, parseVaultXml, vaultValue, lineAt, rel, repositoryPath, INCOMPATIBLE_PROCESS };
