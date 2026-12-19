import {act} from "react";
import {createRoot, type Root} from "react-dom/client";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import AdminPage from "@/app/admin/page";
import AdminUserDetailPage from "@/app/admin/user/[id]/page";
import {translations} from "@/lib/translations";

const mock = vi.hoisted(() => ({
    get: vi.fn(), router: {push: vi.fn()}, session: {user: {id: "admin", role: "admin"}}, language: "zh" as "en" | "zh",
}));
vi.mock("@/lib/api-client", () => ({apiClient: {get: mock.get}}));
vi.mock("next-auth/react", () => ({useSession: () => ({data: mock.session, status: "authenticated"})}));
vi.mock("next/navigation", () => ({useRouter: () => mock.router, useParams: () => ({id: "sample"})}));
vi.mock("@/contexts/LanguageContext", () => ({useLanguage: () => ({language: mock.language, t: translations[mock.language]})}));

let host: HTMLDivElement, root: Root;
const solving = {total: 8, completed: 5, aiCalls: 14, lastSubmittedAt: "2026-02-03T16:05:00Z"};
const user = {id: "sample", email: "sample@example.invalid", name: "Sample", role: "user", isActive: true,
    createdAt: "2026-01-01T00:00:00Z", notebookCount: 1, errorCount: 2, practiceCount: 3, solving};
const charts = {subjectDistribution: [], masteryDistribution: {new: 0, reviewing: 0, mastered: 0}};
beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    root = createRoot(host);
    mock.language = "zh";
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });

it("renders site totals and individual activity on the desktop and expandable mobile dashboard", async () => {
    mock.get.mockResolvedValueOnce({...charts, dailyTrend: [], userStats: [user], overview: {
        totalUsers: 2, totalErrorItems: 3, totalPracticeRecords: 4, totalSubjects: 5, solving: {...solving, total: 12},
    }});
    await act(async () => root.render(<AdminPage/>));
    expect(host.textContent).toContain("解题记录12");
    const cells = Array.from(host.querySelectorAll("tbody td"), cell => cell.textContent);
    expect(cells).toEqual(expect.arrayContaining(["8", "5", "14", "2026-02-04 00:05", "2", "3"]));
    const mobileName = [...host.querySelectorAll("span")].find(el => !el.closest("table") && el.textContent === "Sample");
    expect(mobileName).toBeDefined();
    await act(async () => mobileName!.click());
    expect(host.textContent).toContain("解题记录8");
});

it("shows a load error rather than false zeros, then reloads detail on retry", async () => {
    mock.get.mockRejectedValueOnce(new Error("fixture"));
    await act(async () => root.render(<AdminUserDetailPage/>));
    expect(host.textContent).not.toContain("解题记录0");
    const retry = host.querySelector("button");
    expect(retry?.textContent).toBe("重试");
    mock.get.mockResolvedValueOnce({...charts, user, solving, notebooks: [], recentErrorItems: [], recent7DaysCount: 0});
    await act(async () => retry!.click());
    expect(host.textContent).toContain("解题记录8");
});

it("shows the same metrics in English in user detail", async () => {
    mock.language = "en";
    mock.get.mockResolvedValueOnce({...charts, user, solving, notebooks: [], recentErrorItems: [], recent7DaysCount: 0});
    await act(async () => root.render(<AdminUserDetailPage/>));
    expect(host.textContent).toContain("Solving records8");
    expect(host.textContent).toContain("Completed5");
    expect(host.textContent).toContain("AI attempts14");
    expect(host.textContent).toContain("2026-02-04 00:05");
});
