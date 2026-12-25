"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { EmptyState, Panel } from "@/components/app/primitives";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <Panel>
      <EmptyState icon={TriangleAlert} title="This page could not load" action={<Button onClick={reset}>Try again</Button>}>
        Your data is safe. If it keeps happening, check your connection.{error.digest && ` Reference: ${error.digest}`}
      </EmptyState>
    </Panel>
  );
}
