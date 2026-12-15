import { useId } from 'react';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  id?: string;
}

export function Switch({ checked, onChange, label, description, disabled, id }: SwitchProps) {
  const generated = useId();
  const inputId = id ?? generated;

  return (
    <label className="v2-switch-row" htmlFor={inputId}>
      <span className="v2-switch__text">
        <span className="v2-switch__label">{label}</span>
        {description ? <span className="v2-switch__desc">{description}</span> : null}
      </span>
      <span className="v2-switch">
        <input
          id={inputId}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="v2-switch__track" aria-hidden="true">
          <span className="v2-switch__thumb" />
        </span>
      </span>
    </label>
  );
}