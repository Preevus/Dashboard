"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { AuthBar } from "./AuthBar";
import { useVault } from "./Providers";

const NAV: { title: string; links: [string, string][] }[] = [
  { title: "Markets", links: [["/", "Home"], ["/macro", "Macro"], ["/sentiment", "Market sentiment"], ["/economy", "US economy"], ["/curve", "Yield curve"], ["/currencies", "Currency value"], ["/chart-studio", "Chart studio"], ["/market-structure", "Short selling"]] },
  { title: "Analysis", links: [["/consumer", "Consumer health"], ["/portfolio", "Portfolio lab"], ["/optimiser", "Optimiser"], ["/compare", "Compare"], ["/bonds", "Bonds"]] },
  { title: "Companies", links: [["/fundamentals", "Fundamentals"], ["/valuation", "Valuation"], ["/identifiers", "Identifiers"]] },
  { title: "Settings", links: [["/vault", "Vault"], ["/health", "Source health"], ["/audit", "Audit"]] },
];

export function Shell({ children, auth }: { children: ReactNode; auth: boolean }) {
  const path = usePathname();
  const { unlocked } = useVault();
  const [open, setOpen] = useState(false);
  const here = NAV.flatMap((g) => g.links).find(([href]) => (href === "/" ? path === "/" : path.startsWith(href)))?.[1];
  return (
    <div className="app">
      {/* Names the browser tab after the page, so several open tabs can be told apart. */}
      <title>{here ? `${here} | FinResearch` : "FinResearch"}</title>
      <a className="skip" href="#content">Skip to content</a>
      <header className="side">
        <div className="brand">
          <Link href="/" onClick={() => setOpen(false)}>Fin<span>Research</span></Link>
          <button type="button" className="menu-toggle" aria-expanded={open} aria-controls="primary-nav" onClick={() => setOpen((o) => !o)}>{open ? "Close" : "Menu"}</button>
        </div>
        <div className={`nav-body${open ? " open" : ""}`} id="primary-nav">
          <nav aria-label="Primary">
            {NAV.map((g) => (
              <div className="nav-group" key={g.title}>
                <span className="nav-title">{g.title}</span>
                {g.links.map(([href, label]) => (
                  <Link key={href} href={href} className="nav-link" aria-current={(href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined} onClick={() => setOpen(false)}>
                    {label}
                    {href === "/vault" && <span className={`lock${unlocked ? " open" : ""}`}>{unlocked ? "Unlocked" : "Locked"}</span>}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          {auth && <div className="side-foot"><AuthBar /></div>}
        </div>
      </header>
      <main className="page" id="content" tabIndex={-1}>{children}</main>
    </div>
  );
}
