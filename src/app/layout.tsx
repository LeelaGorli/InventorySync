import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import { InventoryProvider } from "@/context/InventoryContext";
import "./globals.css";

export const metadata: Metadata = {
  title: "InventorySync — Smart Inventory",
  description:
    "InventorySync: standardise, control and reuse inventory before purchasing. Interactive smart inventory management."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <InventoryProvider>
          <AppShell>{children}</AppShell>
        </InventoryProvider>
      </body>
    </html>
  );
}
