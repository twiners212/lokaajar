import * as React from "react";

/**
 * Shared layout shell for public marketing pages.
 */
export default function PublicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <div className="bg-canvas text-text-primary flex min-h-screen flex-col">{children}</div>;
}
