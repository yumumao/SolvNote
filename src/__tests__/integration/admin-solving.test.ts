// @vitest-environment node
import {execFileSync} from "node:child_process";
import {mkdirSync, mkdtempSync} from "node:fs";
import path from "node:path";
import {PrismaClient} from "@prisma/client";
import {afterAll, beforeAll, expect, it, vi} from "vitest";

const fixture = vi.hoisted(() => ({db: null as unknown as PrismaClient, actor: "admin"}));
vi.mock("@/lib/prisma", () => ({get prisma() { return fixture.db; }}));
vi.mock("@/lib/auth", () => ({authOptions: {}}));
vi.mock("next-auth", () => ({getServerSession: async () => ({user: {
    id: fixture.actor, role: fixture.actor === "admin" ? "admin" : "user", sessionVersion: 0,
}})}));
import {GET as users} from "@/app/api/admin/users/route";
import {GET as dashboard} from "@/app/api/admin/dashboard/route";
import {GET as detail} from "@/app/api/admin/users/[id]/detail/route";
import {solvingStats} from "@/lib/solving-records/store";
import {adminSolvingStats} from "@/lib/solving-records/admin";

const request = new Request("http://localhost/api/admin/users");
const readDetail = (id: string) => detail(request, {params: Promise.resolve({id})});
const empty = {total: 0, completed: 0, aiCalls: 0, lastSubmittedAt: null};
const first = new Date("2026-02-01T00:00:00Z");
const second = new Date("2026-02-02T00:00:00Z");
const last = new Date("2026-02-03T16:05:00Z");
const alice = {total: 3, completed: 2, aiCalls: 4, lastSubmittedAt: second.toISOString()};
const bob = {total: 1, completed: 0, aiCalls: 0, lastSubmittedAt: last.toISOString()};

beforeAll(async () => {
    mkdirSync(".codex/tmp", {recursive: true});
    const dir = mkdtempSync(path.resolve(".codex/tmp/admin-solving-"));
    const url = "file:" + path.join(dir, "synthetic.db").replaceAll("\\", "/");
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
        env: {...process.env, DATABASE_URL: url}, stdio: "pipe", windowsHide: true,
    });
    const db = fixture.db = new PrismaClient({datasources: {db: {url}}});
    for (const id of ["alice", "bob", "admin"]) {
        await db.user.create({data: {id, email: id + "@example.invalid", password: "unused", role: id === "admin" ? "admin" : "user"}});
    }
    for (const [userId, state, createdAt] of [["alice", "answered", first], ["bob", "awaiting_user", last]] as const) {
        await db.aiConversation.create({data: {id: userId, userId, state, createdAt, roundsUsed: 3, payload: "private-fixture"}});
    }
    async function job(kind: string, id: string, state: string, createdAt: Date, count: number, conversationId?: string) {
        await db.aiJob.create({data: {userId: "alice", requestKey: id, kind, state, conversationId, createdAt,
            input: "private-fixture", expiresAt: first, attemptsLog: {create: Array.from({length: count}, () => ({modelId: "mock", state}))}}});
    }
    await job("dialogue", "start", "success", first, 2, "alice");
    await job("dialogue", "follow-up", "success", last, 1, "alice");
    await job("analyze", "direct", "success", first, 1);
    await job("reanswer", "retry", "failed", second, 0);
    await job("practice", "practice", "success", last, 1);
    await job("construction", "draw", "success", last, 1);
    await db.practiceRecord.create({data: {userId: "bob", isCorrect: false}});
    await db.errorItem.create({data: {userId: "bob", originalImageUrl: "fixture"}});
}, 30000);
afterAll(async () => { await fixture.db?.$disconnect(); });

it("matches personal totals without counting follow-ups as records or exposing inputs", async () => {
    const response = await users(request);
    expect(response.status).toBe(200);
    const rows = await response.json();
    expect(JSON.stringify(rows)).not.toContain("private-fixture");
    for (const [id, expected] of Object.entries({alice, bob, admin: empty})) {
        const row = rows.find((u: {id: string}) => u.id === id);
        const {total, completed, aiCalls} = await solvingStats(id);
        expect(row.solving).toEqual(expected);
        expect(row.solving).toMatchObject({total, completed, aiCalls});
        expect(row._count).toEqual({errorItems: Number(id === "bob"), practiceRecords: Number(id === "bob")});
    }
});

it("uses the same per-user counts in detail, dashboard and the site summary", async () => {
    const data = await (await dashboard()).json();
    expect(data.overview).toMatchObject({totalErrorItems: 1, totalPracticeRecords: 1,
        solving: {total: 4, completed: 2, aiCalls: 4, lastSubmittedAt: last.toISOString()}});
    for (const [id, solving] of Object.entries({alice, bob, admin: empty})) {
        const expected = {solving, errorCount: Number(id === "bob"), practiceCount: Number(id === "bob")};
        expect(data.userStats.find((u: {id: string}) => u.id === id)).toMatchObject(expected);
        expect(await (await readDetail(id)).json()).toMatchObject(expected);
    }
    expect((await readDetail("missing")).status).toBe(404);
});

it("batches large selections, deduplicates IDs and limits totals to the selection", async () => {
    expect((await adminSolvingStats([])).overall).toEqual(empty);
    expect((await adminSolvingStats(["bob"])).overall).toEqual(bob);
    const others = Array.from({length: 1000}, (_, n) => `unused-${n}`);
    const {byUser, overall} = await adminSolvingStats(["alice", ...others, "bob", "alice"]);
    expect(byUser.size).toBe(1002);
    expect(byUser.get("alice")).toEqual(alice);
    expect(byUser.get("bob")).toEqual(bob);
    expect(overall).toEqual({total: 4, completed: 2, aiCalls: 4, lastSubmittedAt: last.toISOString()});
});

it("keeps all three views admin-only", async () => {
    fixture.actor = "bob";
    try {
        expect((await users(request)).status).toBe(403);
        expect((await dashboard()).status).toBe(403);
        expect((await readDetail("alice")).status).toBe(403);
    } finally { fixture.actor = "admin"; }
});
