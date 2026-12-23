"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";

/** The chart library is larger than the rest of the page, so the figures show first and the chart follows. */
export const IncomeExpenseChart = dynamic(() => import("./income-expense-chart").then((m) => m.IncomeExpenseChart), {
  ssr: false,
  loading: () => <Skeleton className="h-80 w-full" />,
});
