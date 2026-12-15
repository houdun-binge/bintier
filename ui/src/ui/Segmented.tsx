import { Icon, type IconName } from './icons';

export interface SegmentedOption {
  value: string;
  label: string;
  icon?: IconName;
  disabled?: boolean;
}

export interface SegmentedProps {
  options: readonly SegmentedOption[];
  value: string;
  onChange: (value: string) => void;
  /** 一组选项的共同名称，例如“状态筛选”。 */
  ariaLabel: string;
  block?: boolean;
  className?: string;
}

export function Segmented({ options, value, onChange, ariaLabel, block, className }: SegmentedProps) {
  return (
    <div
      className={['v2-seg', block ? 'v2-seg--block' : '', className ?? ''].filter(Boolean).join(' ')}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="v2-seg__btn"
          aria-pressed={value === option.value}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
        >
          {option.icon ? <Icon name={option.icon} size={14} /> : null}
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}