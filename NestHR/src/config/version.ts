// Single source of truth: package.json "version". android/app/build.gradle reads
// the same field; set iOS MARKETING_VERSION to match when you bump it. Bump
// package.json on every release so the "Update available" check stays correct.
// eslint-disable-next-line @typescript-eslint/no-var-requires
export const APP_VERSION: string = require('../../package.json').version;
