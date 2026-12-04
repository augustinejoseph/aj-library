import type { Metadata, Viewport } from "next";
import "./globals.css";
import { InstallApp } from "@/components/install-app";
export const metadata: Metadata = {
  title: "AJ Library",
  description: "Your books. The ideas that stay with you.",
  manifest: "/manifest.webmanifest",
  applicationName: "AJ Library",
  appleWebApp: {
    capable: true,
    title: "AJ Library",
    statusBarStyle: "default",
  },
  icons: { icon: "/icon.svg", apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = { themeColor: "#244c3f" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <InstallApp />
      </body>
    </html>
  );
}
