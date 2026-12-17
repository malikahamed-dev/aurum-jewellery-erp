"use client";

import { Toaster as SonnerToaster } from "sonner";

export function Toaster() {
  return (
    <SonnerToaster
      position="top-right"
      offset={20}
      gap={10}
      duration={4200}
      toastOptions={{
        style: {
          background: "#fbf8f2",
          border: "1px solid #cfc1aa",
          color: "#221916",
          borderRadius: "0.85rem",
          boxShadow: "0 2px 6px rgba(34,25,22,.06), 0 24px 48px -20px rgba(34,25,22,.35)",
          fontFamily: "var(--font-sans)",
          fontSize: "0.84rem",
        },
        classNames: {
          success: "!border-[#c3d9cb] !text-[#2f6249]",
          error: "!border-[#e7c2c4] !text-[#9f2832]",
        },
      }}
    />
  );
}
