import { PUBLISH_LAYOUTS } from '../constants.mjs';
import { DaTokenProvider, TokenExpiredError } from './da-auth.mjs';
import { DaSourcePublisher } from './da-publisher.mjs';
import { Helix5Serializer, NativeJsonSerializer } from './da-serializer.mjs';
import { Helix5Transport } from './helix5-transport.mjs';
import { Helix6Transport, Hlx6Detector } from './helix6-transport.mjs';
import { NativeDaLayout, PrefixedDaLayout } from './storage-layout.mjs';

const VALID_PUBLISH_LAYOUTS = new Set(Object.values(PUBLISH_LAYOUTS));

async function resolveOptionalAuth(tokenProvider, { tokenEnv, tokenFile, required }) {
  try {
    return await tokenProvider.resolveBearerToken({ tokenEnv, tokenFile });
  } catch (error) {
    if (required || error instanceof TokenExpiredError) {
      throw error;
    }
    return undefined;
  }
}

async function detectHlx6Layout(siteOptions, { tokenProvider, hlx6Detector }) {
  const { org, repo, write = false, tokenEnv, tokenFile, hlxBaseUrl } = siteOptions;
  if (!org || !repo) {
    return false;
  }
  const auth = await resolveOptionalAuth(tokenProvider, { tokenEnv, tokenFile, required: write });
  if (auth === undefined && hlx6Detector === undefined) {
    return false;
  }
  const detector = hlx6Detector || new Hlx6Detector({ hlxBaseUrl });
  return detector.isHlx6({
    org,
    repo,
    token: auth?.token,
    tokenSourceLabel: auth?.via,
  });
}

export async function createStructuredPublisher(options = {}) {
  const {
    projectRoot = process.cwd(),
    adminBaseUrl,
    contentBaseUrl,
    aemApiBaseUrl,
    contentRoot,
    layout = PUBLISH_LAYOUTS.AUTO,
    storageLayout,
    hlx6Detector,
    tokenProvider = new DaTokenProvider(),
  } = options;

  if (!VALID_PUBLISH_LAYOUTS.has(layout)) {
    throw new Error(
      `Unknown publish layout "${layout}". Expected one of: ${[...VALID_PUBLISH_LAYOUTS].join(', ')}`,
    );
  }

  let isNative = false;
  if (storageLayout !== undefined) {
    isNative = storageLayout instanceof NativeDaLayout;
  } else if (layout === PUBLISH_LAYOUTS.NATIVE) {
    isNative = true;
  } else if (layout === PUBLISH_LAYOUTS.AUTO) {
    isNative = await detectHlx6Layout(options, { tokenProvider, hlx6Detector });
  }

  const resolvedLayout = storageLayout
    || (isNative ? new NativeDaLayout({ contentRoot }) : new PrefixedDaLayout({ contentRoot }));
  const serializer = isNative
    ? new NativeJsonSerializer({ storageLayout: resolvedLayout })
    : new Helix5Serializer({ projectRoot, storageLayout: resolvedLayout });
  const transport = isNative
    ? new Helix6Transport({ aemApiBaseUrl, storageLayout: resolvedLayout })
    : new Helix5Transport({ adminBaseUrl, contentBaseUrl, storageLayout: resolvedLayout });

  return {
    storageLayout: resolvedLayout,
    serializer,
    publisher: new DaSourcePublisher({
      storageLayout: resolvedLayout,
      transport,
      tokenProvider,
    }),
    TokenExpiredError,
  };
}
