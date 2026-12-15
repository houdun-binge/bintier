import { forwardRef, type SelectHTMLAttributes } from 'react';

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...rest }, ref) {
    return (
      <select
        ref={ref}
        className={['v2-select', className ?? ''].filter(Boolean).join(' ')}
        {...rest}
      >
        {children}
      </select>
    );
  },
);