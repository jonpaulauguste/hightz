import type { Metadata } from "next";

import { AuthPanel } from "@/components/auth-panel";
import { PAGES } from "@/content/copy";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = {
  title: PAGES.account.title,
  description: PAGES.account.description,
};

export default function AccountPage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.account} />

      <div className="mt-10">
        <AuthPanel />
      </div>
    </div>
  );
}
