// Writes the next major's contract files, `contracts/v<N>/`
// (`npm run contracts:generate -w tereo`). Nobody edits them by hand; CI fails
// when they differ from what this writes.
import {
  contractsDir,
  resolveNextMajor,
  writeContracts,
} from "./contracts-lib.js";

const { next } = resolveNextMajor();
await writeContracts(contractsDir(next));
console.log(`wrote contracts/v${next}/`);
