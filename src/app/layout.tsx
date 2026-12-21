import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ClerkProvider } from "@clerk/nextjs";
import "@fontsource/open-sans/300.css";
import "@fontsource/open-sans/400.css";
import "@fontsource/open-sans/500.css";
import "@fontsource/open-sans/600.css";
import "@fontsource/open-sans/700.css";
import "@fontsource/pt-mono";
import "@salt-ds/theme/css/baseline.css";
import "@salt-ds/theme/css/global.css";
import "@salt-ds/theme/css/theme-next.css";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = { title: "FinResearch Dashboard", description: "Multi-source financial research dashboard" };

const clerkOn = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && !!process.env.CLERK_SECRET_KEY;

export default function RootLayout({ children }: { children: ReactNode }) {
  const body = (
    <Providers>
      <Shell auth={clerkOn}>{children}</Shell>
    </Providers>
  );
  return (
    <html lang="en-AU">
      <body>{clerkOn ? <ClerkProvider>{body}</ClerkProvider> : body}</body>
    </html>
  );
}
