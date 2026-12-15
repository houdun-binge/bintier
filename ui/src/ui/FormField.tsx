import {
  cloneElement,
  isValidElement,
  useId,
  type ReactElement,
  type ReactNode,
} from 'react';

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactElement;
  className?: string;
}

/**
 * 可见 label + 提示 + 字段级错误。
 *
 * 通过 cloneElement 把 id / aria-describedby / aria-invalid 注入单个控件；
 * 如果控件自己已经有 id，优先使用它，保证 label 的 htmlFor 与控件一致。
 */
export function FormField({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
}: FormFieldProps) {
  const generated = useId();
  const childProps = (isValidElement(children) ? children.props : {}) as {
    id?: string;
    'aria-describedby'?: string;
  };

  const controlId = childProps.id ?? htmlFor ?? generated;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy =
    [childProps['aria-describedby'], hintId, errorId].filter(Boolean).join(' ') || undefined;

  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id: controlId,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
        ...(required ? { required: true } : {}),
      })
    : children;

  return (
    <div className={['v2-field', className ?? ''].filter(Boolean).join(' ')}>
      <label className="v2-field__label" htmlFor={controlId}>
        {label}
        {required ? (
          <span className="v2-field__required" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {control}
      {hint ? (
        <span id={hintId} className="v2-field__hint">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className="v2-field__error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export type FieldLabelProps = {
  children: ReactNode;
};

/** 供少量自定义控件复用 label 样式，不额外引入第二套表单结构。 */
export function FieldLabel({ children }: FieldLabelProps) {
  return <span className="v2-field__label">{children}</span>;
}