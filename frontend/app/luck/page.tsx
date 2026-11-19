import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader } from "@/components/page-header";

import { LuckBoard } from "@/components/luck";
import { getLuck } from "@/lib/data";

export const metadata: Metadata = {
  title: PAGES.luck.title,
  description: PAGES.luck.description,
};

export default function LuckPage() {
  const luck = getLuck();

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.luck} />

      <LuckBoard luck={luck} />
    </div>
  );
}
