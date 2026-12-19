"use client";

import {useEffect, useState} from "react";
import {useSession} from "next-auth/react";
import {useRouter} from "next/navigation";
import {apiClient} from "@/lib/api-client";

/** Do not show another account's numbers while a new detail request is in flight. */
export function useAdminStats<T>(url: string) {
    const {data: session, status} = useSession();
    const router = useRouter();
    const adminId = session?.user?.role === "admin" ? session.user.id : null;
    const [revision, setRevision] = useState(0);
    const [response, setResponse] = useState<{adminId: string; url: string; data: T | null} | null>(null);

    useEffect(() => {
        if (status === "loading") return;
        if (!adminId) {
            router.push("/");
            return;
        }
        const controller = new AbortController();
        const {signal} = controller;
        void apiClient.get<T>(url, {signal}).then(data => {
            if (!signal.aborted) setResponse({adminId, url, data});
        }).catch(() => {
            if (!signal.aborted) setResponse({adminId, url, data: null});
        });
        return () => controller.abort();
    }, [adminId, status, router, url, revision]);

    const current = response?.adminId === adminId && response?.url === url;
    return {
        loading: status === "loading" || !current,
        data: current ? response.data : null,
        retry: () => { setResponse(null); setRevision(value => value + 1); },
    };
}
