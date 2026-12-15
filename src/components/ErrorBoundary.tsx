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
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Free Walls ErrorBoundary caught:', error, info);
  }

  handleReset = (): void => {
    this.setState({ hasError: false, message: '' });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      let displayMessage = 'Something went wrong while loading the gallery.';
      if (this.state.message.includes('Quota exceeded')) {
        displayMessage = 'Daily database quota has been reached. Please try again tomorrow.';
      } else if (this.state.message.includes('Missing or insufficient permissions')) {
        displayMessage = 'You do not have permission for that action. Please sign in and try again.';
      }

      return (
        <div className="min-h-screen flex items-center justify-center px-6 bg-[#FAFAFA] dark:bg-[#09090B] text-[#111113] dark:text-[#F4F4F5]">
          <div className="max-w-md w-full p-8 rounded-2xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 text-center space-y-4">
            <h1 className="font-display text-2xl font-semibold tracking-tight">
              Unable to complete request
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {displayMessage}
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              className="px-5 py-2.5 text-sm font-medium rounded-lg bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 transition-colors"
            >
              Return to Free Walls
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
