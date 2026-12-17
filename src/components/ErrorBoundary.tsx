import React from 'react';
import { AlertCircle } from 'lucide-react';
import { captureError } from '../lib/telemetry';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
  eventId: string | null;
}

const isDev = import.meta.env.DEV;

/**
 * Generates a short readable event ID for support reference.
 */
export function generateEventId(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `ERR-${ts}-${rand}`;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
    componentStack: null,
    eventId: null,
  };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error, componentStack: null, eventId: generateEventId() };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    const eventId = this.state.eventId || generateEventId();
    captureError('Unhandled UI error boundary event', {
      source: 'ui',
      message: error.message,
      stack: error.stack,
      componentStack: info.componentStack,
      eventId,
    });
    this.setState({ componentStack: info.componentStack, eventId });
  }

  /** Attempt to recover by re-rendering children */
  handleRetry = () => {
    this.setState({ hasError: false, error: null, componentStack: null, eventId: null });
  };

  render() {
    if (this.state.hasError) {
      const { error, componentStack, eventId } = this.state;
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F7F6F2] p-4 sm:p-3">
          <div className="w-full max-w-lg text-center bg-white rounded-xl  p-4 sm:p-3 border border-[#E6E3DB]">
            {/* Error icon */}
            <div className="mx-auto mb-2.5 w-14 h-14 rounded-xl bg-red-50 flex items-center justify-center">
              <AlertCircle className="w-7 h-7 text-red-500" />
            </div>

            <h1 className="font-display text-xl sm:text-lg font-bold text-[#0B0F0C] mb-2">Something went wrong</h1>
            <p className="text-sm sm:text-base text-[#6A716B] mb-2">
              We encountered an unexpected error. Our team has been notified.
            </p>

            {eventId && (
              <p className="text-xs text-[#6A716B] mb-3 font-mono">
                Reference: <span className="text-[#6A716B]">{eventId}</span>
              </p>
            )}

            {/* Collapsible technical details (dev only) */}
            {isDev && error && (
              <details className="mb-3 text-left">
                <summary className="cursor-pointer text-xs text-[#6A716B] hover:text-[#6A716B] select-none font-medium">
                  Technical details
                </summary>
                <div className="mt-2 p-3 bg-[#F7F6F2] rounded-xl text-xs text-[#6A716B] font-mono whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed">
                  <strong className="text-[#0B0F0C]">Error:</strong> {error.message}
                  {error.stack && (
                    <>
                      <br /><br />
                      <strong className="text-[#0B0F0C]">Stack:</strong><br />
                      {error.stack}
                    </>
                  )}
                  {componentStack && (
                    <>
                      <br /><br />
                      <strong className="text-[#0B0F0C]">Component Stack:</strong><br />
                      {componentStack}
                    </>
                  )}
                </div>
              </details>
            )}

            {/* Actions */}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={this.handleRetry}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#14861F] text-white font-semibold text-sm hover:bg-[#14861F] active:bg-[#14861F] transition-colors "
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full sm:w-auto px-6 py-3 rounded-xl border border-[#E6E3DB] text-[#0B0F0C] font-semibold text-sm hover:bg-[#F7F6F2] active:bg-[#F7F6F2] transition-colors"
              >
                Reload Page
              </button>
            </div>

            {isDev && (
              <p className="mt-6 text-xs text-[#6A716B]">
                These details are visible in development mode only.
              </p>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
