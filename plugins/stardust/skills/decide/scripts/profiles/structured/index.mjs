import { ProfileRegistry } from '../../core/profile-registry.mjs';
import { PROFILE_NAME, PUBLISH_LAYOUTS } from './constants.mjs';
import {
  DEFAULT_STRUCTURED_CONTENT_RULES,
  STRUCTURED_CONTENT_FALLBACK_DEFAULTS,
} from './rules.mjs';
import { ProposalValidator } from './proposal-validator.mjs';
import { StructuredContentArtifactBuilder } from './document-builder.mjs';

export { PROFILE_NAME, PUBLISH_LAYOUTS };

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
    async createPublisher(options = {}) {
      const { createStructuredPublisher } = await import('./adapters/publish-factory.mjs');
      return createStructuredPublisher(options);
    },
  };
}

export function createDefaultProfileRegistry() {
  return new ProfileRegistry().register(createStructuredProfile());
}
