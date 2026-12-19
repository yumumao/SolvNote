import {Prisma} from "@prisma/client";
import {prisma} from "@/lib/prisma";
import type {AdminSolvingStats} from "@/types/api";
import {SOLVING_JOB_KINDS} from "./retention";
import {recordStatus} from "./types";

function emptyStats(): AdminSolvingStats {
    return {total: 0, completed: 0, aiCalls: 0, lastSubmittedAt: null};
}

// Leave room for the job kinds under SQLite's parameter limit.
const BATCH_SIZE = 500;

/** Aggregate only the accounts already selected by an admin route. Never read encrypted content. */
export async function adminSolvingStats(userIds: string[]) {
    const byUser = new Map(userIds.map(id => [id, emptyStats()]));
    const ids = [...byUser.keys()];
    for (let start = 0; start < ids.length; start += BATCH_SIZE) {
        const batch = ids.slice(start, start + BATCH_SIZE);
        const userId = {in: batch};
        // As in personal solvingStats, count a conversation once, even across follow-ups.
        // Attempts are a separate aggregate: joining them onto records would multiply totals.
        const conversationsQuery = prisma.aiConversation.groupBy({
            by: ["userId", "state"], where: {userId}, _count: {_all: true}, _max: {createdAt: true},
        });
        const jobsQuery = prisma.aiJob.groupBy({
            by: ["userId", "state"], where: {userId, conversationId: null, kind: {in: SOLVING_JOB_KINDS}},
            _count: {_all: true}, _max: {createdAt: true},
        });
        // Prisma cannot group attempts by a field on the related job.
        const attemptsQuery = prisma.$queryRaw<{userId: string; calls: bigint}[]>`
            SELECT j."userId", COUNT(*) AS calls
            FROM "AiAttempt" a JOIN "AiJob" j ON j."id" = a."jobId"
            WHERE j."userId" IN (${Prisma.join(batch)})
              AND (j."conversationId" IS NOT NULL OR j."kind" IN (${Prisma.join(SOLVING_JOB_KINDS)}))
            GROUP BY j."userId"`;
        const [conversations, jobs, attempts] = await prisma.$transaction([conversationsQuery, jobsQuery, attemptsQuery]);
        for (const row of [...conversations, ...jobs]) {
            const stats = byUser.get(row.userId)!;
            stats.total += row._count._all;
            if (recordStatus(row.state) === "completed") stats.completed += row._count._all;
            const submitted = row._max.createdAt?.toISOString();
            if (submitted && (!stats.lastSubmittedAt || submitted > stats.lastSubmittedAt)) stats.lastSubmittedAt = submitted;
        }
        for (const row of attempts) byUser.get(row.userId)!.aiCalls = Number(row.calls);
    }
    const overall = emptyStats();
    for (const stats of byUser.values()) {
        overall.total += stats.total;
        overall.completed += stats.completed;
        overall.aiCalls += stats.aiCalls;
        if (stats.lastSubmittedAt && (!overall.lastSubmittedAt || stats.lastSubmittedAt > overall.lastSubmittedAt)) {
            overall.lastSubmittedAt = stats.lastSubmittedAt;
        }
    }
    return {byUser, overall};
}
