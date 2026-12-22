"use client";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { FlexItem, NavigationItem, Text } from "@salt-ds/core";
import { AuthBar } from "./AuthBar";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/chart-studio", label: "Chart studio" },
  { href: "/macro", label: "Macro" },
  { href: "/market-structure", label: "Market structure" },
  { href: "/fundamentals", label: "Fundamentals" },
  { href: "/bonds", label: "Bonds" },
  { href: "/curve", label: "Yield curve" },
  { href: "/portfolio", label: "Portfolio lab" },
  { href: "/compare", label: "Compare" },
  { href: "/valuation", label: "Valuation" },
  { href: "/consumer", label: "Consumer health" },
  { href: "/identifiers", label: "Identifiers" },
  { href: "/optimiser", label: "Optimiser" },
  { href: "/audit", label: "Audit" },
  { href: "/health", label: "Source health" },
  { href: "/vault", label: "Vault" },
];

export function Shell({ children, auth }: { children: ReactNode; auth: boolean }) {
  const path = usePathname();
  const router = useRouter();
  return (
    <>
      <nav className="topnav" aria-label="Primary">
        <Text styleAs="h3" as="span">FinResearch</Text>
        {NAV.map((n) => (
          <NavigationItem
            key={n.href}
            href={n.href}
            active={n.href === "/" ? path === "/" : path.startsWith(n.href)}
            onClick={(e) => { e.preventDefault(); router.push(n.href); }}
          >
            {n.label}
          </NavigationItem>
        ))}
        <FlexItem grow={1} />
        {auth && <AuthBar />}
      </nav>
      <main className="page">{children}</main>
    </>
  );
}
