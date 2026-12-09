import { ProfileRegistry } from '../../core/profile-registry.mjs';
import { PROFILE_NAME } from './constants.mjs';
import {
  DEFAULT_STRUCTURED_CONTENT_RULES,
  STRUCTURED_CONTENT_FALLBACK_DEFAULTS,
} from './rules.mjs';
import { ProposalValidator } from './proposal-validator.mjs';
import { StructuredContentArtifactBuilder } from './document-builder.mjs';

export { PROFILE_NAME };

export function createStructuredProfile({
  rules = DEFAULT_STRUCTURED_CONTENT_RULES,
  validator = new ProposalValidator(),
  sharedRefs,
  artifactBuilder,
} = {}) {
  return {
    name: PROFILE_NAME,
    description: 'Detect DA structured content types, schemas and documents.',
    positiveClassification: PROFILE_NAME,
    rules: [...rules],
    fallbackDefaults: { ...STRUCTURED_CONTENT_FALLBACK_DEFAULTS },
    validator,
    artifactBuilder: artifactBuilder || new StructuredContentArtifactBuilder({ sharedRefs }),
    async createArtifactValidator({ projectRoot }) {
      const { DaSchemaValidator } = await import('./adapters/da-schema-validator.mjs');
      return new DaSchemaValidator({ projectRoot });
    },
    async createPublisher({
      projectRoot = process.cwd(),
      adminBaseUrl,
      contentBaseUrl,
      contentRoot,
      storageLayout,
    } = {}) {
      const [
        { PrefixedDaLayout },
        { Helix5Serializer },
        { DaSourcePublisher },
        { TokenExpiredError },
      ] = await Promise.all([
        import('./adapters/storage-layout.mjs'),
        import('./adapters/da-serializer.mjs'),
        import('./adapters/da-publisher.mjs'),
        import('./adapters/da-auth.mjs'),
      ]);
      const resolvedLayout = storageLayout || new PrefixedDaLayout({ contentRoot });
      return {
        storageLayout: resolvedLayout,
        serializer: new Helix5Serializer({ projectRoot, storageLayout: resolvedLayout }),
        publisher: new DaSourcePublisher({
          adminBaseUrl,
          contentBaseUrl,
          storageLayout: resolvedLayout,
        }),
        TokenExpiredError,
      };
    },
  };
}

export function createDefaultProfileRegistry() {
  return new ProfileRegistry().register(createStructuredProfile());
}
