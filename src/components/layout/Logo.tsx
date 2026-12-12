
import React from 'react';

const Logo = () => {
  return (
    <div className="flex items-center">
      <img 
        alt="TransRoyal Logo" 
        src="/TransporteRoyalLogo.png?v=2"
        className="h-8 sm:h-9 w-auto object-contain block" 
        loading="eager"
        fetchpriority="high"
        decoding="sync"
      />
    </div>
  );
};

export default Logo;
