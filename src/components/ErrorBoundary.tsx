import React from 'react';

export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  state: { hasError: boolean; error: Error | null } = {
    hasError: false,
    error: null,
  };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="relative flex h-[100dvh] w-full items-center justify-center overflow-hidden bg-parchment-base p-6 font-sans text-midnight-ink">
          <div className="topo pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
          <div className="reveal relative max-w-md text-center">
            <p className="font-mono text-[8px] uppercase tracking-[0.2em] text-sunset-orange">Off the trail</p>
            <h1 className="mt-3 font-display text-[clamp(2.3rem,6vw,3.2rem)] font-normal leading-[1.02] tracking-[-0.03em]">Something went wrong</h1>
            <p className="mt-3 text-[13px] leading-[1.65] text-charcoal-accent">
              An unexpected error occurred while loading the trail guide.
              Try refreshing the page.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex min-h-10 items-center rounded-full bg-sunset-orange px-5 text-[10px] font-semibold uppercase tracking-[0.12em] text-midnight-ink transition-transform hover:-translate-y-0.5 active:translate-y-0"
            >
              Refresh page
            </button>
            {this.state.error && (
              <details className="mt-5 text-left">
                <summary className="cursor-pointer font-mono text-[8px] uppercase tracking-[0.14em] text-charcoal-accent/70 transition-colors hover:text-charcoal-accent">
                  Error details
                </summary>
                <pre className="mt-2 overflow-auto rounded-lg border border-subtle-ash bg-clean-canvas p-3 font-mono text-[10px] leading-[1.5] text-charcoal-accent">
                  {this.state.error.message}
                </pre>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
