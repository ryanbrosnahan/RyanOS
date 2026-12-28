import { Suspense } from "react";
import { PeoplePanel } from "./people-panel";

export default function PeoplePage() {
  return <Suspense><PeoplePanel /></Suspense>;
}
