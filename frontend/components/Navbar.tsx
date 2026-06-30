"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Key, FileText, Zap } from "lucide-react";
import clsx from "clsx";

const navItems = [
  { href: "/", label: "Dashboard", icon: Activity },
  { href: "/keys", label: "API Keys", icon: Key },
  { href: "/logs", label: "Request Logs", icon: FileText },
];

export default function Navbar() {
  const pathname = usePathname();

  return (
    <nav className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Brand */}
          <Link href="/" className="flex items-center gap-3 group">
            <div className="w-8 h-8 rounded-lg bg-primary/20 border border-primary/40 flex items-center justify-center group-hover:bg-primary/30 transition-colors">
              <Zap className="w-4 h-4 text-primary" />
            </div>
            <div>
              <span className="text-sm font-bold text-text-primary tracking-tight">
                RateLimiter
              </span>
              <span className="ml-1 text-xs text-primary font-medium">aas</span>
            </div>
          </Link>

          {/* Navigation links */}
          <div className="flex items-center gap-1">
            {navItems.map(({ href, label, icon: Icon }) => {
              const active =
                href === "/" ? pathname === "/" : pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  className={clsx(
                    "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200",
                    active
                      ? "bg-primary/15 text-primary border border-primary/30"
                      : "text-text-secondary hover:text-text-primary hover:bg-surface-2"
                  )}
                >
                  <Icon className="w-4 h-4" />
                  <span className="hidden sm:block">{label}</span>
                </Link>
              );
            })}
          </div>

          {/* Live indicator */}
          <div className="flex items-center gap-2 text-xs text-text-muted">
            <span className="pulse-dot bg-success" />
            <span className="hidden sm:block">Live</span>
          </div>
        </div>
      </div>
    </nav>
  );
}
