// Dev-only photo runs on the Mac (B9): filling the model cache (tools/models), the refit
// (tools/refit), the live vs photo agreement (tools/live, E3) and the stability test
// (tools/stability/mac, B10), over local photos. `npm test` and CI leave them out; run them through
// the npm scripts (`models:fill`, `refit`, `live:agree`, `stability`).
const { jest: app } = require('./package.json');

module.exports = {
  ...app,
  roots: ['<rootDir>/tools'],
  testMatch: ['<rootDir>/tools/{models,refit,live,stability/mac}/**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/'], // the app's list leaves these folders out
  testTimeout: 60 * 60 * 1000, // a full run over ~300 photos
};
