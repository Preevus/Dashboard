"use client";
import type { ReactNode } from "react";
import { Banner, BannerContent, Card, StackLayout, Text } from "@salt-ds/core";
import type { Series } from "@/lib/series";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <StackLayout gap={2}>
        <Text styleAs="h3" as="h2">{title}</Text>
        {children}
      </StackLayout>
    </Card>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return <Banner status="error"><BannerContent>{message}</BannerContent></Banner>;
}

export function SeriesMeta({ s }: { s: Series }) {
  return (
    <Text color="secondary">
      {s.title}{s.units ? `, ${s.units}` : ""}{s.frequency ? `, ${s.frequency}` : ""}. Latest observation {s.latest} ({s.freshness.ageDays} days old). Retrieved {s.retrieved}. {s.citation}
    </Text>
  );
}
