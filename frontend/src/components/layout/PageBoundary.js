import React, { Suspense } from 'react';
import { useLocation } from 'react-router-dom';
import { ErrorState, LoadingState } from '../common/States';

class Boundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (this.state.failed) return <div className="page-container"><ErrorState onRetry={() => window.location.reload()} /></div>;
    return this.props.children;
  }
}

// Around the page area: pages load on demand, and one that fails leaves the menu usable. Another page starts clean.
export default function PageBoundary({ children }) {
  const { pathname } = useLocation();
  return <Boundary key={pathname}><Suspense fallback={<LoadingState />}>{children}</Suspense></Boundary>;
}
