/**
 * NFL Data, the vendorable package: the model (pure, deterministic), the input contract, and the views as a
 * component. Imports nothing outside this folder: no pipeline, no node, no network, no clock, no Math.random
 * (test/package.test.ts holds it). Copy the folder; give it data through the contract (contract.ts) from any source.
 *
 *   const out = buildModel(inputs, { sources, dataAsOf });          // inputs: ModelInputs, checked by validateInputs
 *   const teardown = mountNflData(root, out, { source: labels });   // styles: styles.css, scoped under .nfl-data
 */
export const PACKAGE_VERSION = '2.1.0';

export { buildModel, type BuildOptions } from './model/index.ts';
export { mountNflData, type NflDataHost } from './views/index.ts';
export { validateInputs, assertInputs, FIELDS, REQUIRED_TABLES, type SourceLabels } from './contract.ts';
export type * from './contract.ts';
export type { ModelOutput } from './model/types.ts';
export * as config from './model/config.ts';
