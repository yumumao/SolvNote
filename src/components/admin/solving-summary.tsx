import {useLanguage} from "@/contexts/LanguageContext";
import type {AdminSolvingStats} from "@/types/api";

export const solvingLabels = {
    zh: {
        total: "解题记录", completed: "已完成", aiCalls: "AI调用", last: "最近解题", none: "暂无记录",
        note: "同题追问不重复计题，单独重新解答另计。已完成不代表答对。AI调用包含解题中的追问和重试，不含举一反三练习。最近解题按提交时间显示（北京时间）。",
    },
    en: {
        total: "Solving records", completed: "Completed", aiCalls: "AI attempts", last: "Last submission", none: "No records",
        note: "Follow-ups count within one record. A separate re-answer counts again. Completed does not mean correct. AI attempts include follow-ups and retries, not practice. Submission times are UTC+8.",
    },
};

export function SolvingNote() {
    const {language} = useLanguage();
    return <p className="text-sm text-muted-foreground">{solvingLabels[language].note}</p>;
}

export function LastSubmission({at}: {at: string | null}) {
    const {language} = useLanguage();
    if (!at) return <span className="text-muted-foreground">{solvingLabels[language].none}</span>;
    // Same fixed UTC+8 calendar as the personal solving chart, regardless of browser timezone.
    const local = new Date(Date.parse(at) + 8 * 3600000).toISOString();
    return <time dateTime={at} title="UTC+8">{local.slice(0, 10)} {local.slice(11, 16)}</time>;
}

export function SolvingSummary({stats}: {stats: AdminSolvingStats}) {
    const {language} = useLanguage();
    const labels = solvingLabels[language];
    return <dl className="grid grid-cols-3 items-center gap-3 rounded-lg bg-muted/50 p-3 text-center tabular-nums md:grid-cols-[1fr_1fr_1fr_1.7fr]">
        {(["total", "completed", "aiCalls"] as const).map(key => <div key={key}>
            <dt className="text-xs text-muted-foreground">{labels[key]}</dt>
            <dd className="text-lg font-semibold">{stats[key]}</dd>
        </div>)}
        <div className="col-span-3 md:col-span-1">
            <dt className="text-xs text-muted-foreground">{labels.last}</dt>
            <dd className="text-sm font-medium"><LastSubmission at={stats.lastSubmittedAt}/></dd>
        </div>
    </dl>;
}
