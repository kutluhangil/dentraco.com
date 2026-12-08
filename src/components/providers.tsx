"use client";

import { useEffect, type ReactNode } from "react";
import { useStore } from "@/lib/repo";
import { Toaster } from "./ui/toast";

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    void (async () => {
      await useStore.persist.rehydrate();
      await useStore.getState().syncFromServer();
    })();
  }, []);

  return (
    <>
      {children}
      <Toaster />
    </>
  );
}
