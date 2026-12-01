import * as React from "react";

/**
 * Minimal layout shell for authentication and onboarding routes.
 */
export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <div className="bg-canvas text-text-primary min-h-screen">{children}</div>;
}
