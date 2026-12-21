import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { clerkMiddleware } from "@clerk/nextjs/server";

const clerkEnabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && !!process.env.CLERK_SECRET_KEY;
const clerk = clerkEnabled ? clerkMiddleware() : null;

// Clerk runs only when both keys are configured, so the app still serves without them.
export default function proxy(req: NextRequest, event: NextFetchEvent) {
  if (clerk) return clerk(req, event);
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next|monitoring|ph|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
