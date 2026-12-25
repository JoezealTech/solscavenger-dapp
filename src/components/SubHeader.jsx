import React from 'react';

export default function SubHeader({ title, onBack }) {
  return (
    <div className="si-subheader-wrapper">
      <div className="si-subheader-content">
        <button className="si-btn-back font-header" onClick={onBack} title="Back">
          &lt;
        </button>
        <h1 className="si-title font-header">{title}</h1>
        <div className="si-spacer"></div>
      </div>
      <div className="si-glowing-divider"></div>
    </div>
  );
}
