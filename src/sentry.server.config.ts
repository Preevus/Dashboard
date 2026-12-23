import * as Sentry from "@sentry/nextjs";
import { redactDeep, scrubEvent } from "@/lib/scrub";

// v11 collects broadly by default, so every category is switched off. Request headers can carry BYOK keys.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: !!process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0.1,
  dataCollection: { userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false, httpHeaders: { request: false, response: false }, genAI: { inputs: false, outputs: false }, databaseQueryData: false, queues: false, graphQL: { document: false, variables: false } },
  beforeSend: (e) => scrubEvent(e),
  beforeSendTransaction: (e) => redactDeep(e),
  beforeBreadcrumb: (b) => redactDeep(b),
});
