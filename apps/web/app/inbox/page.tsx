import { PageHeader } from "../ui";
import { InboxPanel } from "./inbox-panel";

export default function InboxPage() {
  return <><PageHeader title="Inbox" detail="Suggestions from email, opportunities and links you saved. Nothing becomes a task until you say so." /><InboxPanel /></>;
}
