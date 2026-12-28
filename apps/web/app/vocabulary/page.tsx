import Link from "next/link";
import { PageHeader } from "../ui";
import { VocabularyPanel } from "./vocabulary-panel";

export default function VocabularyPage() {
  return (
    <>
      <PageHeader title="Vocabulary" detail="Words you want to keep."><Link href="/vocabulary/practice" className="primary-button">Practice words</Link></PageHeader>
      <VocabularyPanel />
    </>
  );
}
