"use client";

import { CalendarAgendaPanel } from "./calendar-agenda-panel";
import { DailyFocusPanel } from "./daily-focus-panel";
import { EmailProposalsPanel } from "./email-proposals-panel";
import { ItemsPanel } from "./items-panel";
import { OpportunityProposalsPanel } from "./opportunity-proposals-panel";

/** The Today screen as it was before the 2026 refresh, kept on the same data so nothing is lost in the move. */
export function HomeDashboard() {
  return (
    <ItemsPanel
      overview={<><DailyFocusPanel /><CalendarAgendaPanel /></>}
      footer={<div className="grid min-w-0 gap-3 xl:grid-cols-2"><OpportunityProposalsPanel /><EmailProposalsPanel /></div>}
    />
  );
}
