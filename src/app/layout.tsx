import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "iGEM-iZJU · Research workspace",
  description: "iGEM 实验协同工作台",
  manifest: "/manifest.json",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN" suppressHydrationWarning><body>{children}</body></html>;
}
