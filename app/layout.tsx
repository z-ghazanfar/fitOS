import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FitOS",
  description: "Private operating system for training, nutrition, recovery, and bodyweight trends.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body>{children}</body>
    </html>
  );
}
