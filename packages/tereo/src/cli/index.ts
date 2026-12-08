import "../preload.js";
import { closeRedisEmitter } from "../websocket/emitters/redisEmitter.js";
import { runGenerateSecretCli } from "./generateSecret/index.js";
import { runAdoptBaselineCli } from "./adoptBaseline/index.js";
import { runOutboxReplayCli } from "./outboxReplay/index.js";
import { runRegisterCoreCli } from "./registerCore/index.js";
import { disconnectDatabase } from "../utils/db/index.js";
import { runRewrapCli } from "./rewrapMasterKey/index.js";
import { COMMANDS, helpLine } from "./commands.js";
import {
  runProvisionCli,
  runProvisioningSchemaCli,
} from "./provision/index.js";

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === "--help" || command === "-h") {
    console.error("Usage: npm run cli -- <command> [options]");
    console.error("");
    console.error("Commands:");
    for (const c of COMMANDS) console.error(helpLine(c));
    process.exit(command ? 0 : 1);
  }

  if (command === "rewrap-master-key") {
    await runRewrapCli(args.slice(1));
  } else if (command === "outbox-replay") {
    await runOutboxReplayCli(args.slice(1));
  } else if (command === "generate-secret") {
    runGenerateSecretCli();
  } else if (command === "provision") {
    await runProvisionCli(args.slice(1));
  } else if (command === "provisioning-schema") {
    runProvisioningSchemaCli();
  } else if (command === "adopt-baseline") {
    await runAdoptBaselineCli(args.slice(1));
  } else if (command === "register-core") {
    await runRegisterCoreCli(args.slice(1));
  } else {
    console.error(`Unknown command: ${command}`);
    process.exit(1);
  }
}

main()
  .catch((e) => {
    console.error("CLI failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await closeRedisEmitter();
    await disconnectDatabase();
  });
