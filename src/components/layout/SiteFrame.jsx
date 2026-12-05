"use client";

import { usePathname } from "next/navigation";
import Header from "./Header";
import SiteFooter from "./SiteFooter";
import OceanBackground from "./OceanBackground";
import styles from "./OceanBackground.module.css";
import RulesChat from "@/components/rules/RulesChat";

export default function SiteFrame({ children }) {
  const pathname = usePathname();
  if (pathname === "/admin/manufacturing" || pathname === "/app/account") return children;
  return <>
    <OceanBackground />
    <div className="mx-auto max-w-6xl px-6 py-6 md:px-10">
      <Header />
      <div className={styles.pageContent}>{children}</div>
      <SiteFooter />
    </div>
    <RulesChat />
  </>;
}
