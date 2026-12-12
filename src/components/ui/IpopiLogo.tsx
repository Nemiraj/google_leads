import React from 'react';

interface IpopiLogoProps {
  variant?: 'light' | 'dark';
  className?: string;
}

export function IpopiLogo({
  variant = 'light',
  className = 'h-12 w-auto object-contain',
}: IpopiLogoProps) {
  const src =
    variant === 'dark' ? '/ipopi-logo-dark.png' : '/ipopi-logo.png';

  return (
    <img
      src={src}
      alt="ipopi Google Ads Leads"
      className={className}
    />
  );
}
