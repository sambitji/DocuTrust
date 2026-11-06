import React from 'react';
import { Shield, RotateCcw } from 'lucide-react';

function Header({ onReset, analysisComplete, mode }) {
  return (
    <header className="header">
      <div className="header-title">
        <Shield size={24} />
        <span>DocuTrust</span>
        <span className="header-badge">SIH 2026 Demo</span>
        {mode && (
          <span className={`header-mode ${mode}`}>
            {mode === 'live' ? 'Live pipeline' : mode === 'cache' ? 'Backend cache' : 'Cached fixture'}
          </span>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        {analysisComplete && (
          <button className="reset-btn" onClick={onReset}>
            <RotateCcw size={14} />
            New Analysis
          </button>
        )}
        <div className={`status-dot ${analysisComplete ? 'on' : ''}`} />
      </div>
    </header>
  );
}

export default Header;