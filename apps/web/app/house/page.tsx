import { Suspense } from "react";
import { HousePanel } from "./house-panel";

export default function HousePage() {
  return <Suspense><HousePanel /></Suspense>;
}
