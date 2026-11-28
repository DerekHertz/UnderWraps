import type { Metadata } from "next";
import { APP_NAME } from "@/config/app";
import { MyListScreen } from "./MyListScreen";

export const metadata: Metadata = { title: `My list · ${APP_NAME}` };

export default function MyListPage() {
  return <MyListScreen />;
}
