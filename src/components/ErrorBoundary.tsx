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
        <div className="flex h-[100dvh] w-full items-center justify-center bg-parchment-base text-midnight-ink font-sans p-6">
          <div className="max-w-md text-center">
            <div className="text-4xl mb-4">🌿</div>
            <h1 className="text-[24px] font-bold mb-2">Something went wrong</h1>
            <p className="text-[14px] opacity-80 leading-[1.71] mb-4">
              An unexpected error occurred while loading the trail guide.
              Try refreshing the page.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="inline-flex items-center px-4 py-1.5 text-[14px] font-bold bg-sunset-orange text-midnight-ink hover:opacity-90 transition-opacity rounded-full border border-charcoal-accent/20"
            >
              Refresh page
            </button>
            {this.state.error && (
              <details className="mt-4 text-left">
                <summary className="text-[12px] opacity-60 cursor-pointer hover:opacity-100 transition-opacity">
                  Error details
                </summary>
                <pre className="mt-2 text-[11px] opacity-60 overflow-auto p-2 bg-subtle-ash rounded-[4px]">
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
