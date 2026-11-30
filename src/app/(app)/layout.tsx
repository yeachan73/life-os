import { AppShell } from "@/components/app-shell";
import { StorageGate } from "@/components/auth/storage-gate";
import { LifeStoreProvider } from "@/lib/store";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <LifeStoreProvider>
      <StorageGate>
        <AppShell>{children}</AppShell>
      </StorageGate>
    </LifeStoreProvider>
  );
}
