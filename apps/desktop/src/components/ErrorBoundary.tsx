import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected UI error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('RemoteX UI ErrorBoundary caught error:', error.message, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div role="alert" style={{ padding: 32, maxWidth: 600, margin: '48px auto' }}>
          <div className="card">
            <h1 className="page-title">Application Error</h1>
            <p className="page-subtitle">
              RemoteX encountered an unexpected rendering error and protected your session state.
            </p>
            <div className="banner banner-err" style={{ marginTop: 16 }}>
              {this.state.message}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => this.setState({ hasError: false, message: '' })}
            >
              Recover View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
