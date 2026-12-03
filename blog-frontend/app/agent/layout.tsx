
import { AgentHeader } from "@/app/components/agent/AgentHeader";
import { AgentSidebar, AgentMobileNav } from "@/app/components/agent/AgentSidebar";
import { requireAdmin } from "@/auth/guards";

export default async function AgentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAdmin();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-white">
      <div className="flex min-h-screen">
        <AgentSidebar />

        <div className="flex min-w-0 flex-1 flex-col">
          <AgentMobileNav />
          <AgentHeader />

          <main className="flex-1 p-4 lg:p-8">{children}</main>
        </div>
      </div>
    </div>
  );
}
