import type { Metadata } from "next";
import { MyListScreen } from "./MyListScreen";

export const metadata: Metadata = { title: "My list" };

export default function MyListPage() {
  return <MyListScreen />;
}
