import { getOrgInviteExpiryQueue, ORG_INVITE_EXPIRY_QUEUE } from "./queues.js";
import { createTimeBoxedLoop, isShuttingDown } from "./jobUtils.js";
import { withTransaction } from "../utils/transaction.js";
import { SYSTEM_USER_ID } from "../definitions/index.js";
import { emitTx, logAuditTx } from "../utils/outbox.js";
import { blockingConnection } from "../utils/redis.js";
import { TrackedWorker } from "./workerRegistry.js";
import { logger } from "../utils/logger.js";
import type { Job, Worker } from "bullmq";
import db from "../utils/db/index.js";

// Hourly: an invite is only acceptable until its `expires_at`, whatever its
// status says, so the sweep is bookkeeping (status, event, audit entry).
const JOB_INTERVAL_MS = 60 * 60 * 1000;
export const ORG_INVITE_EXPIRY_BATCH_LIMIT = 500;

let worker: Worker | null = null;

/** Expires one batch of overdue pending invites, each with its event and audit entry. */
export async function processOrganizationInviteExpiryTick(
  now = new Date()
): Promise<{ processed: number; hasMore: boolean }> {
  const expired = await withTransaction(async (tx) => {
    const rows = await db.organizationInvites.expireOverdue(
      now,
      ORG_INVITE_EXPIRY_BATCH_LIMIT,
      tx
    );
    for (const invite of rows) {
      await emitTx(tx, {
        organizationId: invite.organizationId,
        eventType: "tereo.auth.organization.invite-expired",
        entityType: "organizationInvite",
        entityId: invite.id,
        data: {
          inviteId: invite.id,
          organizationId: invite.organizationId,
          email: invite.email,
          role: invite.role,
          invitedBy: invite.invitedBy,
          status: "expired",
        },
      });
      await logAuditTx(tx, {
        auth: { userId: SYSTEM_USER_ID, email: null },
        organizationId: invite.organizationId,
        action: "UPDATE",
        entityType: "organizationInvite",
        entityId: invite.id,
        entityName: invite.email,
        changes: { status: { old: "pending", new: "expired" } },
      });
    }
    return rows.length;
  });
  return {
    processed: expired,
    hasMore: expired >= ORG_INVITE_EXPIRY_BATCH_LIMIT,
  };
}

export async function startOrganizationInviteExpiry(): Promise<void> {
  const queue = getOrgInviteExpiryQueue();
  worker = new TrackedWorker(
    ORG_INVITE_EXPIRY_QUEUE,
    async (job: Job) => {
      if (isShuttingDown()) return;
      const result = await createTimeBoxedLoop<null>({
        job,
        tick: async () => processOrganizationInviteExpiryTick(),
      });
      logger.info(
        {
          iterations: result.iterations,
          totalProcessed: result.totalProcessed,
          completed: result.completed,
        },
        "Organization invite expiry completed"
      );
    },
    { connection: blockingConnection(), concurrency: 1 }
  );
  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, err }, "Organization invite expiry failed");
  });
  await queue.upsertJobScheduler(
    "organization-invite-expiry-scheduler",
    { every: JOB_INTERVAL_MS },
    { name: "organization-invite-expiry" }
  );
}

export async function stopOrganizationInviteExpiry(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
  }
}
