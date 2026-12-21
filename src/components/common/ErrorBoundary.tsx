import React from 'react';

interface Props {
  children: React.ReactNode;
  /** Short name shown in the fallback, e.g. "Citizen dashboard". */
  scope?: string;
}
interface State {
  error: Error | null;
}

/**
 * Catches render-time exceptions so a single failing page shows a recoverable message
 * instead of a blank screen. It never invents data: it only reports that rendering failed.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[ErrorBoundary:${this.props.scope ?? 'app'}]`, error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" style={{ maxWidth: 560, margin: '15vh auto', padding: 24, fontFamily: 'system-ui, sans-serif' }}>
        <h1 style={{ fontSize: 20, marginBottom: 8 }}>Something went wrong{this.props.scope ? ` in ${this.props.scope}` : ''}</h1>
        <p style={{ color: '#555', marginBottom: 16 }}>
          This view could not be displayed. No data was changed. You can retry or reload the page.
        </p>
        <button
          onClick={() => this.setState({ error: null })}
          style={{ padding: '8px 14px', marginRight: 8, cursor: 'pointer' }}
        >
          Retry
        </button>
        <button onClick={() => window.location.reload()} style={{ padding: '8px 14px', cursor: 'pointer' }}>
          Reload
        </button>
      </div>
    );
  }
}
