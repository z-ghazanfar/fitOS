"use client";

import dynamic from "next/dynamic";
import { Component, type ReactNode } from "react";

const LandingExperience = dynamic(
  () => import("@/app/components/landing-experience").then((m) => ({ default: m.LandingExperience })),
  { ssr: false, loading: () => null },
);

class LandingErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: false };
  }
  render() {
    return this.props.children;
  }
}

export function LandingWrapper() {
  return (
    <LandingErrorBoundary>
      <LandingExperience />
    </LandingErrorBoundary>
  );
}
