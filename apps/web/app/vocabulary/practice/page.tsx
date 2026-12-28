import Link from "next/link";
import { PageHeader } from "../../ui";
import { Practice } from "./practice";

export default function PracticePage() {
  return (
    <>
      <PageHeader title="Practice" detail="Words come back just before you would forget them."><Link href="/vocabulary" className="secondary-button">All words</Link></PageHeader>
      <Practice />
    </>
  );
}
