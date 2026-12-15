import { getDeviceExpiryQueue, DEVICE_EXPIRY_QUEUE } from "./queues.js";
import { requireReenrolmentTx } from "../utils/devices/lifecycle.js";
import { createTimeBoxedLoop, isShuttingDown } from "./jobUtils.js";
import { parseDevicePolicy } from "../utils/devices/policy.js";
import { withTransaction } from "../utils/transaction.js";
import { SYSTEM_USER_ID } from "../definitions/index.js";
import { blockingConnection } from "../utils/redis.js";
import { TrackedWorker } from "./workerRegistry.js";
import { logger } from "../utils/logger.js";
import type { Job, Worker } from "bullmq";
import db from "../utils/db/index.js";

// Hourly: a device is sent back to enrolment within an hour of its idle
// period ending.
const JOB_INTERVAL_MS = 60 * 60 * 1000;
export const DEVICE_EXPIRY_BATCH_LIMIT = 200;
const DAY_MS = 24 * 60 * 60 * 1000;
// Expired enrolment requests are kept a day, for whoever is looking into one.
const REQUEST_RETENTION_MS = DAY_MS;

let worker: Worker | null = null;

const SYSTEM_ACTOR = { userId: SYSTEM_USER_ID, email: null };

/**
 * One batch: active devices unused past their service's `idleExpiryDays`
 * must re-enrol (`tereo.auth.device.expired`), and enrolment requests
 * expired a day ago are deleted.
 */
export async function processDeviceExpiryTick(now = new Date()): Promise<{
  processed: number;
  hasMore: boolean;
}> {
  let processed = 0;
  for (const service of await db.services.listWithDevicePolicy()) {
    const policy = parseDevicePolicy(service.devicePolicy);
    if (!policy) continue;
    const cutoff = new Date(now.getTime() - policy.idleExpiryDays * DAY_MS);
    processed += await withTransaction(async (tx) => {
      const ids = await db.devices.claimIdle(
        service.id,
        cutoff,
        DEVICE_EXPIRY_BATCH_LIMIT - processed,
        tx
      );
      for (const id of ids) {
        const device = await db.devices.getById(id, tx);
        await requireReenrolmentTx(tx, device, "idle", SYSTEM_ACTOR);
      }
      return ids.length;
    });
    if (processed >= DEVICE_EXPIRY_BATCH_LIMIT) break;
  }
  const deleted = await db.deviceAuthorizations.deleteExpiredBefore(
    new Date(now.getTime() - REQUEST_RETENTION_MS),
    DEVICE_EXPIRY_BATCH_LIMIT
  );
  return {
    processed: processed + deleted,
    hasMore:
      processed >= DEVICE_EXPIRY_BATCH_LIMIT ||
      deleted >= DEVICE_EXPIRY_BATCH_LIMIT,
  };
}

export async function startDeviceExpiry(): Promise<void> {
  const queue = getDeviceExpiryQueue();
  worker = new TrackedWorker(
    DEVICE_EXPIRY_QUEUE,
    async (job: Job) => {
      if (isShuttingDown()) return;
      const result = await createTimeBoxedLoop<null>({
        job,
        tick: async () => processDeviceExpiryTick(),
      });
      logger.info(
        {
          iterations: result.iterations,
          totalProcessed: result.totalProcessed,
          completed: result.completed,
        },
        "Device expiry completed"
      );
    },
    { connection: blockingConnection(), concurrency: 1 }
  );
  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, err }, "Device expiry failed");
  });
  await queue.upsertJobScheduler(
    "device-expiry-scheduler",
    { every: JOB_INTERVAL_MS },
    { name: "device-expiry" }
  );
}

export async function stopDeviceExpiry(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
  }
}
