import { ProfileRegistry } from '../../core/profile-registry.mjs';
import { PROFILE_NAME, PUBLISH_LAYOUTS } from './constants.mjs';
import {
  DEFAULT_STRUCTURED_CONTENT_RULES,
  STRUCTURED_CONTENT_FALLBACK_DEFAULTS,
} from './rules.mjs';
import { ProposalValidator } from './proposal-validator.mjs';
import { StructuredContentArtifactBuilder } from './document-builder.mjs';

export { PROFILE_NAME, PUBLISH_LAYOUTS };

const VALID_PUBLISH_LAYOUTS = new Set(Object.values(PUBLISH_LAYOUTS));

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
      aemApiBaseUrl,
      hlxBaseUrl,
      contentRoot,
      layout = PUBLISH_LAYOUTS.AUTO,
      org,
      repo,
      write = false,
      tokenEnv,
      tokenFile,
      storageLayout,
      hlx6Detector,
      tokenProvider,
    } = {}) {
      if (!VALID_PUBLISH_LAYOUTS.has(layout)) {
        throw new Error(
          `Unknown publish layout "${layout}". Expected one of: ${[...VALID_PUBLISH_LAYOUTS].join(', ')}`,
        );
      }
      const [
        { NativeDaLayout, PrefixedDaLayout },
        { Helix5Serializer, NativeJsonSerializer },
        { DaSourcePublisher, Hlx6Detector },
        { DaTokenProvider, TokenExpiredError },
      ] = await Promise.all([
        import('./adapters/storage-layout.mjs'),
        import('./adapters/da-serializer.mjs'),
        import('./adapters/da-publisher.mjs'),
        import('./adapters/da-auth.mjs'),
      ]);

      let isNative = false;
      if (storageLayout !== undefined) {
        isNative = storageLayout instanceof NativeDaLayout;
      } else if (layout === PUBLISH_LAYOUTS.NATIVE) {
        isNative = true;
      } else if (layout === PUBLISH_LAYOUTS.AUTO && org && repo) {
        const provider = tokenProvider || new DaTokenProvider();
        let resolvedAuth;
        try {
          resolvedAuth = await provider.resolveBearerToken({ tokenEnv, tokenFile });
        } catch (error) {
          if (write || error instanceof TokenExpiredError) {
            throw error;
          }
        }
        if (resolvedAuth !== undefined || hlx6Detector !== undefined) {
          const detector = hlx6Detector || new Hlx6Detector({ hlxBaseUrl });
          isNative = await detector.isHlx6({
            org,
            repo,
            token: resolvedAuth?.token,
            tokenSourceLabel: resolvedAuth?.via,
          });
        }
      }

      const resolvedLayout = storageLayout
        || (isNative ? new NativeDaLayout() : new PrefixedDaLayout({ contentRoot }));
      const serializer = isNative
        ? new NativeJsonSerializer({ storageLayout: resolvedLayout })
        : new Helix5Serializer({ projectRoot, storageLayout: resolvedLayout });
      return {
        storageLayout: resolvedLayout,
        serializer,
        publisher: new DaSourcePublisher({
          adminBaseUrl,
          contentBaseUrl,
          aemApiBaseUrl,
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
