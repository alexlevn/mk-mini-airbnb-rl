import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Mini-airbnb",
  description: "Local short-term stay marketplace workspace",
};

interface RootLayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="en">
      <body className="min-h-dvh overflow-x-clip bg-surface font-sans text-ink antialiased">
        {children}
      </body>
    </html>
  );
}
