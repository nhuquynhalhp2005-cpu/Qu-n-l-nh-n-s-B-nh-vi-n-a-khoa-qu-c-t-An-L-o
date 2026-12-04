import React from 'react';

export const HOSPITAL_LOGO_SRC = '/assets/aistudio/logo_40d9ac08.webp';

interface HospitalLogoProps {
  size?: number;
  className?: string;
}

export const HospitalLogo: React.FC<HospitalLogoProps> = ({ size = 36, className = '' }) => {
  return (
    <img
      src={HOSPITAL_LOGO_SRC}
      alt="Logo Bệnh viện An Lão"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`rounded-full bg-white object-cover shrink-0 p-0.5 shadow-xs ${className}`}
    />
  );
};
