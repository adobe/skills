import { ProfileRegistry } from '../../core/profile-registry.mjs';
import {
  DEFAULT_STRUCTURED_CONTENT_RULES,
  STRUCTURED_CONTENT_FALLBACK_DEFAULTS,
} from './rules.mjs';
import { ProposalValidator } from './proposal-validator.mjs';
import { StructuredContentArtifactBuilder } from './document-builder.mjs';

export const STRUCTURED_CONTENT_PROFILE_NAME = 'structured-content';

export function createStructuredContentProfile({
  rules = DEFAULT_STRUCTURED_CONTENT_RULES,
  validator = new ProposalValidator(),
  artifactBuilder = new StructuredContentArtifactBuilder(),
} = {}) {
  return {
    name: STRUCTURED_CONTENT_PROFILE_NAME,
    description: 'Detect DA structured content types, schemas and item documents.',
    positiveClassification: 'structured-content',
    rules: [...rules],
    fallbackDefaults: { ...STRUCTURED_CONTENT_FALLBACK_DEFAULTS },
    validator,
    artifactBuilder,
    async createArtifactValidator({ projectRoot }) {
      const { DaSchemaValidator } = await import('./adapters/da-schema-validator.mjs');
      return new DaSchemaValidator({ projectRoot });
    },
    async createPublisher({ projectRoot = process.cwd(), adminBaseUrl, contentBaseUrl } = {}) {
      const [{ Helix5Serializer }, { DaSourcePublisher, TokenExpiredError }] = await Promise.all([
        import('./adapters/da-serializer.mjs'),
        import('./adapters/da-publisher.mjs'),
      ]);
      return {
        serializer: new Helix5Serializer({ projectRoot }),
        publisher: new DaSourcePublisher({ adminBaseUrl, contentBaseUrl }),
        TokenExpiredError,
      };
    },
  };
}

export function createDefaultProfileRegistry() {
  return new ProfileRegistry().register(createStructuredContentProfile());
}
