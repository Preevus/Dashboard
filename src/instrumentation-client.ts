import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { scrubEvent } from "@/lib/scrub";

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    tunnel: "/monitoring",
    tracesSampleRate: 0.1,
    dataCollection: { userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false, httpHeaders: { request: false, response: false }, genAI: { inputs: false, outputs: false }, databaseQueryData: false, queues: false, graphQL: { document: false, variables: false } },
    beforeSend: (e) => scrubEvent(e),
  });
}

if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN) {
  posthog.init(process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN, {
    api_host: "/ph",
    ui_host: "https://us.posthog.com",
    defaults: "2025-05-24",
    session_recording: { maskAllInputs: true },
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
