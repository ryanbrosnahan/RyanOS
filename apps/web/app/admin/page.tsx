import {
  Bell,
  CheckCircle2,
  Database,
  ShieldCheck
} from "lucide-react";
import { AttentionDebugPanel } from "../admin-diagnostics";
import { PageHeader } from "../ui";
import { AdminOperationsPanel } from "./integrations-panel";

const systemStatus = [
  { label: "Task ledger", value: "Events + audit", icon: CheckCircle2 },
  { label: "Secrets", value: "Encrypted DB fields", icon: ShieldCheck }
];

export default function AdminPage() {
  return (
    <>
      <PageHeader title="Connections and system status" />
      <div className="space-y-6">
          <AdminOperationsPanel />

          <div className="grid gap-6 lg:grid-cols-[0.8fr_1.2fr]">
            <div className="space-y-6">
              <div className="rounded-md border border-stone-300 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2">
                  <Database className="h-5 w-5 text-sky-700" aria-hidden="true" />
                  <h2 className="text-lg font-semibold text-stone-950">Core state</h2>
                </div>
                <dl className="mt-4 grid gap-3 text-sm">
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-stone-600">Canonical store</dt>
                    <dd className="font-medium text-stone-950">PostgreSQL</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-stone-600">Tool boundary</dt>
                    <dd className="font-medium text-stone-950">Typed JSON</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-stone-600">Dashboard refresh</dt>
                    <dd className="font-medium text-stone-950">Polling</dd>
                  </div>
                </dl>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                {systemStatus.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.label}
                      className="rounded-md border border-stone-300 bg-white px-4 py-3 shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-medium text-stone-600">{item.label}</p>
                        <Icon className="h-4 w-4 text-sky-700" aria-hidden="true" />
                      </div>
                      <p className="mt-2 text-base font-semibold text-stone-950">{item.value}</p>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-md border border-stone-300 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2">
                  <Bell className="h-5 w-5 text-sky-700" aria-hidden="true" />
                  <h2 className="text-lg font-semibold text-stone-950">Notification stance</h2>
                </div>
                <p className="mt-3 text-sm leading-6 text-stone-700">
                  Policies live in the database and are changed through typed tools, so chat can
                  adjust quiet hours, nag intensity, and escalation without a custom parser.
                </p>
              </div>
            </div>

            <div>
              <AttentionDebugPanel />
            </div>
          </div>
      </div>
    </>
  );
}
